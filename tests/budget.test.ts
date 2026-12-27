import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { admission, budgetState, stockTokens, writingTokens } from '../src/core/budget'
import { commit } from '../src/core/company'
import { sample } from '../src/core/inventory'
import { analysts, offline } from '../src/core/team'
import {
  type Command,
  CommandSchema,
  type Company,
  CompanySchema,
  type WorkerCommand,
} from '../src/core/types'
import { ready } from '../src/core/work'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const at = Date.UTC(2026, 11, 15, 9)
const create = { type: 'create', name: 'Workshop', positions: 16, owner: 'Sasha', zone: 'UTC' } as const
const bind = { type: 'bind', model: 'model@local', enabled: true } as const
const hire = { type: 'hire', people: analysts.map((p) => ({ ...p, model: bind.model })) } as const
const task = {
  type: 'assign',
  title: 'Tape',
  owner: 'E-101',
  reviewer: 'E-102',
  target: 12,
  csv: sample,
} as const
const first = { type: 'claim', id: 'W-1', lease: 'a' } as const
const rate = {
  type: 'budget',
  daily: 60 * stockTokens,
  reserve: 10 * stockTokens,
  burst: 2.5 * stockTokens,
  hours: 8,
} as const
function send(c: Company | undefined, x: Command | WorkerCommand, now = at) {
  return commit(c, 'c', x, now, randomUUID())
}
function team() {
  return send(send(send(send(undefined, create), bind), hire), rate)
}

test('T43 · ten simultaneous ordinary reservations, exact 288-second refill and no reset by settings or move', () => {
  // Scale the published 40 / 100 / 2,000 / 2,400 example to whole stock turns.
  let c = team()
  for (let i = 0; i < 10; i++) c = send(c, task)
  for (let i = 0; i < 10; i++) {
    const j = ready(c, at)
    if (j) c = send(c, { type: 'claim', id: j.id, lease: randomUUID() })
  }
  assert.equal(c.turns.length, 2)
  const quote = admission(budgetState(c, at), stockTokens)
  assert.equal(quote.eligibleAt, at + 288_000)
  assert.equal(budgetState(c, at).reserve, rate.reserve)
  assert.throws(() => send(c, { type: 'claim', id: 'W-3', lease: 'too-soon' }))
  c = CompanySchema.parse(JSON.parse(JSON.stringify(c)))
  c.zone = 'Pacific/Auckland'
  c = send(c, { ...rate, hours: 8 }, at + 100_000)
  assert.equal(ready(c, at + 287_999), undefined)
  assert.equal(ready(c, at + 288_000)?.id, 'W-3')
  c = send(c, { type: 'claim', id: 'W-3', lease: 'ok' }, at + 288_000)
  assert.equal(budgetState(c, at).burst, 0)
  assert.equal(budgetState(c, at).pending, 3 * stockTokens)
})

test('Independent review can draw protected tokens without giving them to ordinary work', () => {
  let c = send(team(), { ...rate, burst: stockTokens, daily: stockTokens * 2, reserve: stockTokens })
  c = send(send(c, task), task)
  c = send(c, first)
  c = send(c, {
    type: 'finish',
    lease: 'a',
    inputTokens: 2048,
    outputTokens: 200,
    output: JSON.stringify({ available: 8, incoming: 0, target: 12, shortfall: 4, note: 'Restock.' }),
  })
  assert.equal(c.jobs[0].stage, 'review')
  assert.equal(budgetState(c, at).available, 0)
  assert.equal(ready(c, at)?.id, 'W-1')
  c = send(c, { type: 'claim', id: 'W-1', lease: 'review' })
  assert.equal(c.turns[1].hold?.protected, stockTokens)
  assert.equal(budgetState(c, at).remaining, 0)
  assert.equal(ready(c, at), undefined)
  c = send(c, {
    type: 'finish',
    lease: 'review',
    inputTokens: 80,
    outputTokens: 30,
    error: 'Invalid format.',
  })
  assert.equal(budgetState(c, at).reserve, stockTokens - 110)
  assert.equal(ready(c, at), undefined)
  assert.equal(ready(c, at + 86_400_000)?.id, 'W-2')
})

