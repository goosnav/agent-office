import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type TestContext, test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'fixture:1b', digest: 'a'.repeat(64), size: 15_000_000 }
const model = `${local.name}@${local.digest}`
const owner = 'E-101'
const result = 'The blue labels are on rack 7.'
const otherResult = 'Collect the green labels tomorrow.'

function fixture(t: TestContext, veto = false) {
  const root = mkdtempSync(join(tmpdir(), 'ao-settlement-'))
  let store = new Store(root)
  let scheduler = new Scheduler(store)
  let now = Date.UTC(2026, 11, 20, 12)
  t.mock.method(Date, 'now', () => now)
  t.after(() => {
    try {
      scheduler.shutdown()
    } finally {
      store.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    const request = JSON.parse(String(init.body))
    assert.equal(request.model, local.name)
    const blue = request.prompt.includes('blue labels')
    assert(blue || request.prompt.includes('green labels'))
    calls.push(blue ? 'blue' : 'green')
    now += 35
    return Response.json({
      done: true,
      prompt_eval_count: 123,
      eval_count: 21,
      response: blue ? result + (veto ? '\n@task self Count the labels on rack 7.' : '') : otherResult,
    })
  })
  function company(color: string) {
    const id = randomUUID()
    const get = () => store.get(id)
    const send = (command: Command) =>
      store.apply({
        company: id,
        request: randomUUID(),
        expected: command.type === 'create' ? 0 : get().revision,
        command,
      }).snapshot
    send({
      type: 'create',
      name: `${color} labels`,
      owner: 'Ada',
      positions: 16,
      model,
      zone: 'UTC',
      people: [{ ...analysts[0], model }],
    })
    send({ type: 'task', owner, brief: `Locate the ${color} labels.` })
    send({ type: 'play' })
    return { id, get, send }
  }

  // Observe the real connection once, then immediately remove the spy.
  // The store keeps its exclusive lock across the failure and recovery.
  let connection: DatabaseSync | undefined
  const prepare = DatabaseSync.prototype.prepare
  const spy = t.mock.method(DatabaseSync.prototype, 'prepare', function (this: DatabaseSync, sql: string) {
    connection = this
    return prepare.call(this, sql)
  })
  const blue = company('blue')
  spy.mock.restore()
  assert(connection)
  const db = connection
  // Keep claims, cancellation and owner decisions writable. A failed finish
  // must roll back the evidence and event inserted earlier in the transaction.
  db.exec(`
   CREATE TEMP TRIGGER deny_finish BEFORE INSERT ON main.state
   WHEN json_extract(NEW.snapshot,'$.turns[0].status') IN ('verified','failed')
   BEGIN SELECT RAISE(ABORT,'Fixture settlement failure'); END
 `)
  const target = store.workspace(blue.id).path
  assert(target)
  const projected = join(target, 'desks', owner, 'files', 'F-2-result.md')
  function checkUndelivered() {
    const c = blue.get()
    assert(store.pendingResult(blue.id))
    assert.deepEqual(
      store.issues().map((issue) => issue.id),
      [blue.id],
    )
    assert.equal(c.turns.length, 1)
    assert.equal(c.turns[0].status, 'running')
    assert.equal(c.turns[0].response, undefined)
    assert.equal(c.jobs.length, 1)
    assert.equal(c.jobs[0].stage, 'prepare')
    assert.equal(c.jobs[0].report, undefined)
    assert.equal(c.jobs[0].lease, c.turns[0].lease)
    assert.equal(c.files.length, 1)
    assert(!existsSync(projected))
    assert.equal(usageSummary(c).missing, 1)
    assert.equal(db.isTransaction, false)
    const saved = JSON.parse(String(db.prepare('SELECT snapshot FROM state WHERE k=1').get()?.snapshot))
    assert.equal(saved.turns[0].status, 'running')
    assert.equal(saved.revision, c.revision)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM events').get()?.n, c.revision)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM evidence').get()?.n, 1)
    return c.turns[0].lease
  }
  return {
    blue,
    calls,
    projected,
    checkUndelivered,
    company,
    pending: () => store.pendingResult(blue.id),
    restore: () => db.exec('DROP TRIGGER temp.deny_finish'),
    async tick(after = 0) {
      now += after
      await scheduler.tick()
    },
    reopen(unsaved = false) {
      if (unsaved) assert.throws(() => scheduler.shutdown(), /could not be saved/)
      else scheduler.shutdown()
      store.close()
      store = new Store(root)
      scheduler = new Scheduler(store)
      assert.deepEqual(store.issues(), [])
      return validateSnapshot(blue.get())
    },
  }
}

function meteredOnce(c: Company, lease: string) {
  assert.equal(c.turns.length, 1)
  assert.equal(c.turns[0].lease, lease)
  assert.equal(c.jobs[0].attempts, 1)
  assert.equal(usageSummary(c).input, 123)
  assert.equal(usageSummary(c).output, 21)
  assert.equal(usageSummary(c).missing, 0)
  assert.equal(budgetState(c, Date.now()).pending, 0)
}

