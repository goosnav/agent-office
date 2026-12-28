import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { openZip, saveZip } from '../src/browser/backup'
import { validateSnapshot } from '../src/core/restore'
import { firstRun, scheduledTime, schedules } from '../src/core/schedule'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const start = Date.parse('2026-12-02T06:35:00Z')
const day = 86_400_000
const hour = 3_600_000
const local = { name: 'shift:1b', size: 20000000, digest: 'a'.repeat(64) }
const model = `${local.name}@${local.digest}`
const calendar = { zone: 'UTC', time: '07:35', cadence: 'daily' } as const
const command = {
  type: 'scheduleTask',
  owner: 'E-101',
  profile: 1,
  brief: 'Read @library/packing.md and prepare a shift note.',
  calendar,
  next: start + hour,
} as const

function fixture(t: TestContext) {
  let now = start
  const root = mkdtempSync(join(tmpdir(), 'ao-schedule-db-'))
  const company = randomUUID()
  const calls: string[] = []
  const request = randomUUID()
  let store = new Store(root)
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    calls.push(JSON.parse(String(init.body)).prompt)
    return Response.json({ done: true, response: 'Handoff received.', prompt_eval_count: 86, eval_count: 12 })
  })
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const state = () => store.get(company)
  const send = (command: Command) =>
    store.apply({
      company,
      command,
      expected: store.list().find((item) => item.id === company)?.revision ?? 0,
      request: randomUUID(),
    })
  send({
    type: 'create',
    name: 'Harbor',
    owner: 'Daniel',
    model,
    positions: 16,
    zone: 'UTC',
    people: analysts.map((a) => ({ ...a, model })),
  })
  const source = join(root, 'company-001/library/packing.md')
  const plan = { command, company, request, expected: 1 }
  const saved = store.apply(plan)
  const restart = (edit?: () => void) => {
    store.close()
    edit?.()
    store = new Store(root)
  }
  const tick = async (at: number) => {
    now = at
    const scheduler = new Scheduler(store)
    try {
      await scheduler.tick()
    } finally {
      scheduler.shutdown()
    }
  }
  return { root, state, company, plan, saved, send, restart, tick, calls, source, store: () => store }
}

test('T10 · a sleeping office wakes once to the latest desk input and reopens after a lost receipt', async (t) => {
  const f = fixture(t)
  writeFileSync(f.source, 'Draft slip 001')
  const late = start + hour + 2 * day
  await f.tick(late)
  assert(!f.state().jobs.length)
  writeFileSync(f.source, 'Final slip 848')
  f.send({ type: 'play' })
  f.restart()
  assert.deepEqual(f.store().replay(f.plan)?.receipt, f.saved.receipt)
  await f.tick(late)
  f.restart()
  const c = validateSnapshot(f.state())
  assert.equal(c.jobs.length, 1)
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(scheduledTime(c, 'W-1')?.count, 3)
  assert.equal(f.calls.length, 1)
  assert.match(f.calls[0], /Final slip 848/)
  assert.doesNotMatch(f.calls[0], /Draft slip/)
  assert.equal(
    readFileSync(join(f.root, 'company-001/desks/E-101/files/F-2-result.md'), 'utf8'),
    'Handoff received.',
  )
  await f.tick(late + 1)
  await f.tick(late - 1)
  assert.equal(f.state().revision, c.revision)
  assert.equal(f.calls.length, 1)
  await f.tick(late + day)
  assert.equal(f.state().jobs.length, 2)
  assert.equal(f.calls.length, 2)
})

test('A missing task source blocks once and prevents further occurrences until resolved', async (t) => {
  const f = fixture(t)
  f.send({ type: 'play' })
  await f.tick(start + hour)
  const c = f.state()
  assert.equal(c.jobs[0].stage, 'blocked')
  f.restart()
  await f.tick(start + day * 5)
  assert.equal(f.calls.length, 0)
  assert.equal(f.state().revision, c.revision)
  writeFileSync(f.source, 'Recovered slip 407')
  f.send({ type: 'retryTask', id: 'W-1' })
  await f.tick(start + day * 5)
  assert.equal(f.state().jobs[0].stage, 'complete')
  assert.equal(f.calls.length, 1)
  await f.tick(start + day * 5)
  assert.equal(f.state().jobs.length, 2)
  assert.equal(scheduledTime(f.state(), 'W-2')?.count, 4)
  validateSnapshot(f.state())
})

