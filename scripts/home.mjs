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
    await click(list, 'New company…')
    const a = await create(page, first)
    const zip = await save(page)
    await page.reload()
    assert.equal(await selected(page), a)
    const [other] = await Promise.all([context.waitForEvent('page'), menu(page, 'View', 'Open in new tab')])
    assert.equal(await selected(other), a)
    await click(page, 'Agent Office home')
    await button(list, 'Open ' + first).waitFor()
    await click(list, 'New company…')
    const b = await create(page, second)
    assert.notEqual(a, b)
    await menu(page, 'File', 'Company home')
    await click(list, 'Play ' + first)
    await button(list, 'Pause ' + first).waitFor()
    await click(list, 'Pause ' + first)
    await button(other, 'Resume company').waitFor()
    await click(list, 'Play ' + second)
    await button(list, 'Pause ' + second).waitFor()
    assert.equal(await button(list, 'Quit runner').count(), desktop ? 1 : 0)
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
    await click(other, 'Resume company')
    await button(other, 'Pause company').waitFor()
    await click(confirm, 'Delete company')
    await list
      .getByRole('alert')
      .filter({ hasText: /changed|updated/i })
      .waitFor()
    await button(list, 'Open ' + first).waitFor()
    await click(list, 'Stop all')
    await button(list, 'Play ' + second).waitFor()
    await click(list, 'Play ' + first)
    await button(other, 'Pause company').waitFor()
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
    await button(page, 'Resume company').waitFor()
    await page.reload()
    assert.equal(await selected(page), copy)
    await button(page, 'Resume company').waitFor()
    await click(page, 'Agent Office home')
    await click(list, 'Open ' + second)
    assert.equal(await selected(page), b)
    await button(page, 'Resume company').waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'PASS',
      mode,
      '· setup, ZIP, reload, two tabs, play, pause, stop all, cancel, delete, reopen and narrow layout.',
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
