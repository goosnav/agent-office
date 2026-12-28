import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { budgetState } from '../src/core/budget'
import { planWaitFor } from '../src/core/planWait'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, WorkerCommand } from '../src/core/types'
import { type CodexCheck, CodexFailure } from '../src/runner/plan'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const plan = `codex+plan/default@${'a'.repeat(64)}`
const alias = `codex+plan/other@${'b'.repeat(64)}`
const separate = `codex+plan/other@${'c'.repeat(64)}`
const task = { type: 'task', owner: 'E-101', brief: 'Name the best next step.' } as const

function office(
  t: TestContext,
  inspect: (name: string, model: string, signal: AbortSignal) => Promise<CodexCheck>,
) {
  const home = mkdtempSync(join(tmpdir(), 'office-allowance-'))
  let store = new Store(home)
  let scheduler = new Scheduler(store, inspect)
  const close = () => {
    scheduler.shutdown()
    store.close()
  }
  t.after(() => {
    close()
    rmSync(home, { recursive: true, force: true })
  })
  const apply = (company: string, command: Command) =>
    store.apply({
      company,
      command,
      request: randomUUID(),
      expected: store.list().find((v) => v.id === company)?.revision ?? 0,
    }).snapshot
  function create(model: string, other = model) {
    const id = randomUUID()
    apply(id, {
      type: 'create',
      name: 'Research',
      owner: 'Owner',
      zone: 'UTC',
      positions: 16,
      model,
      people: analysts.map((e) => ({ ...e, model })),
    })
    if (other !== model) {
      apply(id, { type: 'bind', model: other, enabled: true })
      const emp = store.get(id).employees.find((e) => e.id === 'E-102')
      assert(emp)
      apply(id, {
        type: 'edit',
        id: emp.id,
        name: emp.name,
        model: other,
        roles: emp.roles,
        personality: emp.personality,
        color: emp.color,
        charter: emp.charter,
      })
    }
    apply(id, { type: 'play' })
    apply(id, task)
    return id
  }
  return {
    apply,
    create,
    read: (id: string) => store.get(id),
    finish: (id: string, x: Extract<WorkerCommand, { type: 'finish' }>) => store.step(id, x),
    tick: (at?: number) => scheduler.tick(at),
    stop: () => scheduler.stopAll(),
    restart() {
      close()
      store = new Store(home)
      scheduler = new Scheduler(store, inspect)
    },
  }
}

function available(run: () => void): CodexCheck {
  return {
    ready: true,
    async infer(_prompt, _signal, start) {
      start()
      run()
      return { inputTokens: 82, outputTokens: 4, output: 'Review the source.' }
    },
  }
}

test('one confirmed quota check covers two companies and aliases, releases unrelated work and rechecks before sending', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const reset = Date.now() + 100_000
  const probes: string[] = [],
    calls: string[] = []
  let full = true
  const h = office(t, async (_, model) => {
    probes.push(model)
    if (full && model !== separate)
      return { ready: false, reason: 'quota', until: reset, matches: (id) => id === plan || id === alias }
    return available(() => calls.push(model))
  })
  const a = h.create(plan, separate),
    b = h.create(alias)
  h.apply(a, { ...task, owner: 'E-102' })
  await h.tick()
  assert.equal(probes.length, 1)
  for (const id of [a, b]) {
    const c = h.read(id)
    assert.equal(c.turns.length, 0)
    assert.equal(c.planWaits?.[0].until, reset)
    assert.equal(budgetState(c, Date.now()).held, 0)
    assert.equal(c.jobs[0].stage, 'prepare')
  }
  await h.tick()
  assert.deepEqual(calls, [separate])
  h.restart()
  const revisions = [h.read(a).revision, h.read(b).revision]
  for (let i = 0; i < 5; i++) await h.tick(reset - 1000)
  assert.deepEqual([h.read(a).revision, h.read(b).revision], revisions)
  assert.equal(probes.length, 2)
  t.mock.timers.setTime(reset)
  full = false
  await h.tick(reset)
  await h.tick(reset)
  await h.tick(reset + 1000)
  assert.deepEqual(calls.sort(), [separate, plan, alias].sort())
  for (const id of [a, b]) {
    const c = h.read(id)
    assert(!c.planWaits)
    assert(c.jobs.every((j) => j.stage === 'complete'))
    validateSnapshot(c)
  }
})

