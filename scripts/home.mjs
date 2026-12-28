// Exercise desktop SQLite and browser IndexedDB in fresh, separate profiles.
// The ticketless browser opens only static assets from this disposable server.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'agent-office-home-'))
const port = '43985'
const origin = 'http://127.0.0.1:' + port
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const label = (scope, name) => scope.getByLabel(name, { exact: true })
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const home = (page) => page.getByRole('region', { name: 'Company home' })
const selected = (page) => label(page, 'Company').inputValue()
const files = join(root, 'companies')
const password = randomUUID()
const first = 'Goosnav Labs'
const second = 'Cedar Design Group'

async function create(page, name) {
  const form = dialog(page, 'New company')
  await label(form, 'Company template').selectOption({ label: 'Inventory team' })
  await label(form, 'Company name').fill(name)
  await label(form, 'Your name').fill('Adam')
  for (let i = 0; i < 3; i++) await click(form, 'Next')
  await label(form, 'AI source').selectOption('ollama')
  await click(form, 'Create company')
  await form.waitFor({ state: 'hidden' })
  return selected(page)
}

async function save(page) {
  await click(page, 'Save company')
  const form = dialog(page, 'Save company')
  assert.equal(await button(form, 'Stop all').count(), 0)
  await form.locator('input[name=password]').fill(password)
  await form.locator('input[name=confirm]').fill(password)
  const [download] = await Promise.all([page.waitForEvent('download'), click(form, 'Save ZIP')])
  await form.waitFor({ state: 'hidden' })
  const buffer = readFileSync(await download.path())
  assert.equal(buffer.readUInt32LE(0), 0x04034b50)
  return { buffer, name: download.suggestedFilename(), mimeType: 'application/zip' }
}

async function menu(page, name, action) {
  const bar = page.locator('header.menus')
  await click(bar, name)
  await click(bar, action)
}

async function checkHome(page, desktop) {
  const list = home(page)
  await list.waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await button(page, 'Quit runner').count(), desktop ? 1 : 0)
  if (desktop) {
    const close = button(list.locator('.titlebar'), 'Quit runner')
    assert.equal(await close.innerText(), '×')
    assert(await close.isVisible())
  }
}

async function checkBulk(list, active) {
  await button(list, active ? 'Stop all' : 'Activate all').waitFor()
  assert.equal(await button(list, active ? 'Activate all' : 'Stop all').count(), 0)
  for (const name of [first, second]) {
    await button(list, (active ? 'Stop ' : 'Activate ') + name).waitFor()
    assert.equal(await button(list, (active ? 'Activate ' : 'Stop ') + name).count(), 0)
  }
}

async function checkControl(page, action, width) {
  await page.setViewportSize({ width, height: 680 })
  await page.locator(`html[data-layout="${width > 600 ? 'desktop' : 'mobile'}"]`).waitFor()
  const bar = page.locator('header.menus')
  const control = button(bar, action)
  await control.waitFor()
  const actions = page.getByRole('button', {
    name: /^(Stop|Activate|Play|Stop all|Activate all|Pause company|Resume company)$/,
  })
  assert.equal(await actions.count(), 1)
  assert.equal(await button(page, 'Quit runner').count(), 0)
  assert.equal(await control.locator('svg').count(), 1)
  assert.equal(await control.innerText(), action)
  const bounds = await control.boundingBox()
  const file = await button(bar, 'File').boundingBox()
  assert(bounds && file && bounds.x > file.x && bounds.x + bounds.width <= width)
  assert(Math.abs(bounds.y + bounds.height / 2 - file.y - file.height / 2) < 1, 'Wrapped at ' + width)
  return bounds
}

