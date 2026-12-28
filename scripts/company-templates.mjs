// Run node scripts/company-templates.mjs against a built desktop app.
// All changes go through Chromium. Read snapshots only to verify persistence and isolation.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const probe = createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = String(probe.address().port)
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://127.0.0.1:' + port
const home = mkdtempSync(join(tmpdir(), 'Agent Office templates — '))
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_HOME: home, AO_PORT: port },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exit = once(runner, 'exit')
const hold = Promise.withResolvers()
const errors = []
let browser, page

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const box = (scope, name) => scope.getByRole('textbox', { name, exact: true })
const cursor = (locator) => locator.evaluate((node) => getComputedStyle(node).cursor)
async function menu(name, choice) {
  const bar = page.locator('header.menus')
  await click(bar, name)
  await click(bar, choice)
}
async function read(path) {
  return page.evaluate(async (endpoint) => {
    const session = sessionStorage.getItem('office-session')
    const response = await fetch('/api/' + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session },
      body: '{}',
    })
    if (!response.ok) throw Error('Runner read failed with HTTP ' + response.status)
    return response.json()
  }, path)
}
const snapshot = (id) => read('snapshot?company=' + encodeURIComponent(id))
const current = async () => snapshot(await combo(page, 'Company').inputValue())

try {
  const [line] = await Promise.race([
    once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
    exit.then(() => {
      throw Error('Template runner exited before issuing a ticket.')
    }),
  ])
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  assert(new URLSearchParams(url.hash.slice(1)).has('ticket'))
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 }, acceptDownloads: true })
  context.setDefaultTimeout(10000)
  await context.route('**/*', async (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== origin) return route.abort()
    if (target.pathname === '/api/models') return route.fulfill({ json: [] })
    if (target.pathname === '/api/command') await hold.promise
    await route.continue()
  })
  page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(url.href)
  const form = page.getByRole('dialog', { name: 'New company', exact: true })
  const directory = page.getByRole('navigation', { name: 'Directory' })
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  const templates = combo(form, 'Company template')
  const name = box(form, 'Company name')
  const owner = box(form, 'Your name')
  const purpose = box(form, 'Company purpose')
  const zone = box(form, 'Time zone')
  const next = () => click(form, 'Next')
  const staff = box(form, 'Name')
  const created = async () => {
    await form.waitFor({ state: 'hidden' })
    await directory.getByText('Directory · 2/32').waitFor()
    await page.getByText('Synced · Rev 1', { exact: true }).waitFor()
  }

  await templates.selectOption({ label: 'Inventory team' })
  await name.fill('Maple Depot')
  await owner.fill('Private Owner')
  await purpose.fill('Track stock for the northern shops.')
  await zone.fill('Europe/London')
  assert.match(await cursor(page.locator('html')), /\/cursors\/arrow\.svg/)
  assert.match(await cursor(button(form, 'Next')), /\/cursors\/hand\.svg/)
  await next()
  await click(form, '32 positions')
  await next()
  assert.equal(await combo(form, 'Employee').locator('option').count(), 2)
  await next()
  await combo(form, 'AI source').selectOption('ollama')
  await Promise.all([page.waitForRequest(origin + '/api/command'), click(form, 'Create company')])
  assert.equal(await form.getAttribute('aria-busy'), 'true')
  assert.match(await cursor(form), /\/cursors\/progress\.svg/)
  hold.resolve()
  await created()

  // Make the source observably different from a new company.
  await click(directory, 'Corkboard')
  const privateNote = 'Delivery reserved for the original company only.'
  await box(inspector, 'Text').fill(privateNote)
  await click(inspector, 'Post')
  await page.getByText('Synced · Rev 2', { exact: true }).waitFor()
  await click(page, 'Stop')
  await button(page, 'Activate').waitFor()
  const source = await current()
  assert(source.paused && source.memos.length === 1 && source.revision === 3)
  assert.equal(source.memos[0].body, privateNote)
  const [download] = await Promise.all([page.waitForEvent('download'), menu('File', 'Save as template')])
  const filename = download.suggestedFilename()
  assert.match(filename, /\.office-template\.json$/)
  const data = readFileSync(await download.path())
  const people = source.employees.filter((e) => e.kind === 'ai')
  assert.deepEqual(
    people.map((e) => e.name),
    ['Miles', 'Julian'],
  )
  const { name: companyName, positions, purpose: mission, zone: timeZone } = source
  assert.deepEqual(JSON.parse(data.toString()), {
    format: 'agent-office-template',
    version: 1,
    name: companyName,
    purpose: mission,
    positions,
    zone: timeZone,
    people: people.map(({ name, roles, rank, charter, personality, color, station }) => ({
      name,
      roles,
      rank,
      charter,
      personality,
      color,
      station,
    })),
  })

  await menu('File', 'New company…')
  const load = async (buffer) => {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), click(form, 'Load template file')])
    assert.equal(await picker.element().getAttribute('aria-label'), 'Company template file')
    await picker.setFiles({ name: filename, mimeType: 'application/json', buffer })
  }
  await name.fill('Unsaved draft')
  await owner.fill('New Owner')
  await load(Buffer.from('{invalid'))
  await form
    .getByRole('alert')
    .filter({ hasText: /company template/i })
    .waitFor()
  assert.equal(await name.inputValue(), 'Unsaved draft')
  assert.equal((await read('list')).length, 1)
  await load(data)
  await templates.locator('option:checked').filter({ hasText: source.name }).waitFor({ state: 'attached' })
  assert.equal(await name.inputValue(), source.name)
  assert.equal(await purpose.inputValue(), source.purpose)
  assert.equal(await zone.inputValue(), source.zone)
  assert.equal(await owner.inputValue(), 'New Owner')
  await name.fill('Willow Depot')
  await next()
  assert.equal(await button(form, '32 positions').getAttribute('aria-pressed'), 'true')
  await next()
  assert.equal(await staff.inputValue(), 'Miles')
  assert.equal(await box(form, 'Job description').inputValue(), people[0].charter)
  await click(form, 'Next employee')
  assert.equal(await staff.inputValue(), 'Julian')
  assert.equal(await box(form, 'Personality').inputValue(), people[1].personality)
  await staff.fill('Felix')
  await combo(form, 'Rank').selectOption('operator')
  await combo(form, 'Role template').selectOption({ label: 'Project manager' })
  assert.equal(await combo(form, 'Rank').inputValue(), 'operator')
  await combo(form, 'Rank').selectOption('manager')
  assert(await form.getByLabel('Allow staffing proposals', { exact: true }).isChecked())
  assert.equal(await box(form, 'Role').inputValue(), 'Project manager')
  const charter = await box(form, 'Job description').inputValue()
  assert(charter && charter !== people[1].charter)
  const personal = 'Concise and careful with delivery dates.'
  await box(form, 'Personality').fill(personal)
  await click(form, 'Previous employee')
  assert.equal(await staff.inputValue(), 'Miles')
  await click(form, 'Next employee')
  assert.equal(await staff.inputValue(), 'Felix')
  assert.equal(await box(form, 'Personality').inputValue(), personal)
  await next()
  await combo(form, 'AI source').selectOption('ollama')
  await click(form, 'Create company')
  await created()
  const copy = await current()
  assert.notEqual(copy.id, source.id)
  assert.equal(copy.name, 'Willow Depot')
  assert.equal(copy.purpose, source.purpose)
  assert.equal(copy.zone, source.zone)
  assert.equal(copy.revision, 1)
  assert.equal(copy.events.length, 1)
  assert(!copy.paused && !copy.background)
  for (const key of ['jobs', 'files', 'memos', 'turns', 'models']) assert.deepEqual(copy[key], [])
  assert.deepEqual(
    copy.employees.map((e) => e.name),
    ['New Owner', 'Miles', 'Felix'],
  )
  const [, miles, felix] = copy.employees
  assert.deepEqual([miles.rank, felix.rank], ['specialist', 'manager'])
  assert.deepEqual(copy.staffing, [felix.id])
  assert.deepEqual([felix.roles, felix.charter, felix.personality], [['Project manager'], charter, personal])
  for (const [i, employee] of [miles, felix].entries()) {
    assert.equal(employee.color, people[i].color)
    assert.equal(employee.station, people[i].station)
    assert.equal(employee.model, 'Local rules')
  }
  assert.deepEqual(await snapshot(source.id), source)

  await menu('Edit', 'Hire employee…')
  await box(inspector, 'Name').fill('Oliver')
  await combo(inspector, 'Role template').selectOption({ label: 'Recruiter' })
  await combo(inspector, 'Rank').selectOption('manager')
  const grant = inspector.getByLabel('Allow staffing proposals', { exact: true })
  assert(await grant.isChecked())
  await combo(inspector, 'Rank').selectOption('operator')
  assert.equal(await grant.count(), 0)
  assert.equal(await box(inspector, 'Roles, separated by commas').inputValue(), 'Recruiter')
  await click(inspector, 'Hire employee')
  await directory.getByText('Directory · 3/32').waitFor()
  await menu('Edit', 'Manage employee')
  assert.equal(await combo(inspector, 'Rank').inputValue(), 'operator')
  assert.equal(await combo(inspector, 'Reports to').inputValue(), 'E-01')
  assert.equal(await combo(inspector, 'Model').inputValue(), 'Local rules')
  assert.equal((await current()).employees.at(-1).rank, 'operator')
  const managed = box(inspector, 'Name')
  assert.equal(await managed.inputValue(), 'Oliver')
  await click(inspector, 'Previous employee')
  assert.equal(await managed.inputValue(), 'Felix')
  await click(inspector, 'Next employee')
  assert.equal(await managed.inputValue(), 'Oliver')
  assert.equal((await current()).revision, 2)
  assert.deepEqual(errors, [])
  console.log(
    'Passed template download, rejected and valid imports, roster edits, clean creation, Hire, Manage and Classic cursors.',
  )
} finally {
  hold.resolve()
  try {
    await browser?.close()
  } finally {
    runner.kill()
    await exit
    rmSync(home, { recursive: true, force: true })
  }
}
