import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type TestContext, test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'fixture:1b', digest: 'a'.repeat(64), size: 15000000 }
const model = `${local.name}@${local.digest}`
const ask = { type: 'ask', recipient: 'E-101', body: 'Can we start?' } as const

function office(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-stop-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const send = (company: string, command: Command) =>
    store.apply({
      company,
      command,
      request: randomUUID(),
      expected: command.type === 'create' ? 0 : store.get(company).revision,
    }).snapshot
  for (const company of [randomUUID(), randomUUID()]) {
    send(company, {
      type: 'create',
      name: 'Studio',
      owner: 'John',
      positions: 16,
      zone: 'UTC',
      model,
      people: [{ ...analysts[0], model }],
    })
    send(company, { type: 'background', value: true })
  }
  const reopen = (id?: string, sql?: string) => {
    store.close()
    if (id && sql) {
      const db = new DatabaseSync(join(root, `${id}.sqlite`))
      try {
        db.exec(sql)
      } finally {
        db.close()
      }
    }
    store = new Store(root)
  }
  reopen()
  const [first, second] = store.all().map((c) => c.id)
  const fail = (match: string) =>
    reopen(
      first,
      `CREATE TRIGGER fail BEFORE INSERT ON state
    WHEN NEW.snapshot LIKE '%${match}%' BEGIN SELECT RAISE(ABORT, 'write failed'); END`,
    )
  const repair = () => reopen(first, 'DROP TRIGGER fail')
  return {
    first,
    second,
    send,
    reopen,
    fail,
    repair,
    marker: join(root, `.pause-${first}`),
    get store() {
      return store
    },
  }
}

// A late provider can ignore cancellation. Use an actual suspended HTTP
// response so the tick must fence the lease independently of AbortSignal.
async function generating(t: TestContext, runner: Scheduler) {
  const started = Promise.withResolvers<AbortSignal>()
  const reply = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert(url.endsWith('/generate') && init.signal)
    started.resolve(init.signal)
    return reply.promise
  })
  const tick = runner.tick()
  const signal = await Promise.race([started.promise, tick.then(() => assert.fail('No generation started'))])
  return {
    signal,
    finish: () => {
      reply.resolve(
        Response.json({ done: true, response: 'Late answer.', prompt_eval_count: 64, eval_count: 4 }),
      )
      return tick
    },
  }
}

test('Stop all fences a failed write, still pauses later companies and retries before background scheduling on restart', async (t) => {
  const f = office(t)
  f.send(f.first, ask)
  f.send(f.second, ask)
  f.fail('"paused":true')
  const runner = new Scheduler(f.store)
  const live = await generating(t, runner)
  assert(runner.isBusy(f.first))
  assert.throws(() => runner.stopAll(), /retry Stop all/)
  assert(live.signal.aborted)
  assert(f.store.stopPending(f.first))
  assert(existsSync(f.marker))
  assert.equal(f.store.get(f.second).paused, true)
  assert.equal(f.store.get(f.second).memos[0].state, 'canceled')
  assert.throws(() => f.store.get(f.first), /blocked/)
  await live.finish()
  await runner.tick()
  assert(!runner.isBusy(f.first))
  assert.equal(f.store.get(f.second).turns.length, 0)
  f.reopen()
  assert.deepEqual(
    f.store.issues().map((i) => i.id),
    [f.first],
  )
  assert.deepEqual(
    f.store.list().map((c) => c.id),
    [f.second],
  )
  f.repair()
  const saved = f.store.get(f.first)
  assert(saved.paused)
  assert.equal(saved.memos.length, 1)
  assert.equal(saved.memos[0].state, 'canceled')
  assert.equal(saved.turns[0].status, 'unknown')
  assert(budgetState(saved, Date.now()).pending > 0)
  assert(!existsSync(f.marker))
  assert.deepEqual(f.store.issues(), [])
  validateSnapshot(saved)
  const next = new Scheduler(f.store)
  next.stopAll()
  await next.tick()
  assert.equal(f.store.get(f.first).revision, saved.revision)
  f.send(f.first, { type: 'pause', value: false })
  f.reopen()
  assert(!f.store.get(f.first).paused)
  assert(f.store.get(f.second).paused)
})

test('A second Stop all retries a transient pause failure without replaying successful pauses', (t) => {
  const f = office(t)
  const original = f.store.apply.bind(f.store)
  const failed = t.mock.method(f.store, 'apply', ((input, ...args) => {
    if (input.company === f.first) throw Error('Disk busy')
    return original(input, ...args)
  }) as Store['apply'])
  const runner = new Scheduler(f.store)
  assert.throws(() => runner.stopAll(), /retry Stop all/)
  const revision = f.store.get(f.second).revision
  failed.mock.restore()
  runner.stopAll()
  assert(f.store.get(f.first).paused)
  assert.equal(f.store.get(f.second).revision, revision)
  assert(!existsSync(f.marker))
  f.reopen()
  assert(f.store.all().every((c) => c.paused))
})

test('Quit aborts a live model even if the interruption cannot commit and never dispatches another turn', async (t) => {
  const f = office(t)
  f.send(f.first, ask)
  f.send(f.second, ask)
  f.fail('"interrupted":true')
  const runner = new Scheduler(f.store)
  const live = await generating(t, runner)
  assert.throws(() => runner.shutdown(), /interrupted work/)
  assert(live.signal.aborted)
  await live.finish()
  await runner.tick()
  assert.equal(f.store.get(f.second).turns.length, 0)
  assert.equal(f.store.get(f.first).turns[0].status, 'running')
  f.repair()
  const c = f.store.get(f.first)
  assert.equal(c.turns.length, 1)
  assert.equal(c.turns[0].status, 'unknown')
  assert.equal(c.memos[0].state, 'canceled')
  assert.equal(c.memos.length, 1)
  assert(!c.paused)
  validateSnapshot(c)
})
