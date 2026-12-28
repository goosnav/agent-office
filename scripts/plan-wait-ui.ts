// Run after a client build. Playwright serves the built app and an in-memory
// company. No desktop runner, model requests, credentials or sign-in.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { commit } from '../src/core/company'
import { analysts } from '../src/core/team'
import { summary } from '../src/core/transaction'
import { EnvelopeSchema } from '../src/core/types'

const dist = resolve(process.env.AO_CLIENT_DIST ?? 'dist')
const origin = 'http://127.0.0.1:43981'
const now = Date.now()
const reset = now + 60_000
const local = `spruce:3b@${'a'.repeat(64)}`
const second = `cedar:7b@${'b'.repeat(64)}`
const api = `openai+env/fixture@${'c'.repeat(64)}`
const codex = `codex+plan/default@${'d'.repeat(64)}`
let c = commit(
  undefined,
  randomUUID(),
  {
    type: 'create',
    name: 'Workshop',
    owner: 'Lee',
    positions: 16,
    zone: 'UTC',
    model: local,
    people: analysts.map((e) => ({ ...e, model: local })),
  },
  now,
  randomUUID(),
)
function step(command: Parameters<typeof commit>[2]) {
  c = commit(c, c.id, command, now, randomUUID())
}
for (const model of [second, api, codex]) step({ type: 'bind', model, enabled: true })
step({
  type: 'hire',
  people: [
    { ...analysts[0], model: second, name: 'Chris' },
    { ...analysts[1], model: api, name: 'Ali' },
  ],
})
step({ type: 'management', enabled: true, manager: 'E-102', objective: 'Check deliveries.' })
step({ type: 'task', owner: 'E-101', brief: 'Check pickup hours.' })
step({ type: 'claim', id: 'W-1', lease: 'first' })
step({ type: 'finish', lease: 'first', inputTokens: 12, outputTokens: 3, output: 'Open until 6.' })
for (const owner of ['E-101', 'E-103', 'E-104']) step({ type: 'task', owner, brief: 'Review pickup orders.' })
step({ type: 'ask', recipient: 'E-101', body: 'Any delays?' })
step({ type: 'meet', chair: 'E-101', guests: ['E-102'], agenda: 'Delivery times' })
step({ type: 'planWait', models: [local, second], reason: 'ollama' })
step({ type: 'planWait', models: [api], reason: 'apiKey' })
step({ type: 'planWait', models: [codex], reason: 'quota', until: reset })

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(6000)
  await page.clock.setFixedTime(now)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const { origin: host, pathname, searchParams } = new URL(request.url())
    assert.equal(host, origin)
    if (!pathname.startsWith('/api/')) {
      const path = resolve(dist, pathname === '/' ? 'index.html' : pathname.slice(1))
      assert(path.startsWith(dist + sep))
      return route.fulfill({ path })
    }
    if (pathname === '/api/session') return route.fulfill({ json: { session: randomUUID() } })
    if (pathname === '/api/workspace') {
      assert.equal(searchParams.get('company'), c.id)
      return route.fulfill({ json: { machineAccess: true } })
    }
    if (pathname === '/api/issues') return route.fulfill({ json: [] })
    if (pathname === '/api/list') return route.fulfill({ json: [summary(c)] })
    if (pathname === '/api/snapshot')
      return route.fulfill({ json: Number(searchParams.get('revision')) === c.revision ? null : c })
    if (pathname === '/api/source-status')
      return route.fulfill({ json: { installed: false, signedIn: false, detail: 'Offline fixture' } })
    if (pathname === '/api/source-missing') return route.fulfill({ json: [api] })
    if (pathname === '/api/models') return route.fulfill({ json: [{ model: local, bytes: 15_000_000 }] })
    if (pathname === '/api/command') {
      const envelope = EnvelopeSchema.parse(request.postDataJSON())
      assert.equal(envelope.company, c.id)
      assert.equal(envelope.expected, c.revision)
      assert.deepEqual(envelope.command, { type: 'bind', model: local, enabled: true })
      step(envelope.command)
      return route.fulfill({ json: { snapshot: c } })
    }
    errors.push(`Unexpected endpoint ${pathname}`)
    return route.abort()
  })
  await page.goto(`${origin}/#ticket=${randomUUID()}`)
  const panel = page.getByRole('complementary', { name: 'Inspector' })
  const notices = panel.getByRole('region', { name: 'Waiting for connections' })
  const limits = panel.locator('details').filter({ has: page.getByText('Adjust token limits…') })
  const directory = page.getByRole('navigation', { name: 'Directory' })
  await directory.getByRole('button', { name: 'Server Rack' }).click()
  await panel.getByText('Full computer access.', { exact: true }).waitFor()
  await notices.waitFor()
  assert.equal(await notices.getByRole('status').count(), 3)
  const localWait = notices.getByRole('status').filter({ hasText: /Ollama/ })
  assert.match(await localWait.innerText(), /spruce:3b.*cedar:7b.*reconnect/is)
  assert.match(await notices.innerText(), /OpenAI.*fixture.*key.*W-4/is)
  const quota = notices.getByRole('status').filter({ hasText: /Codex plan/ })
  const next = await page.evaluate((n) => new Date(n).toLocaleString(), reset)
  assert((await quota.innerText()).includes(`Next check ${next}`))
  await notices.getByText('5 queued').press('Enter')
  await notices.getByText('W-2, W-3, M-1, D-1, R-1').waitFor()
  assert.equal(await limits.getAttribute('open'), null)
  assert.doesNotMatch(await panel.innerText(), /Waiting for capacity|Test the same key and model again/)
  await page.getByLabel('AI model', { exact: true }).selectOption(local)
  if (process.env.AO_SHOTS) await panel.screenshot({ path: resolve(process.env.AO_SHOTS, 'rack.png') })
  await page.setViewportSize({ width: 375, height: 810 })
  await notices.waitFor()
  assert(await notices.evaluate((el) => el.scrollWidth <= el.clientWidth))
  if (process.env.AO_SHOTS) await panel.screenshot({ path: resolve(process.env.AO_SHOTS, 'rack-mobile.png') })
  await panel.getByRole('button', { name: 'Reconnect' }).click()
  await localWait.waitFor({ state: 'hidden' })
  assert.equal(await notices.getByRole('status').count(), 2)
  assert.equal(c.turns.length, 1)
  await page.clock.setFixedTime(reset)
  await quota.waitFor({ state: 'hidden' })
  assert.equal(await notices.getByRole('status').count(), 1)

  // An absent model affects only work for that particular model.
  step({ type: 'planWait', models: [second], reason: 'missingModel' })
  await notices.getByText('Queued · W-3').waitFor()
  assert.match(await notices.innerText(), /cedar:7b.*missing.*reconnect/is)
  assert.doesNotMatch(await notices.innerText(), /W-2|M-1|D-1|R-1|spruce:3b/)
  assert.equal(await limits.getAttribute('open'), null)

  // A genuine budget failure must still reveal the limit controls.
  step({ type: 'budget', daily: 100, reserve: 0, burst: 100, hours: 1 })
  await panel.getByText('Waiting for capacity · 4').waitFor()
  assert(await limits.evaluate((el) => el.hasAttribute('open')))
  assert.match(await panel.innerText(), /Cannot fit/)
  assert.deepEqual(errors, [])
  console.log('PASS · Grouped connection waits, queued work, reconnect, expiry and separate token limits.')
} finally {
  await browser.close()
}