test('shared allowance changes leave stopped companies untouched until they activate', async (t) => {
  const h = office(t, async () => ({
    ready: false,
    reason: 'quota',
    matches: (id) => id === plan,
  }))
  const active = h.create(plan)
  const stopped = h.create(plan)
  const before = h.apply(stopped, { type: 'pause', value: true })
  await h.tick()
  assert.equal(planWaitFor(h.read(active), plan)?.reason, 'quota')
  assert.deepEqual(h.read(stopped), before)
  h.apply(stopped, { type: 'play' })
  await h.tick()
  assert.equal(planWaitFor(h.read(stopped), plan)?.reason, 'quota')
  assert.equal(h.read(stopped).turns.length, 0)
})

test('a second metadata timeout after restart requires reconnect and never creates an attempt', async (t) => {
  let probes = 0
  const h = office(t, async () => {
    probes++
    return { ready: false, reason: 'timeout', matches: (m) => m === plan }
  })
  const id = h.create(plan)
  await h.tick()
  const until = planWaitFor(h.read(id), plan)?.until
  assert(until)
  h.restart()
  await h.tick(until - 1)
  assert.equal(probes, 1)
  await h.tick(until)
  await h.tick(until + 86400000)
  assert.equal(probes, 2)
  assert.equal(planWaitFor(h.read(id), plan)?.reason, 'connection')
  assert.equal(h.read(id).turns.length, 0)
})

test('Stop while the CLI reads metadata fences a late successful probe without holding tokens', async (t) => {
  const gate = Promise.withResolvers<CodexCheck>()
  let signal: AbortSignal | undefined,
    probes = 0,
    sends = 0
  const h = office(t, async (_name, _model, s) => {
    probes++
    signal = s
    return gate.promise
  })
  const id = h.create(plan)
  const pending = h.tick()
  await h.tick()
  assert.equal(probes, 1)
  h.stop()
  assert(signal?.aborted)
  gate.resolve(available(() => sends++))
  await pending
  assert.equal(sends, 0)
  assert.equal(h.read(id).turns.length, 0)
  assert(h.read(id).paused)
})

function refused(failure: CodexFailure, sent: (request: string) => void): CodexCheck {
  return {
    ready: true,
    async infer(request, _signal, begin) {
      begin()
      sent(request)
      throw failure
    },
  }
}