test('T11, T20 · a failed SQLite settlement retries only storage and does not starve another company', async (t) => {
  const f = fixture(t)
  await f.tick()
  const lease = f.checkUndelivered()
  assert.deepEqual(f.calls, ['blue'])
  const green = f.company('green')
  await f.tick()
  assert.equal(green.get().jobs[0].stage, 'complete')
  assert.equal(file(green.get(), green.get().jobs[0].report).body, otherResult)
  assert.equal(f.checkUndelivered(), lease)
  // Stay unavailable for a retry. The actual model response was timely
  // even though committing it will take longer than a 90-second turn.
  await f.tick(60_000)
  assert.equal(f.checkUndelivered(), lease)
  f.restore()
  await f.tick(60_000)
  assert(!f.pending())
  const c = f.blue.get()
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(c.turns[0].status, 'verified')
  assert.equal(c.turns[0].response, result)
  assert.equal(file(c, c.jobs[0].report).body, result)
  assert.equal(readFileSync(f.projected, 'utf8'), result)
  meteredOnce(c, lease)
  await f.tick(60_000)
  assert.deepEqual(f.calls, ['blue', 'green'])
  const saved = f.reopen()
  assert.equal(saved.revision, c.revision)
  assert.equal(saved.files.length, 2)
  assert.equal(file(saved, saved.jobs[0].report).body, result)
  meteredOnce(saved, lease)
})

test('T11, T20 · a veto during a failed save keeps only late usage and discards the answer and follow-up', async (t) => {
  const f = fixture(t, true)
  await f.tick()
  const lease = f.checkUndelivered()
  const reason = 'Owner canceled the order.'
  const stopped = f.blue.send({ type: 'veto', id: 'W-1', reason })
  assert.equal(stopped.jobs[0].stage, 'vetoed')
  assert.equal(stopped.turns[0].status, 'unknown')
  f.restore()
  await f.tick(60_000)
  assert(!f.pending())
  await f.tick(60_000)
  assert.deepEqual(f.calls, ['blue'])
  const c = f.reopen()
  meteredOnce(c, lease)
  assert.equal(c.jobs.length, 1)
  assert.equal(c.jobs[0].stage, 'vetoed')
  assert.equal(c.jobs[0].reason, reason)
  assert.equal(c.turns[0].status, 'failed')
  assert(c.turns[0].interrupted)
  assert.equal(c.turns[0].response, undefined)
  assert.equal(c.turns[0].spawned, undefined)
  assert.equal(c.files.length, 1)
  assert(!existsSync(f.projected))
})

test('T11, T20 · an intervening owner edit survives both a failed and a successful reconciliation', async (t) => {
  const f = fixture(t)
  await f.tick()
  const lease = f.checkUndelivered()
  const renamed = f.blue.send({ type: 'rename', name: 'Revised labels' })
  // A changed revision requires both an interruption and late accounting.
  // A failed save must leave neither of those events behind.
  await f.tick(60_000)
  assert.equal(f.checkUndelivered(), lease)
  assert.equal(f.blue.get().revision, renamed.revision)
  f.restore()
  await f.tick(60_000)
  assert(!f.pending())
  const c = f.reopen()
  meteredOnce(c, lease)
  assert.deepEqual(f.calls, ['blue'])
  assert.equal(c.name, renamed.name)
  assert.equal(c.jobs[0].stage, 'blocked')
  assert(c.turns[0].interrupted)
  assert.equal(c.turns[0].response, undefined)
  assert.equal(c.files.length, 1)
  assert(!existsSync(f.projected))
})

test('T20 · restart before storage recovers leaves unknown usage and a blocked job without redispatch', async (t) => {
  const f = fixture(t, true)
  await f.tick()
  const lease = f.checkUndelivered()
  const recovered = f.reopen(true)
  assert.equal(recovered.turns[0].lease, lease)
  assert.equal(recovered.turns[0].status, 'unknown')
  assert.equal(recovered.turns[0].response, undefined)
  assert.equal(recovered.jobs.length, 1)
  assert.equal(recovered.jobs[0].stage, 'blocked')
  assert.equal(usageSummary(recovered).missing, 1)
  assert(budgetState(recovered, Date.now()).pending > 0)
  assert(!f.pending())
  for (const delay of [2000, 60_000, 3_600_000]) await f.tick(delay)
  assert.deepEqual(f.calls, ['blue'])
  assert.equal(f.blue.get().revision, recovered.revision)
  assert(!existsSync(f.projected))
})

test('T20 · clean shutdown makes one final save attempt without a second generation', async (t) => {
  const f = fixture(t)
  await f.tick()
  const lease = f.checkUndelivered()
  f.restore()
  const recovered = f.reopen()
  assert.equal(recovered.jobs[0].stage, 'complete')
  assert.equal(file(recovered, recovered.jobs[0].report).body, result)
  meteredOnce(recovered, lease)
  assert.deepEqual(f.calls, ['blue'])
})
