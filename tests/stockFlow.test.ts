import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { traceWorkflow, workflowGraph } from '../src/core/graph'
import { digest, file, sample } from '../src/core/inventory'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { dueDate } from '../src/core/work'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const monday = Date.parse('2026-12-28T09:00:00Z')
const day = 86400000
const publish = {
  type: 'publish',
  title: 'Warehouse',
  csv: sample,
  owner: 'E-101',
  reviewer: 'E-102',
  weekdays: true,
  time: '09:00',
  library: 'reference/stock.csv',
  target: 12,
} as const
const run = { type: 'run', revision: 1 } as const
const incoming = sample.replace(',,0', ',PO-22,4')
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'office-stock-'))
  let store = new Store(dir)
  let loop = new Scheduler(store)
  const company = randomUUID()
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const state = () => store.get(company)
  const send = (command: Command, at = monday) =>
    store.apply(
      { company, command, expected: command.type === 'create' ? 0 : state().revision, request: randomUUID() },
      at,
    ).snapshot
  send({ type: 'create', name: 'Store', positions: 16, owner: 'John', zone: 'UTC', people: analysts })
  send({ type: 'background', value: true })
  const path = join(dir, 'company-001', 'library', publish.library)
  function update(body: string, time = monday) {
    writeFileSync(path, body)
    const date = new Date(time - 1000)
    utimesSync(path, date, date)
  }
  update(sample)
  return {
    state,
    send,
    path,
    update,
    company,
    dir,
    db: () => store,
    tick: (at = monday) => loop.tick(at),
    restart: () => {
      store.close()
      store = new Store(dir)
      loop = new Scheduler(store)
      return validateSnapshot(state())
    },
  }
}

test('one company starting work cannot consume another company’s scheduled poll', async (t) => {
  const x = setup(t)
  x.send(publish)
  const company = randomUUID()
  const db = x.db()
  const send = (command: Command) =>
    db.apply(
      {
        company,
        command,
        expected: command.type === 'create' ? 0 : db.get(company).revision,
        request: randomUUID(),
      },
      monday,
    )
  send({ type: 'create', name: 'Second', positions: 16, owner: 'Sam', zone: 'UTC', people: analysts })
  send({ type: 'background', value: true })
  send({ ...publish, library: undefined })
  await x.tick()
  assert.equal(x.state().jobs[0].stage, 'review')
  assert.equal(db.get(company).jobs.length, 0)
  await x.tick(monday + 350)
  assert.equal(db.get(company).jobs[0].stage, 'review')
})

test('Weekday reads preserve the evidence used at intake. Unchanged stock does not wake either employee twice', async (t) => {
  const x = setup(t)
  x.send(publish)
  await x.tick()
  assert.equal(x.state().jobs[0].stage, 'review')
  x.update(incoming)
  await x.tick()
  const mondayJob = x.state().jobs[0]
  assert.equal(mondayJob.reason, '4 units short. No order placed.')
  assert.equal(file(x.state(), mondayJob.source).body, sample)
  assert.equal(file(x.state(), mondayJob.source).at, monday - 1000)
  x.update(`${sample + sample.split('\n')[1]}\n`, monday + day)
  await x.tick(monday + day)
  const c = x.restart()
  assert.equal(c.jobs.length, 1)
  assert.equal(c.turns.length, 2)
  const seen = c.events.at(-1)?.unchanged
  assert(seen)
  assert.equal(seen.work, mondayJob.id)
  assert.equal(file(c, seen.source).at, monday + day - 1000)
  assert.equal(dueDate(c, monday + day + 1000), undefined)
  const forged = structuredClone(c)
  Object.assign(file(forged, seen.source), { body: incoming, digest: digest(incoming) })
  assert.throws(() => validateSnapshot(forged))
  x.update(incoming, monday + 2 * day)
  await x.tick(monday + 2 * day)
  await x.tick(monday + 2 * day)
  assert.equal(x.state().jobs[1].reason, '0 units short. No order placed.')
  x.update(incoming.replace('PO-22', 'PO-23'), monday + 3 * day)
  await x.tick(monday + 3 * day)
  await x.tick(monday + 3 * day)
  assert.equal(x.restart().turns.length, 6, 'a different order with the same quantity needs review')
})

