import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { admission, budgetState, taskTokens } from '../src/core/budget'
import { planWaitFor } from '../src/core/planWait'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { CompanySchema, type Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const first = { name: 'first:1b', digest: '1'.repeat(64), size: 13_000_000 }
const second = { ...first, name: 'second:1b', digest: '2'.repeat(64) }
const a = `${first.name}@${first.digest}`
const b = `${second.name}@${second.digest}`
const task = { type: 'task', owner: 'E-101', brief: 'Where are the blueprints?' } as const
const both = () => Response.json({ models: [first, second] })
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-provider-queue-'))
  let store = new Store(root)
  let scheduler = new Scheduler(store)
  let now = Date.UTC(2026, 11, 11, 9)
  t.mock.method(Date, 'now', () => now)
  const close = () => {
    scheduler.shutdown()
    store.close()
  }
  t.after(() => {
    close()
    rmSync(root, { recursive: true, force: true })
  })
  const probes: string[] = []
  const calls: string[] = []
  const fixture = { tags: async (_signal: AbortSignal) => both() }
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    if (url.endsWith('/tags')) {
      assert(!opts.body)
      probes.push(url)
      assert(opts.signal)
      return fixture.tags(opts.signal)
    }
    assert(url.endsWith('/generate'))
    const body = JSON.parse(String(opts.body))
    calls.push(body.model)
    return Response.json({ done: true, response: 'In room 5.', prompt_eval_count: 93, eval_count: 5 })
  })
  const create = (model: string) => {
    const id = randomUUID()
    const read = () => store.get(id)
    const send = (command: Command) =>
      store.apply({
        company: id,
        request: randomUUID(),
        command,
        expected: command.type === 'create' ? 0 : read().revision,
      }).snapshot
    send({
      type: 'create',
      name: 'Studio',
      owner: 'John',
      positions: 16,
      zone: 'UTC',
      model,
      people: analysts.map((e) => ({ ...e, model })),
    })
    send(task)
    send({ type: 'play' })
    return { id, read, send }
  }
  return {
    fixture,
    probes,
    calls,
    create,
    stop: () => scheduler.stopAll(),
    tick: (at = now) => {
      now = at
      return scheduler.tick()
    },
    restart: () => {
      close()
      store = new Store(root)
      scheduler = new Scheduler(store)
    },
  }
}

test('An unavailable Ollama service gates active companies before claiming work, then wakes each once after restart', async (t) => {
  const h = setup(t)
  const one = h.create(a),
    two = h.create(b),
    stopped = h.create(b)
  stopped.send({ type: 'pause', value: true })
  one.send({ type: 'bind', model: b, enabled: true })
  h.fixture.tags = async () => {
    throw new TypeError('Service starting')
  }
  await h.tick()
  assert.equal(one.read().jobs[0].stage, 'prepare')
  const wait = planWaitFor(one.read(), a)
  assert(wait?.until && wait.reason === 'ollama')
  assert.equal(planWaitFor(one.read(), b), wait)
  assert.equal(planWaitFor(two.read(), b)?.until, wait.until)
  assert(!stopped.read().planWaits)
  assert.equal(one.read().turns.length + two.read().turns.length, 0)
  const budget = budgetState(one.read(), Date.now())
  assert.equal(budget.pending, 0)
  assert.match(admission(budget, taskTokens, false, a).reason, /Ollama/)
  h.restart()
  await h.tick(wait.until - 1)
  assert.equal(h.probes.length, 1)
  h.fixture.tags = async () => both()
  await h.tick(wait.until)
  await h.tick()
  await h.tick()
  assert.deepEqual(h.calls.toSorted(), [first.name, second.name])
  for (const c of [one, two]) {
    assert.equal(c.read().jobs[0].stage, 'complete')
    assert.equal(c.read().turns.length, 1)
    assert(!planWaitFor(c.read(), c.read().turns[0].model))
    validateSnapshot(c.read())
  }
})

test('A persistent endpoint outage stops retries across reboot until a verified reconnect', async (t) => {
  const h = setup(t)
  const one = h.create(a)
  one.send({ type: 'bind', model: b, enabled: true })
  one.send({ type: 'ask', recipient: task.owner, body: 'Are you there?' })
  h.fixture.tags = async () => Response.json({ invalid: 'private detail' })
  await h.tick()
  const wait = planWaitFor(one.read(), a)
  assert(wait?.until)
  assert(!JSON.stringify(one.read()).includes('private detail'))
  h.restart()
  await h.tick(wait.until)
  await h.tick(wait.until + 86_400_000)
  assert.equal(h.probes.length, 2)
  assert.equal(h.calls.length, 0)
  assert.equal(one.read().memos[0].state, 'waiting')
  assert.equal(one.read().jobs[0].stage, 'prepare')
  assert.equal(planWaitFor(one.read(), a)?.until, undefined)
  assert.equal(planWaitFor(one.read(), a)?.reason, 'ollama')
  h.restart()
  h.fixture.tags = async () => both()
  await h.tick()
  assert.equal(h.probes.length, 2)
  one.send({ type: 'bind', model: b, enabled: true })
  await h.tick()
  await h.tick()
  assert.equal(one.read().memos[0].state, 'answered')
  assert.equal(one.read().jobs[0].stage, 'complete')
  assert.equal(h.calls.length, 2)
})

test('A changed model digest holds only matching work and never submits to the replacement', async (t) => {
  const h = setup(t)
  const one = h.create(a)
  one.send({ type: 'bind', model: b, enabled: true })
  one.send({ type: 'supervision', id: 'E-102', manager: 'E-01', staffing: false, model: b })
  one.send({ ...task, owner: 'E-102' })
  h.fixture.tags = async () => Response.json({ models: [{ ...first, digest: '9'.repeat(64) }, second] })
  await h.tick()
  await h.tick()
  assert.deepEqual(h.calls, [second.name])
  assert.deepEqual(
    one.read().jobs.map((j) => j.stage),
    ['prepare', 'complete'],
  )
  assert.equal(planWaitFor(one.read(), a)?.reason, 'missingModel')
  const snapshot = validateSnapshot(one.read())
  for (const reason of ['quota', 'apiKey', 'timeout']) {
    assert(
      !CompanySchema.safeParse({ ...snapshot, planWaits: [{ ...snapshot.planWaits?.[0], reason }] }).success,
    )
  }
  h.restart()
  await h.tick()
  assert.equal(h.probes.length, 2)
  h.fixture.tags = async () => both()
  one.send({ type: 'bind', model: a, enabled: true })
  await h.tick()
  assert.deepEqual(h.calls, [second.name, first.name])
  assert.equal(one.read().jobs[0].stage, 'complete')
  assert.equal(one.read().jobs[0].attempts, 1)
})

test('Stop during a pending registry lookup discards even a late successful response before a lease exists', async (t) => {
  const h = setup(t)
  const one = h.create(a)
  const gate = Promise.withResolvers<Response>()
  let signal: AbortSignal | undefined
  h.fixture.tags = async (s) => {
    signal = s
    return gate.promise
  }
  const pending = h.tick()
  await h.tick()
  h.stop()
  assert(signal?.aborted)
  gate.resolve(both())
  await pending
  assert.equal(h.probes.length, 1)
  assert(!h.calls.length)
  assert.equal(one.read().turns.length, 0)
  assert.equal(one.read().jobs[0].stage, 'prepare')
  assert(!one.read().planWaits)
})
