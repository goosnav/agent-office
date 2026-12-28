import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { admission, budgetState, taskTokens } from '../src/core/budget'
import { commit } from '../src/core/company'
import { nextQuestion } from '../src/core/conversation'
import { nextDispatch } from '../src/core/management'
import { nextMeeting } from '../src/core/meetings'
import { planWaitFor, type PlanWaitStep } from '../src/core/planWait'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { type Command, CommandSchema, type Company, type WorkerCommand } from '../src/core/types'
import { ready } from '../src/core/work'
import { Store } from '../src/runner/store'

const at = Date.UTC(2026, 11, 21)
const until = at + 15_000
const model = `codex+plan/default@${'a'.repeat(64)}`
const alias = `codex+plan/other@${'b'.repeat(64)}`
const create = {
  type: 'create',
  owner: 'Lee',
  name: 'Workshop',
  positions: 16,
  zone: 'UTC',
  model,
  people: analysts.map((e) => ({ ...e, model })),
} as const
const wait: PlanWaitStep = { type: 'planWait', models: [model], reason: 'timeout', until }
const task = { type: 'task', owner: 'E-101', brief: 'Check deliveries.' } as const
const ask = { type: 'ask', recipient: task.owner, body: 'Any delays?' } as const
const office = () => commit(undefined, randomUUID(), create, at, randomUUID())
const send = (c: Company, cmd: Command | WorkerCommand, now = at) => commit(c, c.id, cmd, now, randomUUID())

test('Only a runner can defer connected Codex models and snapshots reject ambiguous waits', () => {
  assert(!CommandSchema.safeParse(wait).success)
  const c = send(office(), { type: 'bind', model: model.replace('codex', 'claude'), enabled: true })
  assert.equal(validateSnapshot(c).planWaits, undefined)
  for (const models of [[], [model, model], [alias], [c.models[1]], [model, 'local']])
    assert.throws(() => send(c, { ...wait, models }), /Invalid Codex plan wait/)
  for (const value of [at, at - 1, NaN, undefined, 1.5 + until, Number.MAX_SAFE_INTEGER])
    assert.throws(() => send(c, { ...wait, until: value }))
  assert.throws(() => send(c, { ...wait, reason: 'restricted' }))
  const saved = send(c, wait)
  assert.throws(() => send(saved, wait), /Invalid Codex plan wait/)
  const entry = planWaitFor(saved, model)
  assert(entry)
  assert.throws(() => validateSnapshot({ ...saved, planWaits: [entry, entry] }))
  assert.throws(() => validateSnapshot({ ...saved, models: [] }))
  assert.throws(() => validateSnapshot({ ...saved, planWaits: [{ ...entry, reason: 'unknown' }] }))
})

test('All four queues respect a timed wait and clear it only when a fresh turn is reserved', () => {
  let c = send(office(), { type: 'management', enabled: true, manager: 'E-102', objective: 'Check delays.' })
  c = send(send(c, task), { type: 'claim', id: 'W-1', lease: 'first' })
  c = send(c, { type: 'finish', lease: 'first', inputTokens: 20, outputTokens: 10, output: 'No delays.' })
  c = send(send(c, task), ask)
  c = send(c, { type: 'meet', chair: task.owner, guests: ['E-102'], agenda: 'Delivery times' })
  const pending = send(c, wait)
  assert.equal(pending.events.at(-1)?.actor, 'runner')
  assert.deepEqual(pending.turns, c.turns)
  assert.deepEqual({ ...budgetState(pending, at), planWaits: undefined }, budgetState(c, at))
  assert.equal(ready(pending, at), undefined)
  assert.equal(nextQuestion(pending, at), undefined)
  assert.equal(nextDispatch(pending, at), undefined)
  assert.equal(nextMeeting(pending, at), undefined)
  const denied = admission(budgetState(pending, at), taskTokens, true, model)
  assert(!denied.ok)
  assert.match(denied.reason, /^Codex plan/)
  assert.equal(denied.eligibleAt, until)
  for (const command of [
    { type: 'claim', id: 'W-2', lease: 'task' },
    { type: 'answer', id: 'M-1', lease: 'reply' },
    { type: 'dispatch', id: 'D-1', lease: 'dispatch' },
    { type: 'speak', id: 'R-1', lease: 'meeting', index: 0 },
  ] as const) {
    assert.throws(() => send(pending, command, until - 1))
    const started = send(pending, command, until)
    assert.equal(started.planWaits, undefined)
    assert.equal(started.turns.at(-1)?.lease, command.lease)
    assert(started.turns.at(-1)?.hold)
  }
})

test('Waiting aliases leave unrelated work eligible and a fresh test clears only the exact binding', () => {
  const other = model.replace('a'.repeat(64), 'c'.repeat(64))
  let c = send(office(), { type: 'bind', model: alias, enabled: true })
  c = send(c, { type: 'bind', model: other, enabled: true })
  c = send(c, { type: 'hire', people: [{ ...analysts[1], name: 'Taylor', model: other }] })
  c = send(send(c, task), { ...task, owner: 'E-103' })
  c = send(send(c, ask), { ...ask, recipient: 'E-103' })
  const timed = send(c, { ...wait, models: [model, alias] })
  const admitted = send(timed, { type: 'claim', id: 'W-1', lease: 'after' }, until)
  assert.equal(planWaitFor(admitted, model), undefined)
  assert.deepEqual(planWaitFor(admitted, alias)?.models, [alias])
  c = send(c, { type: 'planWait', models: [model, alias], reason: 'quota' })
  assert.throws(() => send(c, wait), /Invalid Codex plan wait/)
  assert.equal(ready(c, at)?.id, 'W-2')
  assert.equal(nextQuestion(c, at)?.id, 'M-2')
  const result = admission(budgetState(c, until), taskTokens, false, alias)
  assert(!result.ok)
  assert.match(result.reason, /^Codex plan .*Test and reconnect in Server Rack/)
  assert.equal(result.eligibleAt, undefined)
  for (const enabled of [true, false]) {
    const changed = send(c, { type: 'bind', model, enabled })
    assert.equal(planWaitFor(changed, model), undefined)
    assert.deepEqual(planWaitFor(changed, alias)?.models, [alias])
  }
})

test('A reset or reconnect never overrides all-model limits, including across a restart', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ao-plan-wait-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const budget = { type: 'budget', daily: 100, burst: 100, reserve: 0, hours: 1 } as const
  for (const [expected, command] of [create, task, budget].entries())
    store.apply({ company, request: randomUUID(), expected, command }, at)
  store.step(company, { ...wait, reason: 'quota' }, at)
  store.close()
  store = new Store(root)
  const c = store.get(company)
  assert.equal(admission(budgetState(c, at), taskTokens, false, model).eligibleAt, until)
  assert.equal(ready(c, until), undefined)
  assert.equal(planWaitFor(c, model)?.until, until)
  const rebound = send(c, { type: 'bind', model, enabled: true })
  assert.equal(ready(rebound, at), undefined)
  assert.match(admission(budgetState(rebound, at), taskTokens, false, model).reason, /Cannot fit/)
  const stalled = store.step(company, { type: 'planWait', models: [model], reason: 'connection' }, until)
  assert.deepEqual(stalled.planWaits, [{ at: until, models: [model], reason: 'connection' }])
  for (const cmd of [
    { type: 'restore', snapshot: stalled },
    { type: 'importCompany', snapshot: stalled, files: {} },
  ] as const) {
    const copy = commit(undefined, randomUUID(), cmd, until, randomUUID())
    assert(copy.paused && !copy.models.length && !copy.planWaits)
  }
})