test('Missing counts wait once, survive restart and automatically continue with the latest saved target', async (t) => {
  const x = setup(t)
  x.send({ ...publish, target: undefined })
  await x.tick()
  x.send({ type: 'reply', id: 'W-1', target: 12, remember: true })
  await x.tick()
  await x.tick()
  x.update(sample.replace(',8,', ',,'), monday + day)
  await x.tick(monday + day)
  const c = x.restart()
  const j = c.jobs[1]
  assert.equal(j.stage, 'blocked')
  assert.equal(j.awaitingSource, true)
  assert.equal(j.targetVersion, undefined)
  assert.equal(file(c, j.source).body, '')
  assert.equal(traceWorkflow(c, j, workflowGraph(c, j), monday + day).at(-1)?.id, 'repair')
  assert.throws(() => x.send({ type: 'repair', id: j.id, csv: sample.replace('West', 'East') }, monday + day))
  await x.tick(monday + day + 11000)
  assert.equal(x.state().revision, c.revision)
  assert.equal(x.state().turns.length, 2)
  x.send({ type: 'reviseTarget', version: 1, units: 15 }, monday + day + 15000)
  x.update(incoming, monday + day + 20000)
  await x.tick(monday + day + 25000)
  await x.tick(monday + day + 26000)
  const after = x.restart()
  assert.equal(after.jobs.length, 2)
  assert.equal(after.jobs[1].targetVersion, 2)
  assert.equal(after.jobs[1].reason, '3 units short. No order placed.')
  assert.equal(after.jobs[1].id, j.id)
  assert.equal(after.turns.length, 4)
  assert.equal(after.spent, 0)
})

test('a linked count expiring in the budget queue waits for fresh evidence without a paid turn', async (t) => {
  const x = setup(t)
  const model = `trial:1b@${'7'.repeat(64)}`
  x.send({ type: 'bind', model, enabled: true })
  x.send({ type: 'edit', id: 'E-101', ...analysts[0], model })
  x.send({ type: 'hire', people: [{ ...analysts[1], name: 'George', rank: 'manager', model }] })
  x.send({ type: 'management', enabled: true, manager: 'E-103', objective: 'Review stock reports.' })
  x.send({ type: 'budget', daily: 0, reserve: 0, burst: 0, hours: 8 })
  x.send({ ...publish, target: undefined })
  await x.tick()
  x.send({ type: 'reply', id: 'W-1', target: 15 })
  await x.tick()
  const original = x.state().jobs[0]
  assert.equal(original.stage, 'prepare')
  assert.equal(x.state().turns.length, 0)

  const tomorrow = monday + day
  x.send({ type: 'edit', id: 'E-101', ...analysts[0] }, tomorrow)
  await x.tick(tomorrow)
  const blocked = x.restart()
  assert.equal(blocked.jobs[0].awaitingSource, true)
  assert.equal(blocked.jobs[0].target, 15)
  assert.equal(blocked.turns.length, 0)
  assert(!blocked.dispatches?.length)
  assert.equal(file(blocked, original.source).body, sample)
  x.update(incoming.replace('West', 'East'), tomorrow)
  await x.tick(tomorrow + 1000)
  assert.equal(x.state().revision, blocked.revision)
  x.update(incoming, tomorrow)
  await x.tick(tomorrow + 12000)
  await x.tick(tomorrow + 13000)
  const complete = x.restart()
  assert.equal(complete.jobs.length, 1)
  assert.equal(complete.jobs[0].reason, '3 units short. No order placed.')
  assert.equal(file(complete, original.source).body, sample)
  assert.equal(file(complete, complete.jobs[0].source).body, incoming)
  assert.equal(complete.turns.length, 2)
  assert.equal(complete.dispatches?.length, 1)
})

test('a count that expires before the first turn rechecks the current saved target', async (t) => {
  const x = setup(t)
  x.send({ ...publish, target: undefined })
  const j = x.send(run).jobs[0]
  x.send({ type: 'reply', id: j.id, target: 12, remember: true })
  await x.tick(monday + day)
  const blocked = x.restart().jobs[0]
  assert(blocked.awaitingSource && !blocked.targetVersion)
  x.send({ type: 'reviseTarget', version: 1, units: 16 }, monday + day + 500)
  x.update(incoming, monday + day)
  await x.tick(monday + day + 1000)
  await x.tick(monday + day + 2000)
  const complete = x.restart().jobs[0]
  assert.equal(complete.targetVersion, 2)
  assert.equal(complete.reason, '4 units short. No order placed.')
})

