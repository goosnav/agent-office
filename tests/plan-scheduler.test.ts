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
import type { Command } from '../src/core/types'
import type { CodexCheck } from '../src/runner/plan'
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
