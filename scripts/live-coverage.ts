// T26 · One signed-in Codex probe and three work turns in a disposable office.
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

const root = mkdtempSync(join(tmpdir(), 'ao-coverage-'))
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
  const role = 'Freight coordinator'
  const staff = (name: string, ...roles: string[]) => ({
    name,
    roles,
    model,
    charter: roles.includes(role)
      ? 'Share confirmed loading bay booking references with event producers.'
      : 'Help visiting crews prepare for exhibits.',
    personality: 'Direct and careful',
    color: '#417692',
  })
  await send({
    type: 'create',
    name: 'Exhibit Services',
    owner: 'Daniel',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      staff('Nathan', 'Event producer'),
      staff('Peter', role),
      // Fill the prompt's short colleague list before the relief coordinator.
      staff('Thomas Bennett', 'Exhibition production manager'),
      staff('Adrian Crawford', 'Visiting artist liaison'),
      staff('Martin Williams', 'Venue operations supervisor'),
      staff('Robert Hernandez', 'Facilities maintenance manager'),
      staff('Victor Phillips', 'Exhibition lighting designer'),
      staff('Jacob', 'Warehouse supervisor', role),
    ],
  })
  await send({ type: 'pause', id: 'E-102', value: true })
  const cover = store.get(company).employees.find((e) => e.roles[1] === role)
  assert(cover && !cover.paused)
  const code = `BAY-${randomInt(10000000, 100000000)}`
  writeFileSync(
    join(desks, cover.id, 'context.md'),
    `Orion exhibit loading bay booking reference is ${code}.`,
  )
  await send({
    type: 'task',
    owner: 'E-101',
    brief:
      'Ask for the Orion exhibit loading bay booking reference using @tools/ask with the exact quoted role "Freight coordinator". Address the role directly, without a directory lookup or an employee ID. Draft one sentence for the crew confirming the exact reference. Do not guess or send the message.',
  })
  const created = store.get(company)
  const first = taskContext(store, created, created.jobs[0], 5952).input
  assert(!first.includes(code) && !first.includes('Peter') && !first.includes(cover.name))
  await send({ type: 'play' })
  // Refuse a fallback to an employee ID before spending another turn.
  const expected = ['E-101', cover.id, 'E-101']
  for (const [i, employee] of expected.entries()) {
    restart()
    await new Scheduler(store).tick()
    const c = store.get(company)
    const turn = c.turns[i]
    console.log(turn?.employee, turn?.input, turn?.output, turn?.response, c.jobs[0].reason)
    assert.equal(c.turns.length, i + 1, c.jobs[0].reason)
    assert.equal(turn.employee, employee)
    assert(turn.status === 'verified' && turn.model === model && turn.input && turn.output)
    if (i === 0) {
      assert.match(turn.response?.trim() ?? '', /^@tools\/ask +"Freight coordinator" +\S.*$/)
      assert(!turn.response?.includes(code))
    } else assert(turn.response?.includes(code))
  }
  restart()
  const c = store.get(company)
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  assert.deepEqual(
    c.turns.map((turn) => turn.employee),
    expected,
  )
  assert.equal(new Set(c.turns.map((turn) => turn.lease)).size, expected.length)
  const file = c.files.find((f) => f.id === job.report)
  assert(file && file.author === 'E-101' && file.body === c.turns[2].response?.trim())
  assert.equal(readFileSync(join(desks, 'E-101', 'files', `${file.id}-result.md`), 'utf8'), file.body)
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
