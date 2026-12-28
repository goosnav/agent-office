// Run with tsx scripts/human-question.ts after a client build. Playwright
// serves the assets and a temporary Store locally. No scheduler or providers.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { checklist } from '../src/core/checklist'
import { contactFor } from '../src/core/consult'
import { analysts, human } from '../src/core/team'
import { type Command, EnvelopeSchema } from '../src/core/types'
import { ready } from '../src/core/work'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const dist = resolve(process.env.AO_CLIENT_DIST ?? 'dist')
const origin = 'http://127.0.0.1:43979'
const root = mkdtempSync(join(tmpdir(), 'ao-human-question-'))
const company = randomUUID()
const employee = 'E-101'
const model = `fixture:1b@${'a'.repeat(64)}`
const answer = 'Use the blue linen cover.'
let store = new Store(root)
const send = (command: Command) =>
  store.apply({ company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }).snapshot

function seed() {
  const created = send({
    type: 'create',
    name: 'Lighthouse Press',
    owner: 'Daniel',
    positions: 16,
    zone: 'UTC',
    model,
    people: [{ ...analysts[0], model }],
  })
  const { id, name, color, personality, charter, model: ownerModel } = human(created)
  send({ type: 'edit', id, name, color, personality, charter, model: ownerModel, roles: ['CEO', 'Designer'] })
  const task = send({ type: 'task', owner: employee, brief: 'Confirm the cover choice with the Designer.' })
  const lease = randomUUID()
  const claimed = store.step(company, { type: 'claim', id: task.jobs[0].id, lease })
  const output = '@tools/ask "Designer" Which cover?'
  const contact = contactFor(claimed, employee, output)
  assert.equal(contact?.recipient, 'E-01')
  const waiting = store.step(company, {
    type: 'finish',
    lease,
    output,
    contact,
    inputTokens: 160,
    outputTokens: 12,
  })
  assert.equal(waiting.background, false)
  assert.equal(waiting.jobs[0].consult?.recipient, 'E-01')
  assert.equal(ready(waiting), undefined)
}

async function respond() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(7000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', async (route) => {
      const request = route.request()
      const { origin: host, pathname, searchParams } = new URL(request.url())
      assert.equal(host, origin)
      if (!pathname.startsWith('/api/')) {
        const file = resolve(dist, pathname === '/' ? 'index.html' : pathname.slice(1))
        assert(file.startsWith(dist + sep))
        return route.fulfill({ path: file })
      }
      if (pathname === '/api/session') return route.fulfill({ json: { session: randomUUID() } })
      if (pathname === '/api/issues') return route.fulfill({ json: [] })
      if (pathname === '/api/list') return route.fulfill({ json: store.list() })
      if (pathname === '/api/snapshot') {
        assert.equal(searchParams.get('company'), company)
        const c = store.get(company)
        return route.fulfill({ json: Number(searchParams.get('revision')) === c.revision ? null : c })
      }
      if (pathname === '/api/command') {
        const envelope = EnvelopeSchema.parse(request.postDataJSON())
        assert.equal(envelope.company, company)
        const { snapshot } = store.apply(envelope)
        return route.fulfill({ json: { snapshot } })
      }
      errors.push(`Unexpected endpoint ${pathname}`)
      return route.abort()
    })
    await page.goto(`${origin}/#ticket=${randomUUID()}`)
    await page.getByRole('button', { name: 'My work (1)', exact: true }).click()
    const row = page.getByRole('button', { name: /^Q-1 ·/ })
    await row.click()
    const details = page.getByRole('article', { name: 'Work details' })
    await details.getByText('Which cover?').waitFor()
    await details.getByRole('button', { name: 'Respond', exact: true }).click()
    await details.getByLabel('Your response', { exact: true }).fill(answer)
    await details.getByRole('button', { name: 'Send response', exact: true }).click()
    await page.getByRole('button', { name: 'My work (0)', exact: true }).waitFor()
    await row.waitFor({ state: 'detached' })
    await page.getByText('You’re caught up.').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

try {
  seed()
  await respond()
  store.close()
  store = new Store(root)
  const c = store.get(company)
  assert.deepEqual(checklist(c), [])
  assert.equal(c.turns.length, 1, 'A human answer should not create a model turn.')
  assert.equal(c.memos.at(-1)?.author, 'E-01')
  assert.equal(c.memos.at(-1)?.recipient, employee)
  const job = c.jobs[0]
  assert.equal(job.consult, undefined)
  assert.equal(ready(c)?.id, job.id)
  assert(taskContext(store, c, job, 5952).input.includes(answer))
  console.log('PASS · A Designer response clears My work and returns the answer to the original assignment.')
} finally {
  store.close()
  rmSync(root, { recursive: true, force: true })
}
