// Explicit live test. Uses one native subscription connection check and
// two real employee turns. Synthetic inputs only. Never supply an API key.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const source = process.argv[2] ?? 'codex'
assert(['codex', 'claude'].includes(source))
const port = '43989'
const home = mkdtempSync(join(tmpdir(), 'agent-office-plan-'))
const origin = 'http://127.0.0.1:' + port
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_HOME: home, AO_PORT: port },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exit = once(runner, 'exit')
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()))
const label = (name) => page.getByLabel(name, { exact: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
let session = ''
async function call(path, body = {}) {
  const response = await fetch(origin + '/api/' + path, {
    method: 'POST',
    headers: { Origin: origin, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  assert(response.ok, data.error)
  return data
}
try {
  const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  await page.goto(url.href)
  await label('Company template').selectOption({ label: 'Inventory team' })
  await label('Company name').fill('Cedar Parts')
  await label('Your name').fill('John')
  for (let i = 0; i < 3; i++) await click('Next')
  if (source === 'claude') await label('AI source').selectOption('claude')
  await page.getByRole('button', { name: 'Test and use', exact: true }).waitFor({ timeout: 12000 })
  assert.equal(await label('AI source').inputValue(), source, 'Expected verified CLI plan')
  if (process.argv[3]) {
    const select = label('AI model')
    if (await select.locator('option').evaluateAll((items, id) => items.some(item => item.value === id), process.argv[3])) {
      await select.selectOption(process.argv[3])
    } else {
      await select.selectOption('*')
      await label('Model ID').fill(process.argv[3])
    }
  }
  if (process.env.AO_PLAN_SCREEN) await page.screenshot({ path: '.work/cli-wizard.png' })
  const test = page.waitForResponse(origin + '/api/source-test', { timeout: 68000 })
  await click('Test and use')
  const receipt = await (await test).json()
  assert(receipt.model?.startsWith(source + '+plan/'), receipt.error)
  console.log('Native test', receipt.model.split('@')[0], receipt.inputTokens, receipt.outputTokens)
  const develop = page.getByRole('checkbox', { name: /Develop profiles with AI/ })
  assert(await develop.isChecked())
  await develop.uncheck()
  await page.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
  await click('Create company')
  await page.getByRole('dialog', { name: 'New company', exact: true }).waitFor({ state: 'hidden' })
  const company = await label('Company').inputValue()
  session = await page.evaluate(() => sessionStorage.getItem('office-session'))
  const snapshot = () => call('snapshot?company=' + company)
  let c = await snapshot()
  const send = async (command) =>
    (await call('command', { company, expected: c.revision, request: randomUUID(), command })).snapshot
  assert.deepEqual(c.models, [receipt.model])
  assert.equal(c.turns.length, 0)
  const stock = randomInt(7, 40),
    incoming = randomInt(2, 7),
    gap = randomInt(1, 9),
    target = stock + incoming + gap
  const row = `P-${randomInt(100, 999)},East,${stock},PO13,${incoming}`
  c = await send({
    type: 'assign',
    title: 'Cedar delivery',
    csv: 'sku,location,available,order_id,incoming\n' + row + '\n' + row,
    owner: 'E-101',
    reviewer: 'E-102',
  })
  c = await send({ type: 'reply', id: c.jobs[0].id, target, remember: true })
  const end = Date.now() + 192000
  while (c.jobs[0].stage !== 'complete' && Date.now() < end) {
    assert(c.turns.length <= 2)
    assert.notEqual(c.jobs[0].stage, 'blocked', c.jobs[0].reason)
    await delay(500)
    c = await snapshot()
  }
  const j = c.jobs[0]
  assert.equal(j.stage, 'complete')
  assert.deepEqual(
    c.turns.map((t) => t.employee),
    ['E-101', 'E-102'],
  )
  for (const t of c.turns) {
    assert(
      t.model === receipt.model &&
        t.status === 'verified' &&
        t.hold.tokens === 8704 &&
        t.input > 0 &&
        t.output > 0,
    )
    const result = JSON.parse(t.response)
    assert.deepEqual(
      [result.available, result.incoming, result.target, result.shortfall],
      [stock, incoming, target, gap],
    )
    console.log(t.employee, t.input, t.output, result.note)
  }
  for (const [employee, name] of [
    ['E-101', j.report + '-stock.csv'],
    ['E-102', j.result + '-review.txt'],
  ]) {
    const file = readFileSync(
      join(home, 'companies', 'company-001', 'desks', employee, 'files', name),
      'utf8',
    )
    assert(file.trim())
    console.log(name, file.slice(0, 240))
  }
  assert.equal(j.reason, gap + ' units short. No order placed.')
  assert.deepEqual(errors, [])
  console.log('Verified native plan workflow.', { stock, incoming, target, gap })
} finally {
  await browser.close()
  runner.kill()
  await exit
  rmSync(home, { recursive: true, force: true })
}
