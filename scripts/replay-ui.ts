// T19/T58 · node --import tsx scripts/replay-ui.ts
// Local Vite client + real temporary SQLite stores. No scheduler or model calls.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { analysts } from '../src/core/team'
import { type Command, type Envelope, EnvelopeSchema } from '../src/core/types'
import { Store } from '../src/runner/store'

const root = mkdtempSync(join(tmpdir(), 'ao-replay-'))
let store = new Store(root)
const first = randomUUID()
const second = randomUUID()
const model = `fixture:1b@${'b'.repeat(64)}`
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
})
const browser = await chromium.launch()
const seen: Envelope[] = []
const errors: string[] = []
const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, serviceWorkers: 'block' })
page.setDefaultTimeout(8000)
page.on('pageerror', (error) => errors.push(error.message))
const panel = page.getByRole('complementary', { name: 'Inspector' })
const directory = page.getByRole('navigation', { name: 'Directory' })
const employee = directory.getByRole('button', { name: /Miles/ })
const picker = page.getByLabel('Company', { exact: true })
const task = panel.locator('textarea')
const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
const synced = (company: string) =>
  page.getByText('Synced · Rev ' + store.get(company).revision, { exact: true }).waitFor()
const alert = page.getByRole('alert')
const unconfirmed = () => alert.filter({ hasText: 'Save unconfirmed' }).waitFor()
const markers = () =>
  page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.includes('/unconfirmed/')))
