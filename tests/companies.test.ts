import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { budgetState } from '../src/core/budget'
import { sample } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const create = { type: 'create', name: 'Same name', owner: 'Adam', positions: 16, zone: 'UTC' } as const
const assignment = {
  type: 'assign',
  owner: 'E-101',
  reviewer: 'E-102',
  title: 'Stock',
  csv: sample,
  target: 12,
} as const
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office desks — '))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  function send(company: string, command: Command) {
    const expected = store.list().find((x) => x.id === company)?.revision ?? 0
    return store.apply({ company, command, expected, request: randomUUID() }).snapshot
  }
  return {
    root,
    send,
    get store() {
      return store
    },
    reopen() {
      store.close()
      store = new Store(root)
    },
  }
}
test('Identical companies, names and desks keep separate prompt edits across restarts, replay and rename', (t) => {
  const f = fixture(t)
  const ids = [randomUUID(), randomUUID(), randomUUID()]
  const example = randomUUID()
  f.send(example, { type: 'example' })
  assert.deepEqual(f.store.workspace(example), {})
  for (const [i, id] of ids.entries()) {
    const request = { company: id, request: randomUUID(), expected: 0, command: create }
    f.store.apply(request)
    assert(f.store.apply(request).replay)
    f.send(id, { type: 'hire', people: analysts })
    const folder = join(f.root, `company-00${i + 1}`)
    assert.deepEqual(f.store.workspace(id), { path: folder })
    assert.equal(readFileSync(join(folder, '.company-id'), 'utf8').trim(), id)
    writeFileSync(join(folder, 'desks', 'E-101', 'job.md'), `Hello from ${id}`)
    assert.equal(f.store.context(id, 'E-102', 'writing'), '')
  }
  f.send(ids[1], { type: 'rename', name: 'Renamed' })
  const backup = randomUUID()
  f.send(backup, { type: 'restore', snapshot: f.store.get(ids[1]) })
  f.reopen()
  const labels = new Map(f.store.list().map((c) => [c.id, c.folder]))
  assert.deepEqual(
    ids.map((id) => labels.get(id)),
    ['company-001', 'company-002', 'company-003'],
  )
  assert.equal(labels.get(example), undefined)
  assert.equal(labels.get(backup), undefined)
  assert.deepEqual(f.store.workspace(backup), {})
  assert(!existsSync(join(f.root, 'company-004')))
  for (const id of ids) {
    const text = f.store.context(id, 'E-101', 'writing')
    for (const other of ids) assert.equal(text.includes(other), other === id)
  }
  const third = join(f.root, 'company-003')
  renameSync(third, `${third}-offline`)
  f.reopen()
  assert(f.store.workspace(ids[2]).error)
  assert.throws(() => f.store.context(ids[2], 'E-101', 'inventory'))
  const next = randomUUID()
  f.send(next, create)
  assert.equal(f.store.workspace(next).path, join(f.root, 'company-004'))
})
test('The owner can edit copies, a missing projection recovers, and mismatched roots stay closed', (t) => {
  const f = fixture(t)
  const id = randomUUID()
  f.send(id, create)
  f.send(id, { type: 'hire', people: analysts })
  f.send(id, assignment)
  f.store.step(id, { type: 'claim', id: 'W-1', lease: 'a' })
  const folder = f.store.workspace(id).path
  assert(folder)
  const file = join(folder, 'desks', 'E-101', 'files', 'F-2-stock.csv')
  writeFileSync(join(folder, '.company-id'), randomUUID())
  const c = f.store.step(id, { type: 'finish', lease: 'a' })
  assert.equal(c.jobs[0].stage, 'review')
  assert(f.store.workspace(id).error)
  assert(!existsSync(file))
  writeFileSync(join(folder, '.company-id'), `${id}\n`)
  f.reopen()
  assert.equal(readFileSync(file, 'utf8'), c.files[1].body)
  writeFileSync(file, 'local draft')
  f.reopen()
  assert.equal(readFileSync(file, 'utf8'), 'local draft')
  assert.equal(f.store.get(id).files[1].body, c.files[1].body)
  assert.equal(f.store.get(id).turns.length, 1)
})
test('Long hiring lists and historical journal whitespace round trip exactly on restart', (t) => {
  const f = fixture(t)
  const id = randomUUID()
  f.send(id, create)
  const people = Array.from({ length: 7 }, (_, i) => ({
    ...analysts[0],
    name: `Adam ${'X'.repeat(i === 0 ? 158 : 160)}`,
  }))
  const c = f.send(id, { type: 'hire', people })
  assert.equal(c.events[1].description, 'Hired 7 employees')
  f.store.close()
  // The former 1,000-character cutoff could land on a space between two names.
  c.events[1].description =
    'Hired ' +
    people
      .map((p) => p.name)
      .join(', ')
      .slice(0, 1000)
  assert(c.events[1].description.endsWith(', '))
  const db = new DatabaseSync(join(f.root, `${id}.sqlite`))
  try {
    db.prepare('UPDATE state SET snapshot=? WHERE k=1').run(JSON.stringify(c))
    db.prepare('UPDATE events SET body=? WHERE seq=2').run(JSON.stringify(c.events[1]))
  } finally {
    db.close()
  }
  f.reopen()
  assert.deepEqual(f.store.get(id).events, c.events)
})
test('An existing live DB without the folder mapping upgrades once and keeps all earlier evidence', (t) => {
  const f = fixture(t),
    id = randomUUID()
  f.send(id, create)
  f.send(id, { type: 'hire', people: analysts })
  const c = f.send(id, assignment)
  f.store.close()
  const db = new DatabaseSync(join(f.root, `${id}.sqlite`))
  db.exec('DROP TABLE desk_root')
  db.close()
  f.reopen()
  const path = f.store.workspace(id).path
  assert(path)
  assert.equal(path, join(f.root, 'company-002'))
  assert.equal(readFileSync(join(path, 'desks', 'E-01', 'files', 'F-1-inventory.csv'), 'utf8'), sample)
  assert.equal(c.revision, f.store.get(id).revision)
  f.reopen()
  assert.equal(f.store.workspace(id).path, path)
})
test('A linked employee prompt allows only a local model list check and consumes no tokens', async (t) => {
  const f = fixture(t),
    id = randomUUID(),
    model = 'local@synthetic'
  f.send(id, create)
  f.send(id, { type: 'bind', model, enabled: true })
  f.send(id, { type: 'background', value: true })
  f.send(id, { type: 'hire', people: analysts.map((e) => ({ ...e, model })) })
  const folder = f.store.workspace(id).path
  assert(folder)
  const path = join(folder, 'desks', 'E-101', 'job.md')
  rmSync(path)
  symlinkSync(join(folder, 'desks', 'E-102', 'job.md'), path)
  f.send(id, assignment)
  const calls: Request[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(new Request(url, options))
    return Response.json({ models: [{ name: 'local', digest: 'synthetic', size: 15_000_000 }] })
  })
  await new Scheduler(f.store).tick()
  const c = f.store.get(id)
  assert.deepEqual(
    calls.map((r) => [r.method, r.url, r.body, [...r.headers]]),
    [['GET', 'http://127.0.0.1:11434/api/tags', null, []]],
  )
  assert.equal(c.jobs[0].stage, 'blocked')
  assert.match(c.jobs[0].reason, /job.md/)
  const state = budgetState(c, Date.now())
  assert.equal(state.pending, 0)
  assert.equal(state.spent, 0)
  assert.equal(c.turns.length, 1)
  assert.equal(c.turns[0].input, 0)
  assert.equal(c.turns[0].output, 0)
})
