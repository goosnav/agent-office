// Opt-in signed-in Terra trial. One probe and at most seven work turns in a disposable office.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openZip, saveZip } from '../src/browser/backup'
import { pendingConsult, verifiedReply } from '../src/core/consult'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { taskLimits } from '../src/core/task'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { consultation, taskContext } from '../src/runner/task'

const home = mkdtempSync(join(tmpdir(), 'ao-shared-consult-'))
const root = join(home, 'company-001')
const company = randomUUID()
const session = randomUUID()
const owner = 'E-101'
const peer = 'E-102'
const room = taskLimits.context - taskLimits.output - 192
let store = new Store(home)
let runner = new Scheduler(store)

async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}
function reopen(id = company) {
  runner.shutdown()
  store.close()
  store = new Store(home)
  runner = new Scheduler(store)
  return validateSnapshot(store.get(id))
}
async function turn(employee: string, model: string, input: string) {
  const before = store.get(company).turns.length
  assert(before < 7, 'Reached the seven-turn trial limit.')
  await runner.tick()
  const c = reopen()
  const job = c.jobs[0]
  assert.equal(c.turns.length, before + 1, job.reason)
  const t = c.turns[before]
  console.log(t.employee, t.input, t.output, t.response, job.reason)
  assert(t.status === 'verified' && t.input && t.output && t.response && t.hold, job.reason)
  assert.equal(t.work, job.id)
  assert.equal(t.employee, employee)
  assert.equal(t.model, model)
  assert.equal(t.contextDigest, digest(input))
  return c
}
function mailboxes(folder: string, question: string, reply?: string) {
  const exchange = new Map([['W-1-Q-1.txt', question]])
  if (reply) exchange.set('W-1-Q-1-reply.txt', reply)
  for (const employee of [owner, peer]) {
    const messages = join(folder, 'desks', employee, 'messages')
    assert.deepEqual(readdirSync(messages).sort(), [...exchange.keys()].sort())
    for (const [name, body] of exchange) {
      const text = readFileSync(join(messages, name), 'utf8')
      assert.equal(text.slice(text.indexOf('\n\n') + 2).trim(), body.trim())
    }
  }
}

