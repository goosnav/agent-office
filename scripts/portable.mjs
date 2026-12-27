// Run node scripts/portable.mjs against the built app. All company changes
// go through Chromium or a hand edit in the disposable source workspace.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'Agent Office transfer — '))
const first = join(root, 'First computer')
const second = join(root, 'Second computer')
const password = randomUUID()
const name = 'West Gate Supply'
const renamed = 'East Gate Supply'
const edits = {
  'prompts/company.md': 'Report counts in cartons.\n',
  'prompts/writing.md': 'Write in English and French.\r\n',
  'desks/E-101/job.md': 'Check the incoming truck.\n',
  'desks/E-102/context.md': 'Check with the warehouse clerk in Québec.\n',
  'desks/E-101/files/Shift A/Note.txt': 'Morning · 08:30\n',
  'library/Warehouse/Inbound.csv': 'sku,cartons\nboxes,12\n',
}
const errors = []
let browser
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const box = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const synced = (page, revision) => page.getByText(`Synced · Rev ${revision}`, { exact: true }).waitFor()
const selected = (page) => combo(page, 'Company').inputValue()

async function visit(url, web = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })
  context.setDefaultTimeout(12000)
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== url.origin || (web && target.pathname.startsWith('/api/'))) {
      errors.push('Unexpected network request')
      return route.abort()
    }
    if (target.pathname === '/api/models') return route.fulfill({ json: [] })
    if (target.pathname === '/api/source-status')
      return route.fulfill({ json: { installed: false, signedIn: null, detail: 'Unavailable' } })
    if (target.pathname.startsWith('/api/source-')) {
      errors.push('Unexpected provider request')
      return route.abort()
    }
    return route.continue()
  })
  const page = await context.newPage()
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(url.href)
  return page
}

async function desktop(home, port, check) {
  const runner = spawn(process.execPath, ['build/runner.cjs'], {
    env: { AO_PORT: String(port), AO_HOME: home },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exit = once(runner, 'exit')
  let page
  try {
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
      exit.then(() => {
        throw Error('Transfer runner stopped before issuing a ticket.')
      }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, `http://127.0.0.1:${port}`)
    assert(new URLSearchParams(url.hash.slice(1)).has('ticket'))
    page = await visit(url)
    return await check(page)
  } finally {
    try {
      await page?.context().close()
    } finally {
      runner.kill()
      await exit
    }
  }
}

async function read(page, path) {
  return page.evaluate(async (endpoint) => {
    const session = sessionStorage.getItem('office-session')
    if (!session) throw Error('Missing desktop session.')
    const res = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: '{}',
    })
    if (!res.ok) throw Error(`Desktop read failed with HTTP ${res.status}`)
    return res.json()
  }, path)
}
const current = async (page) => read(page, `snapshot?company=${encodeURIComponent(await selected(page))}`)
const documents = (page, c) =>
  read(page, `portable?company=${encodeURIComponent(c.id)}&revision=${c.revision}`)
async function folder(page, home, id) {
  const { path } = await read(page, `workspace?company=${encodeURIComponent(id)}`)
  assert.equal(dirname(realpathSync(path)), realpathSync(join(home, 'companies')))
  assert.equal(readFileSync(join(path, '.company-id'), 'utf8').trim(), id)
  return path
}

async function create(page) {
  const form = dialog(page, 'New company')
  await combo(form, 'Company template').selectOption({ label: 'Inventory team' })
  await box(form, 'Company name').fill(name)
  await box(form, 'Your name').fill('George')
  for (let step = 1; step <= 3; step++) await click(form, 'Next')
  await combo(form, 'AI source').selectOption('ollama')
  assert.match(await combo(form, 'AI model').locator('option:checked').innerText(), /Local rules/)
  await click(form, 'Create company')
  await synced(page, 1)
  await click(page.getByRole('navigation'), 'Corkboard')
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await box(inspector, 'Text').fill('Warehouse closes at 5 pm.')
  await click(inspector, 'Post')
  await synced(page, 2)
}

async function save(page) {
  await click(page, 'Save company')
  const form = dialog(page, 'Save company')
  await form.locator('input[name=password]').fill(password)
  await form.locator('input[name=confirm]').fill(password)
  const [download] = await Promise.all([page.waitForEvent('download'), click(form, 'Save ZIP')])
  assert.equal(download.suggestedFilename(), `${name}.office.zip`)
  const buffer = readFileSync(await download.path())
  assert.equal(buffer.readUInt32LE(0), 0x04034b50)
  assert(!buffer.includes(name) && !buffer.includes(password))
  return { name: download.suggestedFilename(), mimeType: 'application/zip', buffer }
}

