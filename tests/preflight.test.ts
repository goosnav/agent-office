import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState, preflightFailure } from '../src/core/budget'
import { sample } from '../src/core/inventory'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { confirmedPreflight } from '../src/core/usage'
import { stockAttempts } from '../src/core/work'
import { hasWritingTurns } from '../src/core/writing'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const model = `fixture:1b@${'c'.repeat(64)}`
const pair = { owner: 'E-101', reviewer: 'E-102' }
const write = {
  type: 'write',
  ...pair,
  title: 'Coffee',
  brief: 'Invite everyone to coffee. Ask them to bring a mug.',
} as const
const stock = { type: 'assign', ...pair, title: 'Stock', target: 12, csv: sample } as const
const retry = { type: 'retryWriting', id: 'W-1' } as const
const repair = { type: 'repair', id: 'W-1', csv: sample } as const
const draft = 'Please join us for coffee.'
const revise = JSON.stringify({ decision: 'revise', reason: 'Please add a reminder to bring a mug.' })
const accept = JSON.stringify({ decision: 'accept', reason: 'The invitation includes the mug reminder.' })

function office(t: TestContext, first: typeof write | typeof stock) {
  const root = mkdtempSync(join(tmpdir(), 'ao-retry-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const send = (command: Command) =>
    store.apply({
      company,
      request: randomUUID(),
      expected: command.type === 'create' ? 0 : current().revision,
      command,
    }).snapshot
  send({
    type: 'create',
    owner: 'John',
    name: 'Studio',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((p) => ({ ...p, model })),
  })
  send({ type: 'background', value: true })
  send(first)
  function claim() {
    const lease = randomUUID()
    store.step(company, { type: 'claim', id: 'W-1', lease })
    return lease
  }
  return {
    current,
    send,
    claim,
    turn(output: string) {
      return store.step(company, {
        type: 'finish',
        lease: claim(),
        output,
        inputTokens: 120,
        outputTokens: 24,
      })
    },
    lost(lease = claim()) {
      return store.step(company, { type: 'finish', lease, error: 'No generation request sent.' })
    },
    unsent(lease = claim()) {
      return store.step(company, preflightFailure(lease, 'Check local connection.'))
    },
    poll: () => new Scheduler(store).tick(),
    reopen() {
      store.close()
      store = new Store(root)
      const snapshot = current()
      const copy = store.apply({
        company: randomUUID(),
        request: randomUUID(),
        expected: 0,
        command: { type: 'restore', snapshot },
      }).snapshot
      assert(copy.reviewOnly)
      assert.deepEqual(copy.turns, snapshot.turns)
      return snapshot
    },
  }
}

test('A disconnected writer and editor can reconnect and use all four real turns on the same brief', async (t) => {
  const outputs = [draft, revise, `${draft} Bring a mug.`, accept]
  const installed = { name: 'fixture:1b', digest: 'c'.repeat(64), size: 15_000_000 }
  let available = false
  let checks = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/tags')) {
      checks++
      return Response.json({ models: available ? [installed] : [] })
    }
    assert(url.endsWith('/generate') && available)
    return Response.json({ done: true, response: outputs.shift(), prompt_eval_count: 120, eval_count: 24 })
  })
  const f = office(t, write)
  for (const stage of ['prepare', 'review']) {
    const before = f.current()
    available = false
    await f.poll()
    assert.deepEqual(f.current().jobs, before.jobs)
    assert.deepEqual(f.current().turns, before.turns)
    const waiting = f.reopen()
    assert.equal(waiting.planWaits?.[0].reason, 'missingModel')
    assert.equal(waiting.jobs[0].stage, stage)
    assert.equal(waiting.jobs[0].lease, undefined)
    assert(hasWritingTurns(waiting, waiting.jobs[0]))
    assert.equal(budgetState(waiting, Date.now()).pending, 0)
    // Restoring the tag alone cannot start work held for an explicit reconnect.
    available = true
    await f.poll()
    assert.equal(f.current().revision, waiting.revision)
    f.send({ type: 'bind', model, enabled: true })
    await f.poll()
    assert.equal(f.current().planWaits, undefined)
    assert.equal(f.current().turns.length, before.turns.length + 1)
  }
  await f.poll()
  await f.poll()
  const c = f.reopen()
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(c.turns.length, 4)
  assert(c.turns.every((turn) => turn.status === 'verified'))
  assert.equal(checks, 6)
  assert.deepEqual(outputs, [])
})