function otherTab(command: Command) {
  store.apply({ company: first, expected: store.get(first).revision, request: randomUUID(), command })
}
async function switchTo(company: string) {
  await picker.selectOption(company)
  await page.waitForFunction(
    (id) => document.querySelector<HTMLSelectElement>('[aria-label="Company"]')?.value === id,
    company,
  )
  await page.locator('.shell[aria-busy=false]').waitFor()
  await synced(company)
}
async function assign(brief: string) {
  await employee.click()
  await click('Assign')
  await task.fill(brief)
  await click('Assign now')
}
let fault: 'lost' | 'truncated' | 'offline' | undefined
try {
  for (const company of [first, second])
    store.apply({
      company,
      request: randomUUID(),
      expected: 0,
      command: {
        type: 'create',
        name: 'Same name',
        owner: 'Chris',
        zone: 'UTC',
        positions: 16,
        model,
        people: analysts.map((person) => ({ ...person, model })),
      },
    })
  await server.listen()
  const base = server.resolvedUrls!.local[0]
  await page.route('**/*', async (route) => {
    const request = route.request()
    const { origin, pathname, searchParams } = new URL(request.url())
    if (origin !== new URL(base).origin) return route.abort()
    if (!pathname.startsWith('/api/')) return route.continue()
    const reply = (json: unknown) => route.fulfill({ json })
    switch (pathname) {
      case '/api/session':
        return reply({ session: randomUUID() })
      case '/api/issues':
        return reply([])
      case '/api/list':
        return reply(store.list())
      case '/api/snapshot': {
        const c = store.get(searchParams.get('company')!)
        return reply(c.revision === Number(searchParams.get('revision')) ? null : c)
      }
      case '/api/command': {
        const v = EnvelopeSchema.parse(request.postDataJSON())
        seen.push(v)
        const failure = fault
        fault = undefined
        if (failure === 'offline') return route.abort('connectionreset')
        try {
          const result = store.replay(v) ?? store.apply(v)
          if (failure === 'lost') {
            store.close()
            store = new Store(root)
            return route.abort('connectionreset')
          }
          if (failure === 'truncated') return route.fulfill({ body: '{"snapshot":' })
          return reply(result)
        } catch (err) {
          return route.fulfill({ status: 400, json: { error: (err as Error).message } })
        }
      }
      default:
        errors.push('Unexpected ' + pathname)
        return route.abort()
    }
  })
  await page.goto(base + '#ticket=' + randomUUID())
  await page.getByRole('button', { name: /Open company-001/ }).click()
  assert.equal(await picker.inputValue(), first)

  // The runner commits, restarts and loses its reply. Polling already
  // shows the new revision by the time the owner retries the submission.
  const brief = 'Produce the single requested release draft'
  fault = 'lost'
  await assign(brief)
  await unconfirmed()
  await synced(first)
  assert.equal(store.get(first).jobs.length, 1)
  assert.equal((await markers()).length, 1)
  assert(!JSON.stringify(await markers()).includes(brief))
  assert.equal(seen.length, 1)

  // The same task and employee in a different company are independent.
  await switchTo(second)
  assert.equal(await alert.count(), 0)
  await assign(brief)
  await task.waitFor({ state: 'hidden' })
  await synced(second)
  assert.equal(store.get(second).jobs.length, 1)
  assert.deepEqual(seen[1].command, seen[0].command)
  assert.notEqual(seen[1].request, seen[0].request)
  otherTab({ type: 'memo', kind: 'message', recipient: 'E-101', body: 'Intervening change' })
  await switchTo(first)
  await page.reload()
  await employee.click()
  await click('Assign')
  assert.equal(await task.inputValue(), brief)
  await click('Assign now')
  await task.waitFor({ state: 'hidden' })
  assert.deepEqual(seen[2], seen[0])
  assert.equal(store.get(first).jobs.length, 1)
  assert.equal((await markers()).length, 0)

  // Once confirmed, an intentional repeat must get a new request ID.
  await assign(brief)
  await task.waitFor({ state: 'hidden' })
  assert.notEqual(seen[3].request, seen[0].request)
  assert.equal(store.get(first).jobs.length, 2)

  // Allow a queued chat reply to finish before the user checks their send.
  await click('Talk')
  const message = panel.getByLabel('Message', { exact: true })
  await message.fill('Check the release date.')
  fault = 'lost'
  await click('Send')
  await unconfirmed()
  const lease = randomUUID()
  store.step(first, { type: 'answer', id: store.get(first).memos.at(-1)!.id, lease })
  store.step(first, { type: 'finish', lease, inputTokens: 80, outputTokens: 10, output: 'It is Friday.' })
  await panel.getByText('It is Friday.').waitFor()
  await click('Send')
  await page.waitForFunction(
    () => document.querySelector<HTMLTextAreaElement>('[aria-label=Message]')?.value === '',
  )
  assert.deepEqual(seen.at(-1), seen.at(-2))
  assert.equal(store.get(first).memos.filter((m) => m.body === 'Check the release date.').length, 1)

  // A later email must not change which message opens after replay.
  await directory.getByRole('button', { name: 'Mail', exact: true }).click()
  await click('New')
  await panel.getByLabel('Subject', { exact: true }).fill('First letter')
  await panel.getByLabel('Message', { exact: true }).fill('Find the original letter.')
  fault = 'truncated'
  await click('Send')
  await unconfirmed()
  otherTab({
    type: 'mail',
    recipient: 'E-101',
    cc: [],
    reply: false,
    subject: 'Another letter',
    body: 'Later message',
  })
  await synced(first)
  await click('Send')
  await panel.locator('.mailRead').getByText('Find the original letter.').waitFor()
  assert.deepEqual(seen.at(-1), seen.at(-2))
  assert.equal(store.get(first).memos.filter((m) => m.mail).length, 2)

  // Losing an acknowledgment must not convene the same meeting a second
  // time, even if it ended before the caller could check the receipt.
  const agenda = 'Review the revised shipping schedule.'
  async function invite() {
    await panel.getByLabel('Chair', { exact: true }).selectOption('E-101')
    await panel.getByLabel(/Invite .*E-102/).check()
    await panel.getByLabel('Agenda', { exact: true }).fill(agenda)
    await click('Start meeting')
  }
  await directory.getByRole('button', { name: 'Meetings', exact: true }).click()
  fault = 'lost'
  await invite()
  await unconfirmed()
  assert.equal(store.get(first).meetings?.length, 1)
  otherTab({ type: 'endMeeting', id: 'R-1' })
  await synced(first)
  await invite()
  await page.waitForFunction(
    () => document.querySelector<HTMLTextAreaElement>('[aria-label=Agenda]')?.value === '',
  )
  assert.deepEqual(seen.at(-1), seen.at(-2))
  assert.equal(store.get(first).meetings?.length, 1)

  // A request lost before dispatch cannot sidestep normal revision checks.
  fault = 'offline'
  await assign('Unsent task')
  await unconfirmed()
  otherTab({ type: 'memo', kind: 'message', recipient: 'E-101', body: 'Concurrent note' })
  await synced(first)
  await click('Assign now')
  await alert.filter({ hasText: 'Another view' }).waitFor()
  assert.deepEqual(seen.at(-1), seen.at(-2))
  assert.equal((await markers()).length, 0)
  assert.equal(store.get(first).jobs.length, 2)

  // A changed brief is distinct. The original receipt still requires
  // current authority, even after an unrelated successful submission.
  fault = 'lost'
  await task.fill('Submit before transfer')
  await click('Assign now')
  await unconfirmed()
  const original = seen.at(-1)!
  await synced(first)
  await task.fill('New work')
  await click('Assign now')
  await task.waitFor({ state: 'hidden' })
  assert.notEqual(seen.at(-1)?.request, original.request)
  assert.equal(store.get(first).jobs.length, 4)
  otherTab({ type: 'transfer', id: 'E-101', swap: false })
  await synced(first)
  await assign('Submit before transfer')
  await alert.filter({ hasText: 'This request cannot be replayed' }).waitFor()
  assert.deepEqual(seen.at(-1), original)
  assert.equal(store.get(first).jobs.length, 4)
  assert.equal(store.get(second).jobs.length, 1)

  // A new emergency stop must still act on a subsequent activation.
  const stop = page.getByRole('button', { name: 'Stop', exact: true })
  const activate = page.getByRole('button', { name: 'Activate', exact: true })
  fault = 'lost'
  await stop.click()
  await activate.waitFor()
  otherTab({ type: 'play' })
  await stop.click()
  await activate.waitFor()
  assert.notEqual(seen.at(-1)?.request, seen.at(-2)?.request)
  assert(store.get(first).paused)
  assert.deepEqual(errors, [])
  console.log(
    'T19/T58 passed · lost reply, restart, reload, independent office, chat, mail, meeting, stale revision, changed authority, stop',
  )
} finally {
  await browser.close()
  await server.close()
  store.close()
  rmSync(root, { recursive: true, force: true })
}
