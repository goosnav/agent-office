import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { sample } from '../src/core/inventory'
import { performanceReport, recordFollowUp } from '../src/core/performance'
import { analysts, offline } from '../src/core/team'
import { type Command, type Company, CompanySchema, type WorkerCommand } from '../src/core/types'
import { ready } from '../src/core/work'

const at = Date.UTC(2026, 11, 4, 9)
const age = 7 * 86_400_000 + 1
const model = 'local@fixture'
const owner = 'E-101',
  reviewer = 'E-102'
const duty = { type: 'assign', owner, reviewer, csv: sample, target: 12, title: 'Tape count' } as const
const brief = {
  type: 'write',
  owner,
  reviewer,
  title: 'Invitation',
  brief: 'Invite the team to join us in the library for tea.',
} as const
function send(c: Company | undefined, x: Command | WorkerCommand, time = at) {
  return commit(c, 'c', x, time, randomUUID())
}
function company() {
  let c = send(undefined, { type: 'create', name: 'John', positions: 16, owner: 'Lee', zone: 'UTC' })
  c = send(c, { type: 'bind', model, enabled: true })
  return send(c, { type: 'hire', people: analysts.map((a) => ({ ...a, model })) })
}
function deliver(c: Company, output: string, end: number) {
  const lease = randomUUID()
  const j = ready(c, end - 1)
  assert(j)
  return send(
    send(c, { type: 'claim', id: j.id, lease }, end - 1),
    { type: 'finish', lease, output, inputTokens: 100, outputTokens: 20 },
    end,
  )
}
const stock = (mood?: string) =>
  JSON.stringify({
    available: 8,
    incoming: 0,
    target: 12,
    shortfall: 4,
    note: 'I am furious, happy, stuck.',
    mood,
  })
const review = (decision: string, mood: string) =>
  JSON.stringify({ decision, mood, reason: 'Please check the library location.' })
const note = {
  type: 'followUp',
  employee: reviewer,
  work: 'W-1',
  observed: at + 4,
  source: 'reported',
  body: ' Discuss the location. ',
} as const

test('Explicit reports persist independently across tasks and age without analyzing the note', () => {
  let c = send(company(), duty)
  c = deliver(c, stock('frustrated'), at + 2)
  c = deliver(c, stock(), at + 4)
  c = send(c, { ...duty, title: 'Paper count' }, at + 5)
  c = deliver(c, stock('happy'), at + 7)
  c = deliver(c, stock('urgent'), at + 9)
  const before = structuredClone(c)
  const result = performanceReport(c, owner, at + 10)
  assert.equal(result.assignments, 2)
  assert.equal(result.completed, 2)
  assert.equal(result.open, 0)
  assert.deepEqual(
    result.signals.map((s) => [s.work, s.mood, s.reason]),
    [
      ['W-2', 'happy', 'Paper count · employee reported'],
      ['W-1', 'frustrated', 'Tape count · employee reported'],
    ],
  )
  assert(result.signals.every((s) => !s.reviewed && !s.historical))
  assert(performanceReport(c, owner, at + age + 10).signals.every((s) => s.historical))
  assert.deepEqual(performanceReport(c, reviewer, at + 10).signals, [])
  assert.deepEqual(performanceReport(c, 'E-01', at + 10).signals, [])
  assert.deepEqual(c, before)
})

test('Writing editor reports replace only the previous observation on the same job. Follow-ups pin that observation.', () => {
  let c = send(company(), brief)
  c = deliver(c, 'Join the team for tea. I feel stuck.', at + 2)
  c = deliver(c, review('revise', 'frustrated'), at + 4)
  assert.equal(performanceReport(c, reviewer, at + 4).signals[0].mood, 'frustrated')
  assert.throws(() => send(c, { ...note, employee: owner }, at + 5))
  assert.throws(() => send(c, { ...note, observed: at + 3 }, at + 5))
  assert.throws(() => send(c, { ...note, body: '  ' }, at + 5))
  c = send(c, note, at + 5)
  c = CompanySchema.parse(JSON.parse(JSON.stringify(c)))
  assert.equal(c.followUps?.[0].author, 'E-01')
  assert.equal(c.followUps?.[0].body, 'Discuss the location.')
  assert(performanceReport(c, reviewer, at + 5).signals[0].reviewed)
  assert.throws(() => send(c, note, at + 6))
  c = deliver(c, 'Join the team in the library for tea.', at + 7)
  c = deliver(c, review('accept', 'steady'), at + 9)
  const result = performanceReport(c, reviewer, at + 10)
  assert.equal(result.signals.length, 1)
  assert.equal(result.signals[0].mood, 'steady')
  assert(!result.signals[0].reviewed)
  assert.equal(result.completed, 1)
  assert.equal(result.assignments, 1)
  assert.equal(result.input, 200)
  assert.deepEqual(performanceReport(c, owner, at + 10).signals, [])
  assert.throws(() => send(c, note, at + 10))
  assert.throws(() => recordFollowUp({ ...c, reviewOnly: true }, { ...note, observed: at + 9 }, at + 10))
})