test('T39 · a mid-task limit stops shared aliases, preserves the checkpoint and charges late usage once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const reset = Date.now() + 80_000
  const probes: string[] = []
  const sent: string[] = []
  const h = office(t, async (_, model) => {
    probes.push(model)
    if (model === separate || Date.now() >= reset)
      return {
        ready: true,
        async infer(prompt, _signal, begin) {
          begin()
          sent.push(prompt)
          return { inputTokens: 84, outputTokens: 6, output: 'Proof checked.' }
        },
      }
    if (probes.length === 1)
      return {
        ready: true,
        async infer(prompt, _signal, begin) {
          begin()
          sent.push(prompt)
          return { inputTokens: 82, outputTokens: 12, output: '@tools/save proof.md\nFerry to Cobalt.' }
        },
      }
    if (probes.length === 2) return refused(new CodexFailure('limit'), (p) => sent.push(p))
    return { ready: false, reason: 'quota', until: reset, matches: (id) => id === plan || id === alias }
  })
  const a = h.create(plan, separate)
  await h.tick()
  const b = h.create(alias)
  // Enqueue the second company only once the first work is underway.
  await h.tick()
  assert.equal(sent.length, 2)
  assert(sent[1].includes('Ferry to Cobalt.'))
  const failed = h.read(a)
  assert.equal(failed.jobs[0].stage, 'blocked')
  assert.equal(failed.turns[1].status, 'unknown')
  assert(failed.turns[1].hold && failed.turns[1].input === undefined)
  assert.equal(h.read(b).turns.length, 0)
  for (const id of [a, b]) assert.equal(h.read(id).planWaits?.[0].until, reset)
  h.apply(a, { type: 'retryTask', id: 'W-1' })
  h.apply(a, { ...task, owner: 'E-102' })
  h.restart()
  await h.tick()
  assert.equal(h.read(a).jobs[1].stage, 'complete')
  for (let i = 0; i < 10; i++) await h.tick()
  assert.deepEqual(probes, [plan, plan, plan, separate])
  t.mock.timers.setTime(reset)
  await h.tick()
  await h.tick()
  assert.equal(sent.length, 5)
  const done = h.read(a)
  assert.equal(done.jobs[0].stage, 'complete')
  assert(done.turns[1].lease !== done.turns.at(-1)?.lease)
  assert.equal(done.files.filter((f) => f.taskFile).length, 1)
  assert.equal(sent.filter((p) => p.includes('Ferry to Cobalt.')).length, 2)
  const late = {
    type: 'finish',
    lease: failed.turns[1].lease,
    inputTokens: 99,
    outputTokens: 3,
    output: '@tools/save proof.md\nStale',
  } as const
  const settled = h.finish(a, late)
  assert.equal(settled.turns[1].input, 99)
  assert.deepEqual(settled.files, done.files)
  assert.throws(() => h.finish(a, late))
  for (const id of [a, b]) validateSnapshot(h.read(id))
})

for (const reason of ['authentication', 'model', 'limit'] as const) {
  test(`T40 · ${reason} failure with usage stops just the rejected binding`, async (t) => {
    let probes = 0,
      sends = 0
    const h = office(t, async () => {
      if (++probes === 1)
        return refused(new CodexFailure(reason, { inputTokens: 202, outputTokens: 0 }), () => sends++)
      return available(() => sends++)
    })
    const a = h.create(plan),
      b = h.create(plan),
      other = h.create(alias)
    await h.tick()
    for (const id of [a, b]) assert.equal(planWaitFor(h.read(id), plan)?.reason, reason)
    assert.equal(probes, reason === 'limit' ? 2 : 1)
    h.restart()
    for (let i = 0; i < 6; i++) await h.tick()
    assert.equal(sends, 2)
    assert.equal(h.read(other).jobs[0].stage, 'complete')
    assert.equal(h.read(b).turns.length, 0)
    const failed = h.read(a)
    assert.equal(budgetState(failed, Date.now()).pending, 0)
    assert.equal(failed.turns[0].input, 202)
    assert.equal(failed.turns[0].status, 'failed')
    assert(!failed.turns[0].response)
    assert(!failed.planWaits?.[0].until)
    validateSnapshot(failed)
  })
}

test('Stop fences a late account recheck after dispatch, preserving the recorded failed turn', async (t) => {
  const gate = Promise.withResolvers<CodexCheck>()
  const entered = Promise.withResolvers<void>()
  let probes = 0
  const h = office(t, async () => {
    if (++probes === 1) return refused(new CodexFailure('limit'), () => {})
    entered.resolve()
    return gate.promise
  })
  const id = h.create(plan)
  const tick = h.tick()
  await entered.promise
  const saved = h.read(id)
  assert.equal(saved.turns[0].status, 'unknown')
  assert.equal(planWaitFor(saved, plan)?.reason, 'limit')
  h.stop()
  gate.resolve({ ready: false, reason: 'quota', matches: () => true })
  await tick
  h.restart()
  assert.equal(planWaitFor(h.read(id), plan)?.reason, 'limit')
  assert(h.read(id).paused)
})
