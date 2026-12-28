// Opt-in signed-in Codex trial. One probe, at most six work ticks, disposable office.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const root = mkdtempSync(join(tmpdir(), 'ao-consult-'))
const company = randomUUID()
const session = randomUUID()
const desks = join(root, 'company-001', 'desks')
let store = new Store(root)
function restart() {
  store.close()
  store = new Store(root)
}
async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}

let probeIn = 0
let probeOut = 0
try {
  const probe = await sources.test(session, { source: 'codex', model: 'gpt-6.1-terra' })
  probeIn = probe.inputTokens
  probeOut = probe.outputTokens
  const model = probe.model
  await send({
    type: 'create',
    name: 'Exhibit Services',
    owner: 'Daniel',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      {
        name: 'Nathan',
        roles: ['Event producer'],
        charter: 'Prepare accurate delivery instructions for visiting crews.',
        personality: 'Direct and friendly',
        color: '#417692',
        model,
      },
      {
        name: 'Peter',
        roles: ['Freight coordinator'],
        charter: 'Confirm loading bay bookings and share booking references with our event producers.',
        personality: 'Careful and concise',
        color: '#438465',
        model,
      },
    ],
  })
  const code = 'BAY-' + randomInt(10000000, 100000000)
  writeFileSync(
    join(desks, 'E-102', 'context.md'),
    'Orion exhibit loading bay booking reference is ' + code + '.',
  )
  await send({
    type: 'task',
    owner: 'E-101',
    brief:
      'Ask Peter (E-102) for the exact loading bay booking reference for the Orion exhibit. Draft one sentence for our crew confirming the reference. Do not guess or send the message.',
  })
  const created = store.get(company)
  const first = taskContext(store, created, created.jobs[0], 5952).input
  assert(first.includes('@tools/ask') && !first.includes(code))
  await send({ type: 'play' })
  // Recover each employee's next step from disk, including the return to Nathan.
  for (let i = 0; i < 6; i++) {
    restart()
    const before = store.get(company).turns.length
    await new Scheduler(store).tick()
    const c = store.get(company)
    const turn = c.turns.at(-1)
    console.log(turn?.employee, turn?.input, turn?.output, turn?.response, c.jobs[0].reason)
    assert.equal(c.turns.length, before + 1, c.jobs[0].reason)
    assert(turn && turn.status === 'verified' && turn.model === model && turn.input && turn.output)
    if (c.jobs[0].stage === 'complete') break
  }
  restart()
  const c = store.get(company)
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  const asks = c.turns.filter((t) => t.response?.trim().startsWith('@tools/ask'))
  const replies = c.turns.filter((t) => t.employee === 'E-102')
  assert.equal(asks.length, 1)
  assert.equal(replies.length, 1)
  const [ask] = asks
  const [reply] = replies
  const final = c.turns.at(-1)
  assert.equal(ask.employee, 'E-101')
  assert.match(ask.response?.trim() ?? '', /^@tools\/ask +E-102 +\S.*$/)
  assert(!ask.response?.includes(code))
  assert(reply.response?.includes(code))
  assert(final && final.employee === 'E-101' && final.response?.includes(code))
  assert(c.turns.indexOf(ask) < c.turns.indexOf(reply) && c.turns.indexOf(reply) < c.turns.indexOf(final))
  assert.equal(new Set(c.turns.map((t) => t.lease)).size, c.turns.length)
  const file = c.files.find((f) => f.id === job.report)
  assert(file && file.author === 'E-101' && file.body === final.response?.trim())
  assert.equal(readFileSync(join(desks, 'E-101', 'files', file.id + '-result.md'), 'utf8'), file.body)
} finally {
  try {
    const turns = store.list().length ? store.get(company).turns : []
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        probeIn,
        probeOut,
        turns: turns.length,
        totalIn: turns.reduce((sum, t) => sum + (t.input ?? 0), probeIn),
        totalOut: turns.reduce((sum, t) => sum + (t.output ?? 0), probeOut),
        unmetered: turns.filter((t) => !t.input || !t.output).length + Number(!probeIn || !probeOut),
      }),
    )
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
}