test('expiry never switches sources after preparation or follows a superseded Library link', async (t) => {
  const x = setup(t)
  x.send(publish)
  await x.tick()
  const original = x.state().jobs[0]
  assert.equal(original.stage, 'review')
  x.update(incoming, monday + day)
  await x.tick(monday + day)
  await x.tick(monday + day + 12000)
  const stale = x.restart().jobs[0]
  assert.equal(stale.stage, 'blocked')
  assert(!stale.awaitingSource)
  assert.equal(stale.source, original.source)
  assert.equal(stale.report, original.report)

  x.send({ ...publish, csv: incoming, weekdays: false }, monday + day)
  x.send({ type: 'run', revision: 2 }, monday + day)
  x.send({ ...publish, csv: incoming, weekdays: false }, monday + day)
  x.update(sample, monday + 2 * day)
  await x.tick(monday + 2 * day)
  const old = x.restart().jobs[1]
  assert.equal(old.stage, 'blocked')
  assert(!old.awaitingSource)
  assert.equal(file(x.state(), old.source).body, incoming)
})

test('Stale, future, missing or substituted files cannot revive preview counts or leak rejected bytes', async (t) => {
  const x = setup(t)
  x.send(publish)
  x.update(sample.replace('West', 'Other company'))
  await x.tick()
  const c = x.state()
  assert.equal(JSON.stringify(c).includes('Other company'), false)
  assert.equal(c.jobs[0].stage, 'blocked')
  assert.throws(() => x.send({ type: 'repair', id: 'W-1', csv: '' }))
  x.update(sample, monday - day)
  await x.tick(monday + 12000)
  x.update(sample, monday + day)
  await x.tick(monday + 24000)
  rmSync(x.path)
  await x.tick(monday + 36000)
  assert.equal(x.state().revision, c.revision)
  assert.equal(x.state().turns.length, 0)
  x.send({ type: 'veto', id: 'W-1', reason: 'Cancel this read.' })
  x.update(sample)
  await x.tick(monday + 50000)
  assert.equal(x.restart().jobs[0].stage, 'vetoed')
  assert.equal(x.state().turns.length, 0)
})

test('Manual runs and publication bind owner consent to the preview. Receipt replay never reads a later file.', async (t) => {
  const x = setup(t)
  x.update(incoming)
  assert.throws(() => x.send(publish), /changed/)
  x.update(sample)
  const c = x.send({ ...publish, weekdays: false })
  x.update(incoming)
  const input = { company: x.company, command: run, request: randomUUID(), expected: c.revision }
  const first = x.db().apply(input, monday)
  assert.equal(file(first.snapshot, first.snapshot.jobs[0].source).body, incoming)
  assert.throws(() => x.send(run), /open check/)
  rmSync(x.path)
  x.restart()
  assert(x.db().apply(input, monday).replay)
  await x.tick()
  await x.tick()
  assert.equal(x.state().jobs[0].reason, '0 units short. No order placed.')
  x.send(run)
  assert(x.state().jobs[1].awaitingSource)
  const updated = x.send({ type: 'repair', id: 'W-2', csv: sample })
  assert.equal(updated.jobs[1].stage, 'prepare')
  validateSnapshot(updated)
})

test('ZIP restores detach the Library grant. A new publication binds only the new company folder', async (t) => {
  const x = setup(t)
  const c = x.send(publish)
  const next = randomUUID()
  const db = x.db()
  const files = db.portable(x.company, c.revision)
  db.apply(
    {
      company: next,
      request: randomUUID(),
      expected: 0,
      command: { type: 'importCompany', snapshot: c, files },
    },
    monday,
  )
  const send = (command: Command) =>
    db.apply({ company: next, request: randomUUID(), expected: db.get(next).revision, command }, monday)
  send({ type: 'pause', value: false })
  assert(db.get(next).workflows[0].detached)
  assert.equal(dueDate(db.get(next), monday), undefined)
  assert.throws(() => send(run), /again/)
  x.update(incoming)
  const path = join(x.dir, 'company-002', 'library', publish.library)
  assert.equal(readFileSync(path, 'utf8'), sample)
  utimesSync(path, new Date(monday - 500), new Date(monday - 500))
  send(publish)
  send({ type: 'run', revision: 2 })
  assert.equal(file(db.get(next), db.get(next).jobs[0].source).body, sample)
  assert.equal(x.state().jobs.length, 0)
  validateSnapshot(db.get(next))
})
