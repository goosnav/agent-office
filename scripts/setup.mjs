// Run against a built desktop app with node scripts/setup.mjs.
// Drive every change through Chromium. The runner API is used only to verify what persisted.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const port = '43996'
const origin = `http://127.0.0.1:${port}`
const home = mkdtempSync(join(tmpdir(), 'Agent Office setup — '))
const errors = []
let browser, context, runner, exit

async function stop() {
  try {
    await context?.close()
  } finally {
    if (runner) {
      runner.kill()
      await exit
      runner = undefined
    }
  }
}

async function launch(data = home) {
  // No carried browser state, copied session, or remembered company on a fresh launch.
  await stop()
  runner = spawn(process.execPath, ['build/runner.cjs'], {
    env: { AO_PORT: port, AO_HOME: data },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  exit = once(runner, 'exit')
  const [line] = await Promise.race([
    once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
    exit.then(() => {
      throw Error('Setup runner exited before issuing a ticket.')
    }),
  ])
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  assert(new URLSearchParams(url.hash.slice(1)).has('ticket'))
  context = await browser.newContext({ viewport: { width: 1360, height: 850 } })
  context.setDefaultTimeout(10000)
  context.on('page', (page) => page.on('pageerror', (err) => errors.push(err.message)))
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  const page = await context.newPage()
  await page.goto(url.href)
  return page
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true })
const wizard = (page) => dialog(page, 'New company')
async function companyHome(page) {
  const list = page.getByRole('region', { name: 'Company home', exact: true })
  await list.waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  return list
}
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const picker = (page) => combo(page, 'Company')
const label = (scope, name) => scope.getByRole('textbox', { name, exact: true })
async function menu(page, name, choice) {
  const bar = page.locator('header.menus')
  await click(bar, name)
  await click(bar, choice)
}
async function read(page, endpoint) {
  return page.evaluate(async (path) => {
    const session = sessionStorage.getItem('office-session')
    if (!session) throw Error('This tab has no desktop runner session.')
    const response = await fetch('/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session },
      body: '{}',
    })
    if (!response.ok) throw Error(`Runner read failed with HTTP ${response.status}.`)
    return response.json()
  }, endpoint)
}
async function current(page) {
  const id = await picker(page).inputValue()
  const c = await read(page, 'snapshot?company=' + encodeURIComponent(id))
  assert.equal(c.id, id)
  return c
}
async function sameCompany(page, expected, view) {
  const { id, revision, paused, employees } = expected
  await page.getByText(`Synced · Rev ${revision}`, { exact: true }).waitFor()
  await button(page, paused ? 'Activate' : 'Stop').waitFor()
  if (view) await page.getByRole('button', { name: view, pressed: true, exact: true }).waitFor()
  const c = await current(page)
  assert.equal(c.id, id)
  assert.equal(c.positions, expected.positions)
  assert.equal(c.revision, revision)
  assert.equal(c.paused, paused)
  assert.equal(c.background, expected.background)
  assert.deepEqual(c.employees, employees)
  assert.deepEqual(c.turns, [])
}
async function openTab(page, company, view) {
  const [tab] = await Promise.all([context.waitForEvent('page'), menu(page, 'View', 'Open in new tab')])
  await sameCompany(tab, company, view)
  assert.equal(new URL(tab.url()).origin, origin)
  return tab
}

