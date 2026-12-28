// Run after npm run build. Only this disposable company uses Local rules.
// Exercise the real desktop runner, company Library and Logic inspector.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const probe = createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://127.0.0.1:' + port
const home = mkdtempSync(join(tmpdir(), 'Agent Office linked inventory — '))
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_HOME: home, AO_PORT: String(port) },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exit = once(runner, 'exit')
let browser, session
const company = randomUUID()
async function rpc(path, body = {}) {
  const response = await fetch(origin + '/api/' + path, {
    method: 'POST',
    headers: { Origin: origin, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()
  assert(response.ok, data.error)
  return data
}
const snapshot = () => rpc('snapshot?company=' + company)
const first = 'sku,location,available,order_id,incoming\r\nCARTON-1,West,8,,0\r\n'
const incoming = first.replace('8,,0', '8,L-1,4')
const other = first.replace('CARTON-1,West,8', 'BOX,East,7')
try {
  const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(10000) })
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  session = (await rpc('session', { ticket: new URLSearchParams(url.hash.slice(1)).get('ticket') })).session
  const people = ['Evan', 'Pete', 'Mark'].map((name) => ({
    name,
    roles: ['Analyst'],
    model: 'Local rules',
    charter: 'Check inventory.',
    color: '#447849',
    personality: 'Direct.',
  }))
  await rpc('command', {
    company,
    request: randomUUID(),
    expected: 0,
    command: { type: 'create', positions: 16, name: 'Store', owner: 'Adam', zone: 'UTC', people },
  })
  const folder = join(home, 'companies', 'company-001', 'library', 'reference')
  const path = join(folder, 'stock.csv')
  writeFileSync(path, first)
  writeFileSync(join(folder, 'other.csv'), other)
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 768 } })
  await page.addInitScript((auth) => sessionStorage.setItem('office-session', auth), session)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(10000)
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  await page.goto(origin)
  const panel = page.getByRole('complementary', { name: 'Inspector' })
  const button = (name, root = panel) => root.getByRole('button', { name, exact: true })
  const label = (name) => panel.getByLabel(name, { exact: true })
  const preview = () => button('Preview workflow').click()
  const publish = button('Publish')
  const rows = label('Source rows')
  const linked = label('Read from Library on each run')
  const file = label('Library CSV path')
  await button('Logic', page).click()
  assert.equal(await button('Publish inventory workflow…', page).count(), 0)
  await button('Tools', page).click()
  await button('Inventory…', page).click()
  await button('Publish inventory workflow…').click()
  await rows.fill(other)
  await label('Target units').fill('12')
  await preview()
  await panel.getByText(/BOX.*7 available.*5 units short/).waitFor()
  await linked.check()
  await file.fill('../stock.csv')
  await preview()
  await page
    .getByText(/Enter a CSV path relative/)
    .first()
    .waitFor()
  await file.fill('reference/stock.csv')
  await preview()
  await publish.waitFor()
  assert.equal(await rows.getAttribute('readonly'), '')
  await panel.getByText(/CARTON-1.*West.*8 available.*0 incoming.*12 target.*4 units short/).waitFor()
  await label('Weekdays').check()
  assert.equal(await publish.count(), 0)
  await preview()
  await publish.waitFor()
  await panel.getByRole('combobox', { name: /^Check/ }).selectOption('E-103')
  assert.equal(await publish.count(), 0)
  await label('Weekdays').uncheck()
  await preview()
  await publish.waitFor()
  assert.equal((await snapshot()).revision, 1, 'A preview wrote company data')
  writeFileSync(path, incoming)
  await publish.click()
  await page
    .getByText(/Library file changed/)
    .first()
    .waitFor()
  assert.equal((await snapshot()).revision, 1, 'Stale preview published')
  // Switch paths during a real read. Let the older response arrive last.
  const delayed = Promise.withResolvers()
  const held = Promise.withResolvers()
  await page.route(
    '**/api/catalog?*',
    async (route) => {
      const response = await route.fetch()
      held.resolve()
      await delayed.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  await preview()
  await Promise.race([
    held.promise,
    page.waitForTimeout(3000).then(() => {
      throw Error('Catalog did not receive the request.')
    }),
  ])
  await file.fill('reference/other.csv')
  await preview()
  await publish.waitFor()
  const received = page.waitForResponse((r) => r.url().includes('/api/catalog?'))
  delayed.resolve()
  await received
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.equal(await rows.inputValue(), other.replaceAll('\r\n', '\n'))
  await linked.uncheck()
  assert.equal(await rows.inputValue(), other.replaceAll('\r\n', '\n'))
  await linked.check()
  await file.fill('reference/stock.csv')
  await preview()
  await panel.getByText(/CARTON-1.*4 incoming.*0 units short/).waitFor()
  await publish.click()
  const run = button('Run v1', page)
  await run.waitFor()
  const published = await snapshot()
  assert.equal(published.jobs.length, 0)
  assert.equal(published.workflows[0].library, 'reference/stock.csv')
  assert.equal(published.workflows[0].reviewer, 'E-103')
  assert.equal(published.files[0].body, incoming)
  writeFileSync(path, first)
  await run.click()
  await panel.getByText('4 units short. No order placed.', { exact: true }).waitFor()
  const checked = await snapshot()
  assert.equal(checked.jobs[0].stage, 'complete')
  writeFileSync(path, incoming)
  await run.click()
  await panel.getByText('0 units short. No order placed.', { exact: true }).waitFor()
  const final = await snapshot()
  assert.equal(final.jobs.length, 2)
  assert.equal(final.jobs[1].stage, 'complete')
  assert.deepEqual(final.jobs[0], checked.jobs[0])
  assert.deepEqual(final.files.slice(0, checked.files.length), checked.files)
  const bytes = (id) => final.files.find((f) => f.id === id).body
  assert.equal(bytes(final.jobs[0].source), first)
  assert.equal(bytes(final.jobs[1].source), incoming)
  assert.match(bytes(final.jobs[0].report), /CARTON-1,West,8,0,12,4/)
  assert.match(bytes(final.jobs[1].report), /CARTON-1,West,8,4,12,0/)
  assert.deepEqual(errors, [])
  console.log('PASS Library CSV preview, stale and delayed reads, two fresh runs, immutable history')
} finally {
  try {
    await browser?.close()
  } finally {
    runner.kill()
    await exit
    rmSync(home, { recursive: true, force: true })
  }
}
