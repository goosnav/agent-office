import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { exportCompanyTemplate, importCompanyTemplate } from '../src/core/companyTemplate'
import {
  checkOrganization,
  configureSupervision,
  retireReporting,
  supervisor,
} from '../src/core/organization'
import { rankOf } from '../src/core/ranks'
import { validateSnapshot } from '../src/core/restore'
import { analysts, person } from '../src/core/team'
import { type Command, CommandSchema, type Company } from '../src/core/types'

const owner = 'E-01',
  director = 'E-101',
  lead = 'E-102',
  clerk = 'E-103',
  assistant = 'E-104'
function send(c: Company | undefined, command: Command) {
  return commit(
    c,
    'office',
    CommandSchema.parse(command),
    Date.UTC(2026, 11, 30) + (c?.revision ?? 0),
    randomUUID(),
  )
}
function office() {
  return send(undefined, {
    type: 'create',
    name: 'Depot',
    owner: 'Adam',
    positions: 16,
    zone: 'UTC',
    people: [...analysts, ...analysts].map((p, i) => ({ ...p, rank: i < 3 ? 'manager' : 'specialist' })),
  })
}
function assign(id: string, manager: string, staffing = false) {
  return { type: 'supervision', id, manager, staffing } as const
}
function branch() {
  let c = send(office(), assign(director, owner, true))
  c = send(c, assign(lead, director, true))
  c = send(c, assign(clerk, lead))
  return send(c, assign(assistant, clerk))
}

test('Legacy teams report to the CEO. Only explicit grants reach an AI employee by ID.', () => {
  const start = office()
  assert.equal(supervisor(start, owner), '')
  assert.equal(supervisor(start, clerk), owner)
  assert.equal(person(start, clerk).name, person(start, director).name)
  const c = send(start, assign(clerk, director, true))
  assert.equal(supervisor(c, clerk), director)
  assert.equal(supervisor(c, director), owner)
  assert.deepEqual(c.staffing, [clerk])
  assert.equal(c.events.at(-1)?.actor, owner)
  assert.deepEqual(c.turns, [])
  assert.deepEqual(c.employees, start.employees)
  assert.deepEqual(validateSnapshot(c, randomUUID()).reporting, c.reporting)
  const revoked = send(c, assign(clerk, owner))
  assert.deepEqual(revoked.staffing, [])
  assert.equal(supervisor(revoked, clerk), owner)
})

test('Invalid edits never grant permission. Restore rejects stale links, cycles and invalid grants.', () => {
  const c = branch()
  const before = structuredClone(c)
  for (const x of [
    assign(owner, director),
    assign(owner, '', true),
    assign(assistant, '', true),
    assign(clerk, clerk, true),
    assign(director, assistant),
    assign('E-999', owner),
    assign(assistant, 'E-999'),
  ]) {
    assert.throws(() => configureSupervision(c, x))
    assert.deepEqual(c, before)
  }
  const cases: Partial<Company>[] = [
    { reporting: { [owner]: lead } },
    { reporting: { [clerk]: clerk } },
    { reporting: { [clerk]: director, [lead]: clerk, [director]: lead } },
    { reporting: { [lead]: 'E-999' } },
    { reporting: { 'E-999': lead } },
    { staffing: [lead, lead] },
    { staffing: [owner] },
    { staffing: ['E-999'] },
  ]
  for (const change of cases) {
    const malformed = { ...c, ...change }
    assert.throws(() => checkOrganization(malformed))
    assert.throws(() => validateSnapshot(malformed, randomUUID()))
  }
})

test('Promotion of a descendant breaks its old link. The human stays protected and can return.', () => {
  let c = send(branch(), { type: 'transfer', id: clerk, swap: false })
  assert.equal(supervisor(c, clerk), '')
  assert.equal(supervisor(c, owner), clerk)
  assert.equal(supervisor(c, director), clerk)
  assert.equal(supervisor(c, lead), director)
  assert.equal(supervisor(c, assistant), clerk)
  assert(!c.staffing?.includes(clerk))
  c = send(c, assign(clerk, '', true))
  c = send(c, assign(owner, lead))
  assert(c.staffing?.includes(clerk))
  assert.equal(supervisor(c, owner), lead)
  for (const id of [owner, clerk]) {
    assert.throws(() => retireReporting(c, id))
    assert.throws(() => send(c, { type: 'retire', id }))
  }
  const restored = send(c, { type: 'transfer', id: owner, swap: false })
  assert.equal(supervisor(restored, owner), '')
  assert.equal(supervisor(restored, clerk), owner)
  assert.equal(supervisor(restored, lead), director)
  assert.equal(rankOf(restored, clerk), 'manager')
  assert(restored.staffing?.includes(clerk))
  checkOrganization(restored)
})