async function create(page, { name, owner, purpose, team, size }, fromHome = false) {
  if (fromHome) await click(page, 'New company…')
  else await menu(page, 'File', 'New company…')
  const form = wizard(page)
  await combo(form, 'Company template').selectOption({ label: team ? 'Inventory team' : 'Blank company' })
  await label(form, 'Company name').fill(name)
  await label(form, 'Your name').fill(owner)
  await label(form, 'Company purpose').fill(purpose)
  await click(form, 'Next')
  await click(form, size + ' positions')
  await click(form, 'Next')
  await click(form, 'Back')
  assert.equal(await button(form, size + ' positions').getAttribute('aria-pressed'), 'true')
  await form.getByText(`${size - (team ? 2 : 0)} desks free after setup.`, { exact: false }).waitFor()
  await click(form, 'Next')
  await button(form, 'Add employee').waitFor()
  const employees = combo(form, 'Employee')
  const personality = 'Precise, practical and quick to flag duplicate orders.'
  if (team) {
    const options = await employees.locator('option').allTextContents()
    assert.equal(options.length, 2)
    assert.match(options[0], /Miles/)
    assert.match(options[1], /Julian/)
    await employees.selectOption({ index: 1 })
    await label(form, 'Personality').fill(personality)
  } else assert.equal(await employees.count(), 0)
  await click(form, 'Next')
  await combo(form, 'AI source').selectOption('ollama')
  assert.match(await combo(form, 'AI model').locator('option:checked').innerText(), /Local rules/i)
  await click(form, 'Create company')
  await form.waitFor({ state: 'hidden' })
  await page
    .getByRole('navigation')
    .getByText(`Directory · ${team ? 2 : 0}/${size}`)
    .waitFor()
  const c = await current(page)
  assert.equal(c.name, name)
  assert.equal(c.positions, size)
  assert.equal(c.purpose, purpose)
  assert.equal(c.revision, 1, 'Company and starter team must save in one transaction')
  assert.deepEqual(c.models, [])
  assert.deepEqual(
    c.employees.filter((e) => e.kind === 'human').map((e) => [e.name, e.roles, e.station]),
    [[owner, ['CEO'], 'visitor']],
  )
  const staff = c.employees.filter((e) => e.kind === 'ai')
  assert.deepEqual(
    staff.map((e) => e.name),
    team ? ['Miles', 'Julian'] : [],
  )
  if (team) {
    assert.equal(staff[1].personality, personality)
    assert.notEqual(staff[0].color, staff[1].color)
    assert(staff.every((e) => e.model === 'Local rules'))
  }
  return c
}