async function open(page, file, revision, mode) {
  if (mode === 'menu') await click(page.locator('header.menus'), 'File')
  await click(page, 'Open ZIP or backup…')
  const form = dialog(page, 'Open ZIP or backup')
  await form.getByLabel('Company file').setInputFiles(file)
  const field = form.locator('input[name=password]')
  if (mode === 'fresh') {
    await field.fill(randomUUID())
    await click(form, 'Open ZIP')
    await form
      .getByRole('alert')
      .filter({ hasText: /passphrase/i })
      .waitFor()
    assert.deepEqual(await read(page, 'list'), [])
  }
  await field.fill(password)
  await click(form, 'Open ZIP')
  await form.waitFor({ state: 'hidden' })
  await synced(page, revision)
  await button(page, 'Resume company').waitFor()
}

async function verify(page, original, docs, revision) {
  const copy = await current(page)
  assert.notEqual(copy.id, original.id)
  assert.equal(copy.revision, revision)
  assert(copy.paused && !copy.reviewOnly && !copy.example && !copy.background)
  assert.deepEqual(copy.models, [])
  assert.deepEqual(copy.turns, [])
  assert.deepEqual(copy.employees, original.employees)
  assert.deepEqual(copy.memos, original.memos)
  assert.deepEqual(copy.events.slice(0, original.revision), original.events)
  const dir = await folder(page, second, copy.id)
  for (const [path, value] of Object.entries(docs))
    assert.equal(readFileSync(join(dir, path), 'utf8'), value, path)
  assert.deepEqual(await documents(page, copy), docs)
  return copy
}

try {
  browser = await chromium.launch()
  const { original, docs, file, webFile } = await desktop(first, 43980, async (page) => {
    await create(page)
    const original = await current(page)
    assert(!original.paused && original.memos.length === 1 && original.employees.length === 3)
    const dir = await folder(page, first, original.id)
    for (const [path, text] of Object.entries(edits)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
    const docs = await documents(page, original)
    for (const [path, text] of Object.entries(edits)) assert.equal(docs[path], text, path)
    const file = await save(page)
    // Same static assets, fresh browser-only profile. A missing ticket on a
    // non-default port must use IndexedDB, with no access to the runner.
    const web = await visit(new URL('/', page.url()), true)
    try {
      await open(web, file, 3, 'web')
      const id = await selected(web)
      assert.notEqual(id, original.id)
      await web.reload()
      await synced(web, 3)
      assert.equal(await selected(web), id)
      const webFile = await save(web)
      assert.deepEqual(await current(page), original)
      return { original, docs, file, webFile }
    } finally {
      await web.context().close()
    }
  })
  const edited = await desktop(second, 43981, async (page) => {
    await open(page, file, 3, 'fresh')
    const copy = await verify(page, original, docs, 3)
    const bar = page.locator('header.menus')
    await click(bar, 'File')
    await click(bar, 'Company details…')
    const form = dialog(page, 'Company details')
    await box(form, 'Company name').fill(renamed)
    await click(form, 'Done')
    await synced(page, 4)
    const changed = await current(page)
    assert.equal(changed.id, copy.id)
    assert.equal(changed.name, renamed)
    assert(changed.paused)
    return changed
  })
  await desktop(second, 43981, async (page) => {
    // A cold start opens the only working company automatically.
    await synced(page, 4)
    assert.deepEqual(await read(page, 'issues'), [])
    assert.deepEqual(
      (await read(page, 'list')).map((c) => c.name),
      [renamed],
    )
    assert.deepEqual(await current(page), edited)
    await verify(page, original, docs, 4)
    await open(page, webFile, 4, 'menu')
    const viaBrowser = await verify(page, original, docs, 4)
    assert.notEqual(viaBrowser.id, edited.id)
    assert.equal(viaBrowser.name, name)
    assert.equal((await read(page, 'list')).length, 2)
    assert.deepEqual(await read(page, 'issues'), [])
  })
  assert.deepEqual(errors, [])
  console.log(
    `Passed desktop and IndexedDB ZIP migration, wrong passphrase, independent paused editing, cold restart and ${Object.keys(docs).length} editable documents.`,
  )
} finally {
  await browser?.close()
  rmSync(root, { recursive: true, force: true })
}