async function exercise(browser, ticket, mode) {
  const desktop = mode === 'desktop'
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })
  const errors = []
  context.setDefaultTimeout(12000)
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== origin) return route.abort()
    if (!desktop && target.pathname.startsWith('/api/')) {
      errors.push('Browser storage attempted a desktop operation')
      return route.abort()
    }
    return route.continue()
  })
  const page = await context.newPage()
  const list = home(page)
  try {
    await page.goto(desktop ? ticket : origin)
    await click(dialog(page, 'New company'), 'Close')
    await list.getByText(/No companies yet/).waitFor()
    await checkHome(page, desktop)
    assert.equal(await button(list, 'Activate all').count(), 0)
    assert.equal(await button(list, 'Stop all').count(), 0)
    await click(list, 'New company…')
    const a = await create(page, first)
    const zip = await save(page)
    await page.reload()
    assert.equal(await selected(page), a)
    const [other] = await Promise.all([context.waitForEvent('page'), menu(page, 'View', 'Open in new tab')])
    assert.equal(await selected(other), a)
    await click(page, 'Agent Office home')
    await button(list, 'Open ' + first).waitFor()
    await page.reload()
    await checkHome(page, desktop)
    await button(list, 'Open ' + first).waitFor()
    if (desktop) {
      let quitPrompt
      page.once('dialog', async (prompt) => {
        quitPrompt = prompt.type()
        await prompt.dismiss()
      })
      await click(list, 'Quit runner')
      assert.equal(quitPrompt, 'confirm')
      await button(list, 'Open ' + first).waitFor()
    }
    await click(list, 'New company…')
    const b = await create(page, second)
    assert.notEqual(a, b)
    const bar = page.locator('header.menus')
    assert.equal(await button(page, 'Quit runner').count(), 0)
    await click(bar, 'File')
    assert.equal(await button(bar, 'Open company…').count(), 0)
    assert.equal(await button(bar, 'Quit runner').count(), desktop ? 1 : 0)
    assert(await button(bar, 'Stop all').isVisible())
    await click(bar, 'Company home')
    await checkHome(page, desktop)
    await checkBulk(list, false)
    await page.reload()
    await checkHome(page, desktop)
    await checkBulk(list, false)
    await click(list, 'Activate ' + first)
    await button(list, 'Stop ' + first).waitFor()
    assert(await button(list, 'Stop all').isVisible())
    assert(await button(list, 'Activate ' + second).isVisible())
    await click(list, 'Stop ' + first)
    await button(other, 'Activate').waitFor()
    await checkBulk(list, false)
    await click(list, 'Activate ' + second)
    await button(list, 'Stop ' + second).waitFor()
    // The office control preserves this company's background preference.
    // The other company stays active even while the first is stopped.
    const narrow = await checkControl(other, 'Activate', 640)
    await click(other, 'Activate')
    await button(list, 'Stop ' + first).waitFor()
    assert.deepEqual(await checkControl(other, 'Stop', 640), narrow)
    const mobile = await checkControl(other, 'Stop', 320)
    await click(other, 'Stop')
    await button(list, 'Activate ' + first).waitFor()
    assert(await button(list, 'Stop ' + second).isVisible())
    assert.deepEqual(await checkControl(other, 'Activate', 320), mobile)
    await click(other, 'Activate')
    await button(list, 'Stop ' + first).waitFor()
    await menu(other, 'File', 'Stop all')
    await checkBulk(list, false)
    await button(other, 'Activate').waitFor()
    assert.equal(await list.getByText('Stopped', { exact: true }).count(), 2)
    if (process.env.AO_HOME_SHOTS)
      await page.screenshot({ path: join(process.env.AO_HOME_SHOTS, `stopped-${mode}.png`) })
    await click(list, 'Activate all')
    await checkBulk(list, true)
    await button(other, 'Stop').waitFor()
    await click(list, 'Stop all')
    await checkBulk(list, false)
    await button(other, 'Activate').waitFor()
    await click(list, 'Activate ' + second)
    await button(list, 'Stop ' + second).waitFor()
    await other.setViewportSize({ width: 1280, height: 800 })
    assert.match(await list.innerText(), /All companies.*0 tokens/)
    for (const [width, height] of [
      [1280, 800],
      [360, 640],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() =>
        document.fonts.ready.then(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        ),
      )
      await checkHome(page, desktop)
      if (process.env.AO_HOME_SHOTS)
        await page.screenshot({ path: join(process.env.AO_HOME_SHOTS, `home-${mode}-${width}.png`) })
      assert(
        await list.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().bottom <= innerHeight &&
            el.getBoundingClientRect().top >= 0 &&
            [...el.querySelectorAll('.homeRow')].every((row) => row.scrollWidth <= row.clientWidth),
        ),
        'Home overflow at ' + width,
      )
    }
    const confirm = dialog(page, 'Delete company')
    await click(list, 'Delete ' + first)
    assert.match(await confirm.innerText(), desktop ? /hidden .deleted-/ : /permanently removes/)
    if (process.env.AO_HOME_SHOTS)
      await page.screenshot({ path: join(process.env.AO_HOME_SHOTS, `delete-${mode}-320.png`) })
    await click(confirm, 'Cancel')
    await click(list, 'Delete ' + first)
    await page.keyboard.press('Escape')
    await confirm.waitFor({ state: 'hidden' })
    assert.equal(await selected(other), a)
    await page.setViewportSize({ width: 1280, height: 800 })
    // A decision made about an old revision cannot remove a company that
    // another tab resumed in the meantime.
    await click(list, 'Delete ' + first)
    await click(other, 'Activate')
    await button(other, 'Stop').waitFor()
    await click(confirm, 'Delete company')
    await list
      .getByRole('alert')
      .filter({ hasText: /changed|updated/i })
      .waitFor()
    await button(list, 'Open ' + first).waitFor()
    await click(list, 'Stop all')
    await button(list, 'Activate ' + second).waitFor()
    await click(list, 'Activate ' + first)
    await button(other, 'Stop').waitFor()
    await click(list, 'Delete ' + first)
    await click(confirm, 'Delete company')
    await button(list, 'Open ' + first).waitFor({ state: 'detached' })
    await button(home(other), 'Open ' + second).waitFor()
    assert.equal(await button(home(other), 'Open ' + first).count(), 0)
    if (desktop) {
      const deleted = readdirSync(files).find((name) => name.startsWith('.deleted-' + a))
      assert(deleted && existsSync(join(files, deleted, a + '.sqlite')))
      assert(!existsSync(join(files, a + '.sqlite')))
      assert(existsSync(join(files, b + '.sqlite')))
    }
    await click(list, 'Open backup…')
    const restore = dialog(page, 'Open ZIP or backup')
    await restore.getByLabel('Company file').setInputFiles(zip)
    await restore.locator('input[name=password]').fill(password)
    await click(restore, 'Open ZIP')
    await restore.waitFor({ state: 'hidden' })
    const copy = await selected(page)
    assert(copy !== a && copy !== b)
    await button(page, 'Activate').waitFor()
    await page.reload()
    assert.equal(await selected(page), copy)
    await button(page, 'Activate').waitFor()
    await click(page, 'Agent Office home')
    await click(list, 'Open ' + second)
    assert.equal(await selected(page), b)
    await button(page, 'Activate').waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      mode,
      '· setup, ZIP, reload, two tabs, scoped Activate/Stop, bulk controls, quit location and narrow layout.',
    )
  } catch (error) {
    console.error(
      mode,
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-1100),
    )
    throw error
  } finally {
    await context.close()
  }
}

const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_HOME: root, AO_PORT: port },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exited = once(runner, 'exit')
let browser
try {
  const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  assert(url.hash.startsWith('#ticket='))
  browser = await chromium.launch()
  for (const mode of ['desktop', 'browser']) await exercise(browser, url.href, mode)
} finally {
  runner.kill()
  await exited
  await browser?.close()
  rmSync(root, { recursive: true, force: true })
}