test('Blockers show the responsible reviewer and exact cause, distinct from an explicit mood', () => {
  let c = send(company(), brief)
  c = deliver(c, 'Visit the library for tea.', at + 2)
  c = deliver(c, review('block', 'stuck'), at + 4)
  const result = performanceReport(c, reviewer, at + 4 + age)
  assert.equal(result.open, 1)
  assert.equal(result.signals.length, 2)
  const blocker = result.signals.find((s) => s.source === 'blocked')
  assert(blocker && !blocker.historical)
  assert.equal(blocker.mood, 'unknown')
  assert.equal(blocker.reason, c.jobs[0].reason)
  assert.deepEqual(performanceReport(c, owner, at + 4 + age).signals, [])
  c = send(c, { ...note, source: 'blocked' }, at + 4 + age)
  for (const s of performanceReport(c, reviewer, at + 5 + age).signals)
    assert.equal(s.reviewed, s.source === 'blocked')
})

test('An infrastructure failure has no mood. Repair removes the blocker and late usage creates no active time.', () => {
  let c = send(company(), duty)
  c = send(c, { type: 'claim', lease: 'lost', id: 'W-1' }, at + 1)
  c = send(c, { type: 'interrupt', lease: 'lost', reason: 'Runner quit while waiting.' }, at + 12)
  const result = performanceReport(c, owner, at + 12)
  assert.equal(result.unknown, 1)
  assert.equal(result.signals[0].source, 'blocked')
  assert.equal(result.signals[0].mood, 'unknown')
  assert.equal(result.activeMs, 0)
  assert.deepEqual(performanceReport(c, reviewer, at + 12).signals, [])
  c = send(c, { type: 'repair', id: 'W-1', csv: sample }, at + 14)
  c = send(
    c,
    { type: 'finish', lease: 'lost', inputTokens: 5, outputTokens: 12, output: stock('stuck') },
    at + 16,
  )
  const next = performanceReport(c, owner, at + 16)
  assert.deepEqual(next.signals, [])
  assert.equal(next.activeMs, 0)
  assert.equal(next.unknown, 0)
  assert.equal(next.input, 5)
  assert.equal(next.output, 12)
  assert.throws(() => send(c, { ...note, employee: owner, source: 'blocked', observed: at + 12 }, at + 18))
})

test('T51 · union of confirmed intervals counts 27 active minutes and unique usage, including questions', () => {
  const c = send(send(company(), duty), duty)
  const minute = 60_000
  function turn(lease: string, work: string, start: number, end: number): Company['turns'][number] {
    return {
      lease,
      work,
      employee: owner,
      model,
      status: 'verified',
      input: 70,
      output: 15,
      started: at + start * minute,
      ended: at + end * minute,
    }
  }
  c.turns = [
    turn('a', 'W-1', 0, 10),
    turn('b', 'W-1', 30, 35),
    turn('b', 'W-1', 30, 35),
    turn('c', 'W-2', 12, 24),
    turn('d', 'M-1', 15, 18),
    { ...turn('e', 'W-2', 25, 29), model: offline },
    { ...turn('f', 'W-1', 22, 29), status: 'unknown', input: undefined, output: undefined },
    { ...turn('g', 'W-1', 35, 40), status: 'running', ended: undefined, input: undefined, output: undefined },
  ]
  const result = performanceReport(c, owner, at + 40 * minute)
  assert.equal(result.activeMs, 27 * minute)
  assert.equal(result.input, 4 * 70)
  assert.equal(result.output, 4 * 15)
  assert.equal(result.unknown, 1)
  assert.equal(result.open, 2)
  assert.equal(result.assignments, 2)
  assert.equal(performanceReport(c, reviewer, at + 40 * minute).activeMs, 0)
})