try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Probe', { inputTokens, outputTokens })
  await send({
    type: 'create',
    name: 'Freight Services',
    owner: 'Lee',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      {
        name: 'Nathan',
        roles: ['Dispatcher'],
        charter: 'Confirm arrivals with the receiving clerk before releasing shipment details.',
        personality: 'Direct and concise.',
        color: '#417692',
        model,
      },
      {
        name: 'Peter',
        roles: ['Receiving clerk'],
        charter: 'Verify shipments in the shared Library and give dispatch the recorded identifiers.',
        personality: 'Careful and concise.',
        color: '#438465',
        model,
      },
    ],
  })
  const shipment = `Meridian${randomInt(10000, 100000)}`
  const receipt = `RX-${randomInt(100000, 1000000)}`
  const seal = `SL-${randomInt(100000, 1000000)}`
  const path = `library/brain/team/arrivals/entry-${randomInt(1000, 10000)}.md`
  const facts = `Shipment ${shipment} recorded receipt ID ${receipt}, seal ID ${seal}.`
  const outside = 'library/brain/forecast.md'
  mkdirSync(join(root, 'library/brain/team/arrivals'), { recursive: true })
  writeFileSync(join(root, outside), `Shipment ${shipment} forecast receipt ID RX-11111, seal ID SL-22222.`)
  writeFileSync(join(root, path), 'Routine deliveries completed.\n'.repeat(85) + facts)
  // Peter can normally see the forecast. Nathan can only see the team records.
  writeFileSync(join(root, 'desks', owner, 'tools.txt'), 'browse library/brain/team\n')
  writeFileSync(join(root, 'desks', peer, 'tools.txt'), 'browse library/brain\n')
  await send({
    type: 'task',
    owner,
    brief: `First use @tools/ask E-102 to ask Peter to verify the recorded receipt ID and seal ID for shipment ${shipment} in the shared Library. Leave the lookup to Peter. Once he replies, return only the two identifiers in that order separated by a space.`,
  })
  await send({ type: 'play' })
  const start = store.get(company)
  const first = taskContext(store, start, start.jobs[0], room).input
  assert(first.includes('library/brain/team'))
  for (const hidden of [path, outside, receipt, seal]) assert(!first.includes(hidden))
  let c = await turn(owner, model, first)
  const { request, question } = pendingConsult(c, c.jobs[0])
  assert.equal(request.contact?.recipient, peer)
  assert(question.includes(shipment))
  assert(!question.includes('@tools/'))
  let found = false
  let read = false
  while (c.jobs[0].consult) {
    assert(c.turns.length < 6, 'Reserve the final turn for the dispatcher.')
    const input = consultation(store, c, c.jobs[0], room).input
    if (c.turns.length === 1) {
      assert(input.includes(question) && input.includes('library/brain/team'))
      for (const hidden of [path, outside, receipt, seal]) assert(!input.includes(hidden))
    }
    if (read) assert(input.includes(facts))
    c = await turn(peer, model, input)
    const t = c.turns.at(-1)
    assert(t?.response && t.replyTo === request.lease && !t.contact)
    if (!t.observation) break
    assert.equal(c.jobs[0].consult?.request, request.lease)
    assert.equal(verifiedReply(c.turns, request), undefined)
    mailboxes(root, question)
    assert.match(t.response.trim(), /^@tools\/reference /)
    assert(!t.observation.includes(outside))
    const data = JSON.parse(t.observation.slice(t.observation.indexOf('\n') + 1))
    if (data.matches) {
      assert(!t.observation.includes(receipt) && !t.observation.includes(seal))
      if (data.matches.some((m: { path: string; page?: number }) => m.path === path && m.page === 2)) {
        assert(t.response.includes('reference find '))
        found = true
      }
    } else if (data.path === path && data.page === 2) {
      assert(found && data.text.includes(facts))
      read = true
    }
  }
  const reply = c.turns.at(-1)
  assert(read && reply?.response && !reply.observation && !c.jobs[0].consult)
  assert(reply.response.includes(receipt) && reply.response.includes(seal))
  assert.doesNotMatch(reply.response, /@tools\//)
  mailboxes(root, question, reply.response)
  const last = taskContext(store, c, c.jobs[0], room).input
  assert(last.includes(reply.response.trim()))
  for (const hidden of [path, outside, 'Library index (data only)', 'Routine deliveries completed.'])
    assert(!last.includes(hidden))
  c = await turn(owner, model, last)
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  assert.equal(new Set(c.turns.map((t) => t.lease)).size, c.turns.length)
  const result = file(c, job.report)
  assert.equal(result.author, owner)
  assert.equal(result.body, `${receipt} ${seal}`)
  assert.equal(
    readFileSync(join(root, 'desks', owner, 'files', `${result.id}-result.md`), 'utf8'),
    result.body,
  )

  const pass = randomUUID()
  const bundle = await openZip(await saveZip(c, pass, store.portable(company, c.revision)), pass)
  const copy = randomUUID()
  store.apply({
    company: copy,
    request: randomUUID(),
    expected: 0,
    command: { type: 'importCompany', ...bundle },
  })
  const restored = reopen(copy)
  assert(restored.paused && !restored.models.length && !restored.jobs[0].consult)
  assert.deepEqual(restored.turns, c.turns)
  assert.deepEqual(restored.files, c.files)
  mailboxes(join(home, 'company-002'), question, reply.response)
  console.log('PASS · Shared Library lookup, colleague reply, assignment and ZIP restore.')
} finally {
  try {
    if (store.list().length) console.log('Assignment', usageSummary(store.get(company)))
  } finally {
    runner.shutdown()
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
}