test('Historical post-claim preflight receipts preserve the writing allowance across retry and restore', (t) => {
  const f = office(t, write)
  for (const stage of ['prepare', 'review']) {
    for (let i = 0; i < 3; i++) {
      const c = f.unsent()
      assert.equal(c.jobs[0].stage, 'blocked')
      const last = c.turns.at(-1)
      assert(last && confirmedPreflight(last))
      assert(hasWritingTurns(c, c.jobs[0]))
      if (i === 2) f.reopen()
      assert.equal(f.send(retry).jobs[0].stage, stage)
    }
    f.turn(stage === 'prepare' ? draft : revise)
  }
  assert.equal(f.current().jobs[0].stage, 'prepare')
  f.turn(`${draft} Bring a mug.`)
  f.turn(accept)
  const c = f.reopen()
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(c.turns.length, 10)
  assert.equal(c.turns.filter(confirmedPreflight).length, 6)
  assert.equal(c.turns.filter((t) => t.status === 'verified').length, 4)
  assert.equal(budgetState(c, Date.now()).pending, 0)
  for (const change of [
    { interrupted: undefined },
    { hold: undefined },
    { input: 1 },
    { response: 'Not a preflight.' },
  ]) {
    const copy = structuredClone(c)
    Object.assign(copy.turns[0], change)
    assert.throws(() => validateSnapshot(copy))
  }
})

test('A transport error remains a writing attempt even when its text matches a trusted preflight', (t) => {
  const f = office(t, write)
  f.unsent()
  f.send(retry)
  f.lost()
  f.send(retry)
  f.turn('done')
  f.send(retry)
  f.turn('done')
  const c = f.reopen()
  assert.equal(c.turns[1].status, 'unknown')
  assert(budgetState(c, Date.now()).pending > 0)
  assert(!hasWritingTurns(c, c.jobs[0]))
  assert.throws(() => f.send(retry), /turn limit/)
})

test('A historical final review that exhausted its old four-claim allowance remains final on restore', (t) => {
  const f = office(t, write)
  f.turn('done')
  f.send(retry)
  f.turn(draft)
  const legacy = structuredClone(f.turn(revise))
  const first = legacy.turns[0]
  Object.assign(first, { input: 0, output: 0, interrupted: true })
  delete first.response
  assert(confirmedPreflight(first))
  assert(legacy.jobs[0].result)
  const copy = validateSnapshot(legacy)
  assert.equal(copy.jobs[0].stage, 'blocked')
  assert(!hasWritingTurns(copy, copy.jobs[0]))
})

test('Inventory discounts unsent checks only in the current stage and source, across late receipts and restart', (t) => {
  const f = office(t, stock)
  const attempts = (c: Company) => stockAttempts(c, c.jobs[0])
  for (let i = 0; i < 4; i++) {
    assert.equal(attempts(f.unsent()), 0)
    f.send(repair)
  }
  const old = f.claim()
  f.lost(old)
  const corrected = { ...repair, csv: sample.replace('West,8', 'West,9') }
  assert.notEqual(corrected.csv, sample)
  f.send(corrected)
  const active = f.claim()
  assert.equal(attempts(f.unsent(old)), 1)
  assert.equal(f.current().jobs[0].lease, active)
  f.lost(active)
  f.send(corrected)
  f.unsent()
  f.send(corrected)
  f.turn('Incorrect count')
  f.send(corrected)
  f.turn('Incorrect count')
  const c = f.reopen()
  assert.equal(attempts(c), 3)
  assert.throws(() => f.send(corrected), /Retry limit/)
})

test('A disconnected stock reviewer can retry the original verified report without resetting paid attempts', (t) => {
  const f = office(t, stock)
  const result = JSON.stringify({
    available: 8,
    incoming: 0,
    target: 12,
    shortfall: 4,
    note: 'Review supply.',
  })
  const report = f.turn(result).jobs[0].report
  assert(report)
  f.turn('Invalid review')
  f.send(repair)
  for (let i = 0; i < 3; i++) {
    const c = f.unsent()
    assert.equal(stockAttempts(c, c.jobs[0]), 1)
    if (i === 2) f.reopen()
    assert.equal(f.send(repair).jobs[0].stage, 'review')
  }
  f.turn(result)
  const c = f.reopen()
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(c.jobs[0].report, report)
  assert.equal(stockAttempts(c, c.jobs[0]), 2)
})
