import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { dispatchDigest, nextDispatch } from '../src/core/management'
import { validateSnapshot } from '../src/core/restore'
import { inspectionDigest } from '../src/core/reviewEvidence'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

const model = `fixture@${'a'.repeat(64)}`
const policy = {
  type: 'management',
  manager: 'E-102',
  objective: 'Check the loading log.',
  enabled: true,
} as const
const inspect = JSON.stringify({ action: 'inspect', recipient: 'F-3', body: 'last', observation: '' })
const delegate = JSON.stringify({ action: 'delegate', recipient: 'E-101', body: 'Which gate?' })
const hold = JSON.stringify({ action: 'hold', recipient: '', body: 'Gate confirmed.' })
const lookup = '@tools/evidence F-3 last'
const retry = { type: 'retryDispatch', id: 'D-1' } as const

function office(step = 1) {
  let c: Company
  let at = Date.UTC(2026, 11, 20)
  function send(x: Command | WorkerCommand) {
    at += step
    c = validateSnapshot(commit(c, 'office', x, at, randomUUID()))
    return c
  }
  function run(id: string, output: string) {
    const lease = randomUUID()
    send({ type: id.startsWith('W-') ? 'claim' : 'dispatch', id, lease })
    return send({ type: 'finish', lease, inputTokens: 100, outputTokens: 20, output })
  }
  send({
    type: 'create',
    name: 'Warehouse',
    owner: 'Lee',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((p) => ({ ...p, model })),
  })
  send(policy)
  send({ type: 'task', owner: 'E-101', brief: 'Record the loading gate.' })
  // The superseded revision has the same bytes, but is outside the review.
  run('W-1', '@tools/save gates.txt\nWest gate')
  run('W-1', '@tools/save gates.txt\nWest gate')
  run('W-1', 'The log is ready.')
  return { run, send }
}

function reject(snapshot: Company, ...changes: Array<(c: Company) => void>) {
  for (const change of changes) {
    const copy = structuredClone(snapshot)
    change(copy)
    assert.throws(() => validateSnapshot(copy), change.toString())
  }
}

// Even a freshly recomputed event digest must not legitimize an invalid read.
function record(c: Company) {
  const t = c.turns.at(-1)
  const e = c.events.at(-1)
  assert(t && e)
  e.inspection = { lease: t.lease, digest: inspectionDigest(t) }
}

test('Restoring a review preserves reads and fences both waiting and in-flight continuations', () => {
  const { run, send } = office()
  const waiting = run('D-1', inspect)
  const active = send({ type: 'dispatch', id: 'D-1', lease: 'replacement' })
  for (const snapshot of [waiting, active]) {
    const at = Date.UTC(2026, 11, 21)
    const copy = commit(undefined, 'copy', { type: 'restore', snapshot }, at, randomUUID())
    validateSnapshot(copy)
    assert.equal(copy.dispatches?.[0].state, 'canceled')
    assert.equal(copy.dispatches?.[0].action, undefined)
    assert.deepEqual(copy.turns[3], waiting.turns[3])
    assert.equal(nextDispatch(copy, at), undefined)
    if (snapshot === active) {
      assert.equal(copy.turns[4].status, 'unknown')
      assert.deepEqual(copy.turns[4].hold, active.turns[4].hold)
    }
  }
  send({ type: 'finish', lease: 'replacement', inputTokens: 110, outputTokens: 22, output: delegate })
  run('D-2', lookup)
  run('D-2', 'West gate.')
  run('D-3', inspect)
  run('D-3', hold)
  send({ ...policy, enabled: false })
  const historical = send({ type: 'bind', model, enabled: false })
  assert.deepEqual(
    historical.dispatches?.map((d) => d.body),
    ['Which gate?', 'West gate.', 'Gate confirmed.'],
  )
  assert.equal(historical.events.filter((e) => e.inspection).length, 3)
})