try {
  browser = await chromium.launch()
  let first = await launch()
  const form = wizard(first)
  await form.waitFor()
  assert.deepEqual(await read(first, 'list'), [])
  const viewport = first.viewportSize()
  await first.setViewportSize({ width: 320, height: 568 })
  await first.locator('html[data-layout="mobile"]').waitFor({ state: 'attached' })
  const demoButton = await button(form, 'Demo').boundingBox()
  const forward = await button(form, 'Next').boundingBox()
  assert(demoButton && forward && demoButton.width < forward.width && demoButton.y === forward.y)
  assert(
    await form.evaluate(
      (d) => d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().bottom <= innerHeight,
    ),
  )
  await first.setViewportSize(viewport)
  const templates = combo(form, 'Company template')
  await templates.selectOption({ label: 'Writing team' })
  await label(form, 'Company name').fill('Abandoned company')
  await label(form, 'Your name').fill('Quinn')
  await click(form, 'Next')
  assert.equal(await button(form, 'Demo').count(), 0)
  await click(form, '64 positions')
  await click(form, 'Next')
  assert.match(await combo(form, 'Employee').locator('option:checked').innerText(), /Marco/)
  await click(form, 'Cancel')
  await form.waitFor({ state: 'hidden' })
  await click(first, 'New company…')
  await form.waitFor()
  assert.deepEqual(await read(first, 'list'), [])
  assert.equal(await label(form, 'Company name').inputValue(), '')
  await click(form, 'Demo')
  await picker(first).waitFor()
  const demo = await current(first)
  assert(demo.example && demo.name === 'Northstar')
  assert.equal((await read(first, 'list')).length, 1)
  const again = await launch()
  await click(wizard(again), 'Demo')
  await sameCompany(again, demo)
  first = again
  await click(first, '2D office')
  const inventory = await create(first, {
    name: 'Mosaic Supply',
    owner: 'Ari',
    purpose: 'Track shortages for our workshop.',
    team: true,
    size: 16,
  })
  const second = await openTab(first, inventory, '2D office')
  await click(second, 'Logic')
  // The originating tab still uses Floor even if the last view preference is Logic.
  const third = await openTab(first, inventory, '2D office')
  await click(third, '3D office')
  const tabs = [first, second, third]
  assert.equal(context.pages().length, 3)
  const verify = (company) =>
    Promise.all(tabs.map((page, i) => sameCompany(page, company, ['2D office', 'Logic', '3D office'][i])))
  await verify(inventory)
  await click(second, 'Stop')
  await verify({ ...inventory, revision: 2, paused: true })
  await click(third, 'Activate')
  const resumed = { ...inventory, revision: 3 }
  await verify(resumed)
  const blank = await create(first, {
    name: 'Iris Studio',
    owner: 'Robin',
    purpose: 'Prepare internal briefs.',
    team: false,
    size: 32,
  })
  assert.notEqual(blank.id, inventory.id)
  await sameCompany(second, resumed, 'Logic')
  await sameCompany(third, resumed, '3D office')
  // The demo stays out of a real company's controls and saved-company list.
  assert.equal(
    await picker(first)
      .getByRole('option', { name: /Northstar/ })
      .count(),
    0,
  )
  const trial = await launch()
  await click(await companyHome(trial), 'New company…')
  await wizard(trial).waitFor()
  assert.equal(await button(wizard(trial), 'Demo').count(), 0)
  const reopened = await launch()
  const chooser = await companyHome(reopened)
  await button(chooser, 'Open Iris Studio').waitFor()
  assert.equal(await chooser.getByText(/Northstar/).count(), 0)
  const companies = await read(reopened, 'list')
  assert.deepEqual(companies.map((c) => c.id).sort(), [demo.id, inventory.id, blank.id].sort())
  assert.equal(companies.filter((c) => c.example).length, 1)
  await click(chooser, 'Open Mosaic Supply')
  await chooser.waitFor({ state: 'hidden' })
  await sameCompany(reopened, resumed)
  assert.equal((await current(reopened)).purpose, inventory.purpose)
  const large = await create(reopened, {
    name: 'Venue Services',
    owner: 'Ben',
    purpose: 'Coordinate events.',
    team: false,
    size: 64,
  })
  for (const [template, names] of [
    ['Small distributor', ['Owen', 'Paul', 'Thomas', 'Henry']],
    ['Service desk', ['Isaac', 'Peter', 'Victor']],
  ]) {
    await menu(reopened, 'File', 'New company…')
    const form = wizard(reopened)
    assert.equal(await button(form, 'Demo').count(), 0)
    await combo(form, 'Company template').selectOption({ label: template })
    await label(form, 'Company name').fill(template + ' HQ')
    await label(form, 'Your name').fill('Adam')
    const purpose = await label(form, 'Company purpose').inputValue()
    assert(purpose.length > 20)
    await click(form, 'Next')
    await click(form, 'Next')
    assert.equal(await combo(form, 'Employee').locator('option').count(), names.length)
    await click(form, 'Next')
    await combo(form, 'AI source').selectOption('ollama')
    await click(form, 'Create company')
    await form.waitFor({ state: 'hidden' })
    const saved = await current(reopened)
    assert.equal(saved.purpose, purpose)
    const team = saved.employees.filter((e) => e.kind === 'ai')
    assert.deepEqual(
      team.map((e) => e.name),
      names,
    )
    for (const field of ['charter', 'personality', 'color']) {
      assert(team.every((e) => e[field]?.trim()))
      assert.equal(new Set(team.map((e) => e[field])).size, names.length)
    }
    assert.equal(saved.jobs.length + saved.turns.length, 0)
    assert(!saved.example)
  }
  // A fresh browser and runner must open each saved plan with the same people.
  const fresh = await launch()
  const savedPlans = await companyHome(fresh)
  await click(savedPlans, 'Open Venue Services')
  await savedPlans.waitFor({ state: 'hidden' })
  await sameCompany(fresh, large)
  for (const expected of [blank, resumed]) {
    await picker(fresh).selectOption(expected.id)
    await sameCompany(fresh, expected)
  }
  // Home activation enables background work even for companies previously
  // running only while open. Demo data stays out of the batch.
  await menu(fresh, 'File', 'Company home')
  await click(await companyHome(fresh), 'Activate all')
  await button(savedPlans, 'Stop all').waitFor()
  const activated = await read(fresh, 'list')
  assert.equal(activated.length, 6)
  assert(activated.filter((c) => !c.example).every((c) => c.background && !c.paused))
  assert.deepEqual(activated.find((c) => c.id === demo.id), companies.find((c) => c.id === demo.id))
  await click(savedPlans, 'Stop all')
  await button(savedPlans, 'Activate all').waitFor()
  assert((await read(fresh, 'list')).filter((c) => !c.example).every((c) => c.paused))
  // A failing store is not a first launch. Show its diagnosis and recovery
  // controls even if there are no companies available to open.
  const data = join(home, 'recovery')
  const files = join(data, 'companies')
  mkdirSync(files, { recursive: true })
  const damaged = randomUUID() + '.sqlite'
  writeFileSync(join(files, damaged), 'unreadable fixture')
  const repair = await launch(data)
  const repairHome = await companyHome(repair)
  const cause = repairHome.getByRole('alert').filter({ hasText: damaged })
  await cause.waitFor()
  assert.match(await cause.innerText(), /could not be verified/)
  assert.equal(await wizard(repair).count(), 0)
  assert.equal(await repair.getByText(/No companies yet/).count(), 0)
  assert(await button(repair, 'Open backup…').isVisible())
  const good = await create(repair, {
    name: 'Recovery',
    owner: 'John',
    purpose: 'Confirm access after restart.',
    team: false,
    size: 16,
  }, true)
  await stop()
  // A directory in place of the marker prevents its removal. Fix the
  // filesystem while the runner is live, then retry Stop all from Home.
  const marker = join(files, '.pause-' + good.id)
  mkdirSync(marker)
  const recovery = await launch(data)
  await recovery.setViewportSize({ width: 320, height: 568 })
  const pending = await companyHome(recovery)
  const held = pending.getByRole('alert').filter({ hasText: good.id })
  await held.waitFor()
  assert.match(await held.innerText(), /retry Stop all/)
  assert.equal(await button(pending, 'Activate all').count(), 0)
  assert.equal(await wizard(recovery).count(), 0)
  assert(await recovery.locator('.homeList').evaluate((el) => el.scrollWidth <= el.clientWidth))
  const [failed] = await Promise.all([
    recovery.waitForResponse(origin + '/api/stop'),
    click(recovery, 'Stop all'),
  ])
  assert.equal(failed.status(), 400)
  await recovery.getByRole('button', { name: 'Stop all', exact: true, disabled: false }).waitFor()
  rmdirSync(marker)
  await click(recovery, 'Stop all')
  await held.waitFor({ state: 'detached' })
  await button(pending, 'Activate all').waitFor()
  await click(recovery, 'Open Recovery')
  await button(recovery, 'Activate').waitFor()
  assert.equal(await recovery.getByRole('alert').filter({ hasText: good.id }).count(), 0)
  assert.equal(await recovery.getByRole('alert').filter({ hasText: damaged }).count(), 1)
  assert.equal(readFileSync(join(files, damaged), 'utf8'), 'unreadable fixture')
  assert.deepEqual(errors, [])
  console.log(
    'PASS',
    browser.version(),
    'setup, templates, three synced tabs, Company home, bulk activation, damaged files and Stop all retry',
  )
} catch (error) {
  for (const page of context?.pages() ?? []) {
    console.error(
      (
        await page
          .locator('body')
          .innerText({ timeout: 1200 })
          .catch(() => '')
      ).slice(-1000),
    )
  }
  if (errors.length) console.error(errors)
  throw error
} finally {
  await stop()
  await browser?.close()
  rmSync(home, { recursive: true, force: true })
}