test('A ZIP copy keeps the timetable but requires a separate explicit resume after reconnect', async (t) => {
  const f = fixture(t)
  f.send({ type: 'play' })
  writeFileSync(f.source, 'First slip 151')
  await f.tick(start + hour)
  const c = f.state()
  const password = randomUUID()
  const bundle = await openZip(await saveZip(c, password, f.store().portable(c.id, c.revision)), password)
  const id = randomUUID()
  const state = () => f.store().get(id)
  const send = (command: Command) =>
    f.store().apply({
      company: id,
      expected:
        f
          .store()
          .list()
          .find((item) => item.id === id)?.revision ?? 0,
      command,
      request: randomUUID(),
    })
  send({ type: 'importCompany', ...bundle })
  f.restart()
  const [copy] = schedules(validateSnapshot(state()))
  assert(copy.paused && !schedules(f.state())[0].paused)
  f.send({ type: 'pause', value: true })
  send({ type: 'bind', model, enabled: true })
  send({ type: 'play' })
  const later = start + 4 * day
  await f.tick(later)
  assert.equal(state().jobs.length, 1)
  assert.equal(f.calls.length, 1)
  send({
    type: 'scheduleControl',
    id: copy.id,
    version: copy.version,
    action: 'resume',
    next: firstRun(calendar, later, copy.through),
  })
  await f.tick(later + hour)
  f.restart()
  assert.equal(validateSnapshot(state()).jobs.length, 2)
  assert.equal(f.state().jobs.length, 1)
  assert.equal(f.calls.length, 2)
})

test('T20 · the desktop refuses a scheduled job changed to look like a manual request', async (t) => {
  const f = fixture(t)
  f.send({ type: 'play' })
  writeFileSync(f.source, 'First slip 151')
  await f.tick(start + hour)
  f.restart(() => {
    const db = new DatabaseSync(join(f.root, `${f.company}.sqlite`))
    try {
      db.exec("UPDATE state SET snapshot=json_set(snapshot,'$.jobs[0].occurrence','manual') WHERE k=1")
    } finally {
      db.close()
    }
  })
  assert.equal(f.store().issues().length, 1)
  assert.throws(() => f.state())
})

test('A ZIP copied after dispatch but before a claim cannot silently run a second copy', async (t) => {
  const f = fixture(t)
  f.send({ type: 'play' })
  const [s] = schedules(f.state())
  f.store().step(f.company, { type: 'dueTask', id: s.id, version: s.version }, start + hour)
  const c = f.state()
  assert.equal(c.jobs[0].stage, 'prepare')
  const id = randomUUID()
  const send = (command: Command, expected: number) =>
    f.store().apply(
      {
        company: id,
        command,
        expected,
        request: randomUUID(),
      },
      start + hour,
    )
  send({ type: 'importCompany', snapshot: c, files: f.store().portable(c.id, c.revision) }, 0)
  f.restart()
  const state = () => f.store().get(id)
  const copy = validateSnapshot(state())
  assert.equal(copy.jobs[0].stage, 'blocked')
  assert.match(copy.jobs[0].reason, /imported scheduled task/)
  assert.equal(f.state().jobs[0].stage, 'prepare')
  f.store().apply(
    {
      company: f.company,
      command: { type: 'pause', value: true },
      expected: c.revision,
      request: randomUUID(),
    },
    start + hour,
  )
  send({ type: 'bind', model, enabled: true }, copy.revision)
  send({ type: 'play' }, state().revision)
  writeFileSync(join(f.root, 'company-002/library/packing.md'), 'Copy slip 011')
  await f.tick(start + day)
  assert.equal(f.calls.length, 0)
  send({ type: 'retryTask', id: 'W-1' }, state().revision)
  await f.tick(start + day)
  assert.equal(f.calls.length, 1)
  assert.equal(validateSnapshot(state()).jobs[0].stage, 'complete')
  assert(schedules(state())[0].paused)
})

test('One sleeping calendar scan lasts until the next committed schedule change', async (t) => {
  const f = fixture(t)
  f.send({ type: 'play' })
  const c = f.state()
  const [s] = schedules(c)
  const scan = t.mock.fn(c.events[Symbol.iterator].bind(c.events))
  Object.defineProperty(c.events, Symbol.iterator, { configurable: true, value: scan })
  const runner = new Scheduler(f.store())
  try {
    await runner.tick(start)
    const initial = scan.mock.callCount()
    assert(initial > 0)
    for (let i = 1; i < 60; i++) await runner.tick(start + i * 1000)
    assert.equal(scan.mock.callCount(), initial)
    Reflect.deleteProperty(c.events, Symbol.iterator)
    f.send({ type: 'scheduleControl', id: s.id, version: s.version, action: 'pause' })
    await runner.tick(start + hour - 2)
    assert(!f.state().jobs.length)
    const [paused] = schedules(f.state())
    f.send({ type: 'scheduleControl', id: s.id, version: paused.version, action: 'resume', next: s.next })
    await runner.tick(start + hour - 1)
    assert(!f.state().jobs.length)
    await runner.tick(start + hour)
    assert.equal(f.state().jobs.length, 1)
    assert.equal(f.calls.length, 0)
  } finally {
    runner.shutdown()
  }
})