test('T60 · unknown usage remains held across midnight, a late receipt settles only its own lease', () => {
  let c = send(send(team(), task), first)
  c = send(c, { type: 'interrupt', lease: 'a', reason: 'Unable to read usage.' })
  c = send(c, { type: 'repair', id: 'W-1', csv: sample })
  c = send(c, { ...first, lease: 'retry' })
  const tomorrow = at + 86_400_000
  assert.equal(budgetState(c, tomorrow).pending, 2 * stockTokens)
  const late = { type: 'finish', lease: 'a', inputTokens: 150, outputTokens: 30, output: 'stale' } as const
  const updated = send(c, late, tomorrow)
  assert.equal(updated.jobs[0].lease, 'retry')
  assert.equal(updated.jobs[0].report, undefined)
  assert.equal(budgetState(updated, tomorrow).pending, stockTokens)
  assert.equal(budgetState(updated, tomorrow).spent, 0)
  assert.equal(budgetState(updated, tomorrow).burst, rate.burst)
  assert.throws(() => send(updated, late, tomorrow))
  const sameDay = send(c, late)
  assert.equal(budgetState(sameDay, at).spent, 180)
  assert.equal(budgetState(sameDay, at).burst, rate.burst - stockTokens - 180)
})

test('T61 · impossible prompts get no refill timer, legacy turns and approvals fail closed', () => {
  let c = send(team(), { ...rate, burst: stockTokens })
  c = send(c, { type: 'ask', recipient: 'E-101', body: 'How many cartons?' })
  const blocked = admission(budgetState(c, at), writingTokens)
  assert.match(blocked.reason, /Cannot fit/)
  assert.equal(blocked.eligibleAt, undefined)
  assert.throws(() => send(c, { type: 'answer', lease: 'ask', id: 'M-1' }), /Cannot fit/)
  assert.equal(c.memos[0].state, 'waiting')
  assert.equal(c.turns.length, 0)
  assert.throws(() => send(c, { ...rate, reserve: rate.daily + 1 }))
  assert(!CommandSchema.safeParse({ ...rate, hours: 0 }).success)
  c = send(send(c, task), first)
  delete c.turns[0].hold
  delete c.budget
  assert.equal(budgetState(CompanySchema.parse(c), at).pending, stockTokens)
})

test('SQLite restart keeps unknown holds. A waiting inference cannot block independent local rules.', async () => {
  const root = mkdtempSync(join(tmpdir(), 'office-tokens-'))
  let store = new Store(root)
  const company = randomUUID()
  function apply(command: Command) {
    store.apply(
      {
        company,
        expected: store.list().length ? store.get(company).revision : 0,
        request: randomUUID(),
        command,
      },
      at,
    )
  }
  try {
    apply(create)
    apply(bind)
    apply({ ...hire, people: [...hire.people, { ...analysts[0], name: 'Sam', model: offline }] })
    apply({ ...rate, daily: stockTokens, reserve: 0, burst: stockTokens })
    apply(task)
    apply(task)
    apply({ ...task, owner: 'E-103' })
    store.step(company, first, at)
    store.close()
    store = new Store(root)
    assert.equal(store.get(company).turns[0].status, 'unknown')
    assert.equal(budgetState(store.get(company), at).pending, stockTokens)
    const scheduler = new Scheduler(store)
    scheduler.visit(company)
    await scheduler.tick(at)
    const c = store.get(company)
    assert.equal(c.jobs[1].stage, 'prepare')
    assert.equal(c.jobs[2].stage, 'review')
    assert.equal(c.turns[1].model, offline)
    assert.equal(c.turns[1].hold, undefined)
    assert.equal(c.turns[1].status, 'verified')
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
})
