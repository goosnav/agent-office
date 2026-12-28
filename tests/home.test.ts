import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { Store } from '../src/runner/store'
import { analysts, human } from '../src/core/team'
import { exportCompanyTemplate, importCompanyTemplate } from '../src/core/companyTemplate'
import { supervisor } from '../src/core/organization'
import type { Command } from '../src/core/types'

function office(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-home-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const start = () => ({
    command: { type: 'create', owner: 'Jason', name: 'Agency', zone: 'UTC', positions: 16 } as const,
    company: randomUUID(),
    request: randomUUID(),
    expected: 0,
  })
  const change = (id: string, command: Command) =>
    store.apply({ company: id, command, expected: store.get(id).revision, request: randomUUID() }).snapshot
  return {
    get db() {
      return store
    },
    start,
    change,
    root,
    reopen() {
      store.close()
      store = new Store(root)
    },
  }
}
test('Play survives a restart. Deletion retires just the selected database and workspace, including manual files.', (t) => {
  const h = office(t)
  const a = h.start(),
    b = h.start()
  h.db.apply(a)
  h.db.apply(b)
  h.change(a.company, { type: 'play' })
  h.change(b.company, { type: 'pause', value: true })
  const active = h.change(b.company, { type: 'play' })
  assert(active.background && !active.paused)
  h.reopen()
  assert.equal(h.db.list().filter((s) => s.background).length, 2)
  assert.throws(() => h.db.remove(b.company, 3), /Pause/)
  h.change(b.company, { type: 'pause', value: true })
  assert.throws(() => h.db.remove(b.company, 3), /changed/)
  const ws = join(h.root, 'company-002')
  const note = 'Local materials.'
  writeFileSync(join(ws, 'note.md'), note)
  writeFileSync(join(ws, '.company-id'), a.company)
  assert.throws(() => h.db.remove(b.company, 4), /mismatch/)
  writeFileSync(join(ws, '.company-id'), b.company)
  assert.equal(h.db.remove(b.company, 4), '')
  assert.equal(existsSync(ws), false)
  const trash = join(h.root, `.deleted-${b.company}-company-002`)
  assert(existsSync(join(trash, `${b.company}.sqlite`)))
  assert.equal(readFileSync(join(trash, 'company-002', 'note.md'), 'utf8'), note)
  assert.throws(() => h.db.apply(b), /no longer exists/)
  h.reopen()
  assert.throws(() => h.db.apply(b), /no longer exists/)
  assert.equal(h.db.list().length, 1)
  assert.equal(h.db.get(a.company).background, true)
  assert.equal(h.db.get(a.company).paused, false)
  const next = h.start()
  h.db.apply(next)
  assert.equal(h.db.list().find((c) => c.id === next.company)?.folder, 'company-003')
})

test('Legacy human office is released on disk reload, and a new supervisor in O01 survives a template round-trip', (t) => {
  const h = office(t)
  const start = h.start()
  const id = start.company
  const c = h.db.apply(start).snapshot
  h.db.close()
  human(c).station = 'O01'
  const db = new DatabaseSync(join(h.root, `${id}.sqlite`))
  db.prepare('UPDATE state SET snapshot=? WHERE k=1').run(JSON.stringify(c))
  db.close()
  h.reopen()
  assert.equal(human(h.db.get(id)).station, 'visitor')
  assert.equal(h.db.get(id).revision, 1)
  assert.throws(() => h.change(id, { type: 'move', id: 'E-01', station: 'O01' }))
  const hired = h.change(id, {
    type: 'hire',
    people: [analysts[0], { ...analysts[1], roles: ['Studio director'], rank: 'manager' }],
  })
  assert.equal(hired.employees[2].station, 'O01')
  const team = h.change(id, { type: 'supervision', id: 'E-101', manager: 'E-102', staffing: false })
  const { people } = importCompanyTemplate(exportCompanyTemplate(team))
  const next = h.start()
  const fresh = h.db.apply({ ...next, command: { ...next.command, people } }).snapshot
  assert.equal(supervisor(fresh, 'E-101'), 'E-102')
  assert.deepEqual(h.db.get(id).events.slice(0, 1), c.events)
})

test('Retry an interrupted deletion without replacing files in a previous archive', (t) => {
  const h = office(t)
  const input = h.start()
  h.db.apply(input)
  const id = input.company
  h.change(id, { type: 'pause', value: true })
  const archive = join(h.root, `.deleted-${id}-company-001`)
  mkdirSync(archive)
  mkdirSync(join(h.root, `.deleted-${randomUUID()}-company-000`))
  const note = join(archive, 'preserve.md')
  writeFileSync(note, 'Keep me')
  h.reopen()
  assert.throws(() => h.db.remove(id, 2), /existing deletion archive/)
  assert.equal(readFileSync(note, 'utf8'), 'Keep me')
  assert(h.db.get(id).paused)
  rmSync(note)
  h.reopen()
  assert.equal(h.db.remove(id, 2), '')
  assert(existsSync(join(archive, `${id}.sqlite`)))
  h.reopen()
  assert.equal(h.db.list().length, 0)
})