test('CEO authority follows the role while an independent executive keeps their rank', () => {
  let c = send(branch(), { ...assign(director, owner, true), rank: 'executive' })
  c = send(c, { ...assign(assistant, clerk), rank: 'operator' })
  c = send(c, { type: 'transfer', id: assistant, swap: false })
  c = send(c, { ...assign(assistant, '', true), rank: 'executive' })
  assert.equal(rankOf(c, assistant), 'executive')
  assert(c.staffing?.includes(assistant))

  // Older snapshots can explicitly link a report to the CEO instead of using the default.
  const explicit = validateSnapshot(
    { ...c, reporting: { ...c.reporting, [director]: assistant } },
    randomUUID(),
  )
  const { people } = importCompanyTemplate(exportCompanyTemplate(explicit))
  const fresh = send(undefined, {
    type: 'create',
    name: 'Copy',
    owner: 'Adam',
    positions: 16,
    zone: 'UTC',
    people,
  })
  assert.equal(rankOf(fresh, director), 'executive')
  assert.equal(rankOf(fresh, assistant), 'operator')
  assert.equal(supervisor(fresh, director), owner)
  assert.equal(supervisor(fresh, lead), director)

  c = send(c, { type: 'transfer', id: director, swap: true })
  assert.equal(rankOf(c, assistant), 'operator')
  assert(!c.staffing?.includes(assistant))
  assert.throws(() => send(c, assign(clerk, assistant)))
  c = send(c, { type: 'transfer', id: owner, swap: false })
  assert.equal(rankOf(c, director), 'executive')
  assert(c.staffing?.includes(director))
  validateSnapshot(c, randomUUID())
})

test('A legacy manager keeps their rank after their reports follow the new CEO', () => {
  const start = branch()
  delete person(start, clerk).rank
  assert.equal(rankOf(start, clerk), 'manager')
  const promoted = send(start, { type: 'transfer', id: clerk, swap: false })
  const restored = send(promoted, { type: 'transfer', id: owner, swap: false })
  assert.equal(supervisor(restored, assistant), owner)
  assert.equal(rankOf(restored, clerk), 'manager')
})

test('Retirement moves direct reports up one level, drops the grant and preserves indirect reports.', () => {
  const c = send(branch(), { type: 'retire', id: lead })
  assert.deepEqual(c.staffing, [director])
  assert.equal(supervisor(c, clerk), director)
  assert.equal(supervisor(c, assistant), clerk)
  assert.throws(() => send(c, assign(assistant, lead)))
  assert.throws(() => checkOrganization({ ...c, staffing: [lead] }))
  assert.throws(() => checkOrganization({ ...c, reporting: { [lead]: director } }))
  const next = send(c, { type: 'retire', id: director })
  assert.equal(supervisor(next, clerk), owner)
  assert.deepEqual(next.staffing, [])
  assert.deepEqual(validateSnapshot(next, randomUUID()).reporting, next.reporting)
})

test('Opening a working ZIP keeps supervision but requires a fresh staffing grant', () => {
  const snapshot = branch()
  const at = snapshot.events[snapshot.events.length - 1].at + 1
  const opened = commit(undefined, 'copy', { type: 'importCompany', snapshot, files: {} }, at, randomUUID())
  assert.deepEqual(opened.reporting, snapshot.reporting)
  assert.deepEqual(opened.staffing, [])
  const history = commit(undefined, 'history', { type: 'restore', snapshot }, at, randomUUID())
  assert.deepEqual(history.staffing, snapshot.staffing)
  assert.throws(() => commit(history, history.id, assign(clerk, director, true), at + 1, randomUUID()))
})
