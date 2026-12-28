import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { admission, budgetState, preflightFailure, stockTokens, writingTokens } from '../src/core/budget'
import { commit } from '../src/core/company'
import { sample } from '../src/core/inventory'
import { performanceReport } from '../src/core/performance'
import { budgetBrief, estimate, hireAllowance } from '../src/core/staffingBudget'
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

// Drive the production scheduler and SQLite transaction boundary without an
// installed provider. Every attempted network request goes to the fixture.
function runner(t: TestContext, respond: (path: string) => Response) {
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url).pathname
    paths.push(path)
    return respond(path)
  })
  const root = mkdtempSync(join(tmpdir(), 'office-preflight-'))
  const company = randomUUID()
  let store = new Store(root)
  let scheduler = new Scheduler(store)
  t.after(() => {
    scheduler.shutdown()
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const apply = (command: Command) =>
    store.apply({
      company,
      expected: command.type === 'create' ? 0 : current().revision,
      request: randomUUID(),
      command,
    })
  for (const cmd of [create, bind, hire, { type: 'background', value: true }] as const) apply(cmd)
  function reopen() {
    scheduler.shutdown()
    store.close()
    store = new Store(root)
    scheduler = new Scheduler(store)
    const snapshot = current()
    const copy = send(undefined, { type: 'restore', snapshot }, Date.now())
    assert(copy.reviewOnly)
    assert.deepEqual(copy.turns, snapshot.turns)
    return snapshot
  }
  return { apply, current, paths, tick: () => scheduler.tick(), fence: () => scheduler.fence(), reopen }
}
const installed = () => Response.json({ models: [{ name: 'model', digest: 'local', size: 11_000_000 }] })

test('A prompt failure settles its hold while a missing model leaves jobs, dispatches and replies queued', async (t) => {
  let available = true
  const r = runner(t, () => (available ? installed() : Response.json({ models: [] })))
  r.apply({ type: 'management', manager: task.owner, objective: 'Identify obstacles.', enabled: true })
  r.apply({
    type: 'write',
    owner: task.owner,
    reviewer: task.reviewer,
    title: 'Long brief',
    brief: '冊'.repeat(3000),
  })
  await r.tick()
  assert.deepEqual(r.paths, ['/api/tags'])
  assert.match(r.current().jobs[0].reason, /context limit/)
  assert.equal(r.current().dispatches?.[0].state, 'waiting')
  available = false
  r.apply(task)
  await r.tick()
  r.apply({ type: 'ask', recipient: task.owner, body: 'What happened?' })
  await r.tick()
  const c = r.reopen()
  await r.tick()
  assert.deepEqual(r.paths, ['/api/tags', '/api/tags'])
  assert.equal(r.current().revision, c.revision)
  assert.equal(c.planWaits?.[0].reason, 'missingModel')
  assert.equal(c.jobs[1].stage, 'prepare')
  assert.equal(c.jobs[1].lease, undefined)
  assert.equal(c.dispatches?.[0].state, 'waiting')
  assert.equal(c.memos[0].state, 'waiting')
  assert.equal(c.turns.length, 1)
  const [turn] = c.turns
  assert.equal(turn.work, 'W-1')
  assert.equal(turn.status, 'failed')
  assert.equal(turn.input, 0)
  assert.equal(turn.output, 0)
  assert.equal(turn.response, undefined)
  const state = budgetState(c, Date.now())
  assert.equal(state.spent, 0)
  assert.equal(state.pending, 0)
  assert.equal(state.burst, state.limits.burst)
  assert.equal(performanceReport(c, task.owner, Date.now()).activeMs, 0)
})

test('A pause during a model lookup leaves the original job queued without a lease or token hold', async (t) => {
  const r = runner(t, () => {
    r.apply({ type: 'pause', value: true })
    r.fence()
    return installed()
  })
  r.apply(task)
  await r.tick()
  assert.deepEqual(r.paths, ['/api/tags'])
  const c = r.reopen()
  assert(c.paused)
  assert.equal(c.jobs[0].stage, 'prepare')
  assert.equal(c.jobs[0].lease, undefined)
  assert.equal(c.turns.length, 0)
  assert.equal(c.planWaits, undefined)
  assert.equal(c.jobs[0].report, undefined)
  assert.equal(budgetState(c, Date.now()).pending, 0)
})

test('A late preflight receipt releases an interrupted claim without reopening paused work', () => {
  const claimed = send(send(team(), task), first)
  const paused = send(claimed, { type: 'pause', value: true })
  assert.equal(paused.jobs[0].stage, 'blocked')
  assert.equal(budgetState(paused, at).pending, stockTokens)
  const settled = send(paused, preflightFailure(first.lease, 'Stopped before generation.'))
  assert(settled.paused)
  assert.deepEqual(settled.jobs, paused.jobs)
  assert.equal(budgetState(settled, at).pending, 0)
  assert.equal(budgetState(settled, at).spent, 0)
})

test('A failed lookup before independent review preserves both the checked draft and the protected reserve', async (t) => {
  let unavailable = false
  const r = runner(t, (path) => {
    if (unavailable) throw Error('Local model registry unavailable.')
    if (path === '/api/tags') return installed()
    unavailable = true
    return Response.json({
      done: true,
      response: JSON.stringify({
        available: 8,
        incoming: 0,
        target: 12,
        shortfall: 4,
        note: 'Check cartons.',
      }),
      prompt_eval_count: 110,
      eval_count: 40,
    })
  })
  r.apply(rate) // Explicit all-model limits protect even local independent review.
  r.apply(task)
  await r.tick()
  const report = r.current().jobs[0].report
  assert(report)
  await r.tick()
  assert.deepEqual(r.paths, ['/api/tags', '/api/generate', '/api/tags'])
  const c = r.reopen()
  assert.equal(c.jobs[0].stage, 'review')
  assert.equal(c.jobs[0].report, report)
  assert.equal(c.jobs[0].lease, undefined)
  assert.equal(c.turns.length, 1)
  assert.equal(c.planWaits?.[0].reason, 'ollama')
  const state = budgetState(c, c.turns[0].started)
  assert.equal(state.pending, 0)
  assert.equal(state.reserve, state.limits.reserve)
  assert.equal(state.spent, 150)
  unavailable = false
  r.apply(bind)
  await r.tick()
  const done = r.current()
  assert.equal(done.planWaits, undefined)
  assert.equal(done.jobs[0].stage, 'complete')
  assert.equal(done.jobs[0].report, report)
  assert.equal(done.turns.length, 2)
  assert.equal(done.turns[1].hold?.protected, stockTokens)
  assert.equal(done.turns[1].employee, task.reviewer)
  assert.equal(budgetState(done, done.turns[1].started).reserve, state.limits.reserve - 150)
})

test('A generation transport error or empty provider receipt cannot claim the preflight exemption', async (t) => {
  let attempts = 0
  const r = runner(t, (path) => {
    if (path === '/api/tags') return installed()
    if (++attempts === 1) throw Error('No generation request sent.')
    return Response.json({
      done: true,
      response: 'No generation request sent.',
      prompt_eval_count: 0,
      eval_count: 0,
    })
  })
  for (let i = 0; i < 2; i++) {
    r.apply(task)
    await r.tick()
  }
  assert.deepEqual(r.paths, ['/api/tags', '/api/generate', '/api/tags', '/api/generate'])
  const c = r.reopen()
  assert(c.turns.every((t) => t.status === 'unknown' && t.input === undefined && t.output === undefined))
  assert.equal(budgetState(c, Date.now() + 86_400_000).pending, 2 * stockTokens)
})

test('User commands, serialized attestations and a different lease cannot release an unknown hold', () => {
  let c = send(send(team(), task), first)
  c = send(c, { type: 'interrupt', lease: 'a', reason: 'Lost connection.' })
  const serialized = JSON.parse(JSON.stringify(preflightFailure('a', 'Stopped')))
  assert(!CommandSchema.safeParse(serialized).success)
  assert.throws(() => send(c, serialized), /Unconfirmed zero usage/)
  assert.throws(
    () => send(c, { ...preflightFailure('other', 'Stopped'), lease: 'a' }),
    /Unconfirmed zero usage/,
  )
  assert.equal(budgetState(c, at).pending, stockTokens)
})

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

test('Budget facts use each admission rate, distinguish plans and uncovered API calls, and respect UTC and holds', () => {
  const api = `openai+env/test@${'b'.repeat(64)}`
  const plan = `codex+plan/example@${'a'.repeat(64)}`
  const c = team()
  const record = (model: string, employee = 'E-101') => {
    c.turns.push({
      work: 'M-1',
      lease: randomUUID(),
      started: at,
      status: 'failed',
      model,
      employee,
      input: 1000,
      output: 200,
    })
  }
  record(api)
  c.budget?.push({ ...rate, at, from: 1, apiRates: { input: 2, output: 5 } })
  record(api)
  record(plan)
  c.budget?.push({ ...rate, at, from: 3, apiRates: { input: 10, output: 20 } })
  record(api, 'E-102')
  record(bind.model)
  c.turns.push({ work: 'M-2', lease: 'late', started: at, status: 'unknown', model: api, employee: 'E-102' })
  const s = budgetState(c, at, 'E-101')
  assert.equal(s.usage.input, 5000)
  assert.equal(s.usage.output, 1000)
  assert.equal(s.usage.ownInput, 4000)
  assert.equal(s.usage.ownOutput, 800)
  assert.equal(s.usage.apiHeld, writingTokens)
  assert.equal(s.usage.plan, 1200)
  assert.equal(s.usage.unpriced, 1200)
  assert(Math.abs(s.usage.estimatedUSD - 0.017) < 1e-10)
  assert.match(estimate(s), /unknown .*0.0170 priced/)
  assert.match(budgetBrief(c, 'E-102', at), /you 1000\/200/)
  assert.equal(budgetState(c, at + 86400000).usage.estimatedUSD, 0)
  assert.equal(budgetState(c, at + 86400000).usage.apiHeld, writingTokens)
})

test('Manager hiring on a billed model requires pricing and the owner can remove it', () => {
  const api = `anthropic+session/example@${'a'.repeat(64)}`
  const settings = { ...rate, burst: 32768, managerHires: 3 }
  const old = send(team(), settings)
  assert.match(hireAllowance(old, at, api).reason, /planning rates/)
  const edited = send(old, { ...settings, apiRates: { input: 1, output: 2 } })
  assert.equal(hireAllowance(edited, at, api).capacity, 3)
  const cleared = send(edited, { ...settings, apiRates: null })
  assert.equal(hireAllowance(cleared, at, api).capacity, 0)
  assert.equal(hireAllowance(cleared, at, bind.model).capacity, 3)
  for (const managerHires of [64, -1, 0.5])
    assert(!CommandSchema.safeParse({ ...settings, managerHires }).success)
  for (const input of [-2, NaN, Infinity])
    assert(!CommandSchema.safeParse({ ...settings, apiRates: { input, output: 1 } }).success)
})

test('A full shift of metered plan and local tasks does not exhaust API capacity or block a manager hire', () => {
  const plan = `codex+plan/default@${'d'.repeat(64)}`
  const api = `openai+env/model@${'b'.repeat(64)}`
  const people = Array.from({ length: 24 }, (_, i) => ({
    ...analysts[0],
    name: `Analyst ${i}`,
    model: i % 2 ? plan : bind.model,
  }))
  let c = send(undefined, { ...create, positions: 64 })
  c = send(send(c, bind), { ...bind, model: plan })
  c = send(c, { type: 'hire', people })
  for (let i = 0; i < 120; i++) {
    const owner = c.employees[1 + (i % people.length)].id
    c = send(c, { type: 'task', owner, brief: `Compare vendor quotes for project ${i}.` })
    const job = ready(c, at)
    assert(job)
    const lease = randomUUID()
    c = send(c, { type: 'claim', id: job.id, lease })
    c = send(c, {
      type: 'finish',
      lease,
      inputTokens: 3500,
      outputTokens: 500,
      output: 'A comparison requires the missing quotes.',
    })
    assert.equal(c.jobs.at(-1)?.stage, 'complete')
  }
  const restored = CompanySchema.parse(JSON.parse(JSON.stringify(c)))
  const s = budgetState(restored, at)
  assert.equal(s.spent, 480_000)
  assert.equal(s.usage.plan, 240_000)
  assert.equal(s.available, s.limits.burst)
  assert.equal(s.remaining, s.limits.daily)
  assert.equal(s.pending, 0)
  assert.equal(hireAllowance(restored, at, plan).capacity, 1)
  assert.equal(hireAllowance(restored, at, api).capacity, 0)
  const capped = send(restored, rate)
  assert(!admission(budgetState(capped, at), stockTokens, false, plan).ok)
  const again = send(capped, { ...rate, apiOnly: true })
  assert(admission(budgetState(again, at), stockTokens, false, plan).ok)
  assert.equal(budgetState(again, at).spent, s.spent)
})

test('An unknown billed request across midnight does not stop a local queue or evaporate when scope changes', () => {
  const model = `openai+env/model@${'c'.repeat(64)}`
  const limits = { ...rate, daily: stockTokens, reserve: 0, burst: stockTokens, apiOnly: true }
  let c = send(send(team(), { ...bind, model }), {
    type: 'hire',
    people: [{ ...analysts[0], name: 'Jesse', model }],
  })
  c = send(c, limits)
  c = send(c, { ...task, owner: 'E-103' })
  c = send(c, first)
  c = send(c, { type: 'interrupt', lease: first.lease, reason: 'Lost transport.' })
  c = send(c, { ...task, owner: 'E-103' })
  c = send(c, task)
  const tomorrow = at + 86_400_000
  const report = budgetState(c, tomorrow)
  assert.equal(report.held, stockTokens)
  assert.equal(report.unresolved[0].limited, true)
  const quote = admission(report, stockTokens, false, model)
  assert(!quote.ok && quote.eligibleAt === undefined)
  assert.match(quote.reason, /Pending receipts/)
  assert.equal(ready(c, tomorrow)?.id, 'W-3')
  c = send(c, { ...limits, apiOnly: false }, tomorrow)
  assert(!ready(c, tomorrow))
  c = send(c, limits, tomorrow)
  assert.equal(ready(c, tomorrow)?.id, 'W-3')
  assert.equal(budgetState(c, tomorrow).usage.apiHeld, stockTokens)
  c = send(
    c,
    { type: 'finish', lease: first.lease, inputTokens: 100, outputTokens: 60, output: 'Late' },
    tomorrow,
  )
  assert.equal(ready(c, tomorrow)?.id, 'W-2')
  assert.equal(budgetState(c, tomorrow).pending, 0)
})

test('A held review reserve plus a small burst cannot promise an impossible refill', () => {
  const c = send(team(), { ...rate, daily: 20000, burst: 2300, reserve: 10000 })
  for (let i = 0; i < 2; i++)
    c.turns.push({
      employee: 'E-102',
      work: `W-${i + 1}`,
      model: bind.model,
      started: at,
      ended: at,
      lease: randomUUID(),
      status: 'unknown',
      interrupted: true,
      hold: { at, tokens: stockTokens, protected: stockTokens },
    })
  const quote = admission(budgetState(c, at), writingTokens, true, bind.model)
  assert.equal(quote.ok, false)
  assert.match(quote.reason, /Pending receipts/)
  assert.equal(quote.eligibleAt, undefined)
  assert(admission(budgetState(c, at), stockTokens, true, bind.model).ok)
})