test('A verified read requires a unique event, matching usage, original order and exact delivered bytes', () => {
  const { run } = office()
  const c = run('D-1', inspect)
  assert.match(c.turns[3].observation ?? '', /West gate/)
  reject(
    c,
    (b) => b.turns.pop(),
    (b) => (b.turns[3].input = 101),
    (b) => (b.turns[3].lease = 'other'),
    (b) => delete b.turns[3].observation,
    (b) => delete b.events[b.events.length - 1].inspection,
    (b) => (b.events[0].inspection = b.events.at(-1)?.inspection),
    (b) => (b.events[b.events.length - 1].actor = 'E-01'),
    (b) => b.events[b.events.length - 1].at++,
    (b) => {
      b.turns[3].observation = b.turns[3].observation?.replace('West', 'East')
      record(b)
    },
    (b) => {
      b.turns[3].response = inspect.replace('F-3', 'F-2')
      b.turns[3].observation = b.turns[3].observation?.replace('F-3', 'F-2')
      record(b)
    },
    (b) => {
      b.turns[3].output = 513
      record(b)
    },
    (b) => {
      delete b.turns[3].hold
      record(b)
    },
    (b) => {
      b.turns[3].started = b.jobs[0].updated - 1
      record(b)
    },
  )
  const done = run('D-1', hold)
  reject(
    done,
    (b) => b.jobs[0].updated++,
    (b) => (b.employees[2].model = 'other'),
    (b) => (b.jobs[0].reason = 'Different outcome'),
    (b) => (b.turns[4].started = b.turns[3].started),
    (b) => (b.turns[4].observation = b.turns[3].observation),
  )
})

test('Reads sharing a timestamp still follow the completed task and the recorded event order', () => {
  const { run } = office(0)
  run('D-1', inspect)
  const c = run('D-1', inspect)
  reject(
    c,
    (b) => b.turns.splice(2, 0, ...b.turns.splice(3, 1)),
    (b) => {
      const [first, second] = b.events.filter((e) => e.inspection)
      const original = first.inspection
      first.inspection = second.inspection
      second.inspection = original
    },
  )
})

test('An analyst read cannot become a delivered answer or an interview receipt', () => {
  const { run } = office()
  run('D-1', delegate)
  const waiting = run('D-2', lookup)
  reject(
    waiting,
    (b) => {
      assert(b.dispatches)
      delete b.turns[4].observation
      delete b.events[b.events.length - 1].inspection
      Object.assign(b.dispatches[1], { state: 'complete', body: lookup })
    },
    (b) => {
      assert(b.dispatches)
      const [parent, child] = b.dispatches
      parent.action = 'interview'
      b.turns[3].response = delegate.replace('delegate', 'interview')
      child.kind = 'interview'
      child.participants = ['E-101', 'E-01']
      child.digest = dispatchDigest(b, child)
    },
  )
})

test('Replay counts verified reads separately from failed and interrupted attempts', () => {
  const { run, send } = office()
  run('D-1', inspect)
  send({ type: 'dispatch', id: 'D-1', lease: 'old' })
  send({ type: 'interrupt', lease: 'old', reason: 'Stopped' })
  send(retry)
  run('D-1', inspect)
  send({ type: 'finish', lease: 'old', inputTokens: 80, outputTokens: 7, output: hold })
  run('D-1', 'invalid')
  send(retry)
  const full = run('D-1', inspect)
  assert.equal(full.dispatches?.[0].state, 'waiting')
  const failed = run('D-1', inspect)
  assert.equal(failed.dispatches?.[0].state, 'failed')
  reject(
    failed,
    (b) => {
      assert(b.dispatches)
      Object.assign(b.dispatches[0], { state: 'waiting', failure: undefined })
    },
    (b) => {
      assert(b.dispatches)
      Object.assign(b.dispatches[0], { state: 'waiting', failure: undefined })
      Object.assign(b.turns[8], {
        status: 'verified',
        response: inspect,
        observation: b.turns[3].observation,
      })
      record(b)
    },
  )
})
