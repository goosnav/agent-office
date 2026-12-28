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
import { rankOf, teamAllowance } from '../src/core/ranks'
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

test('Moving, retiring or promoting the last legacy report preserves the supervisor’s rank', () => {
  const initial = branch()
  delete person(initial, clerk).rank
  const original = structuredClone(initial)
  for (const command of [
    assign(assistant, owner),
    { type: 'retire', id: assistant },
    { type: 'transfer', id: assistant, swap: false },
  ] as const) {
    const c = send(initial, command)
    assert.equal(rankOf(c, clerk), 'manager')
    assert.equal(person(c, clerk).rank, 'manager')
    assert(!c.staffing?.includes(clerk))
    validateSnapshot(c)
  }
  assert.deepEqual(initial, original)
})

test('Moving a whole branch keeps grants and profile revisions, but refuses a cycle', () => {
  const start = branch()
  const moved = send(start, assign(lead, owner, true))
  assert.equal(supervisor(moved, lead), owner)
  assert.equal(supervisor(moved, clerk), lead)
  assert.equal(supervisor(moved, assistant), clerk)
  assert.deepEqual(moved.staffing, start.staffing)
  assert.deepEqual(moved.employees, start.employees)
  assert.throws(() => send(moved, assign(lead, clerk, true)), /one of their reports/)
  validateSnapshot(moved)
})

const testModel = `local-test@${'a'.repeat(64)}`
const unavailable = `missing@${'b'.repeat(64)}`

test('Model and supervision changes apply together, advancing the employee profile only once', () => {
  const start = send(branch(), { type: 'bind', model: testModel, enabled: true })
  const before = structuredClone(start)
  const changes = { ...assign(assistant, owner, true), model: testModel, rank: 'executive' } as const
  assert.throws(() => send(start, { ...changes, model: unavailable }), /Model unavailable/)
  assert.throws(() => send(start, { ...assign(owner, ''), model: testModel }), /Model unavailable/)
  assert.throws(() => send(start, { ...changes, manager: clerk }), /Executives report/)
  assert.deepEqual(start, before)
  const c = send(start, changes)
  assert.equal(rankOf(c, assistant), 'executive')
  assert.equal(person(c, assistant).model, testModel)
  assert.equal(person(c, assistant).revision, person(start, assistant).revision + 1)
  assert.equal(supervisor(c, assistant), owner)
  assert(c.staffing?.includes(assistant))
  assert.equal(c.turns.length, 0)
  const reset = send(c, { ...assign(assistant, owner, true), model: 'Local rules' })
  assert.equal(person(reset, assistant).revision, person(c, assistant).revision + 1)
  assert.equal(person(reset, assistant).model, 'Local rules')
  assert.equal(rankOf(reset, assistant), 'executive')
  validateSnapshot(reset)
})

test('Manage edits profile, model and delegated authority atomically and rejects hidden grants', () => {
  const start = send(branch(), { type: 'bind', model: testModel, enabled: true })
  const before = structuredClone(start)
  const edit = {
    type: 'edit',
    id: assistant,
    ...analysts[0],
    name: 'Alice',
    model: testModel,
    supervision: { manager: director, rank: 'manager', staffing: true },
  } as const
  assert.throws(() => send(start, { ...edit, model: unavailable }), /Model unavailable/)
  assert.throws(() => send(start, { ...edit, roles: ['CEO'] }), /Transfer CEO/)
  assert.throws(() => send(start, { ...edit, supervision: { ...edit.supervision, rank: 'operator' } }))
  assert.throws(() =>
    send(start, { ...edit, id: director, supervision: { ...edit.supervision, manager: clerk } }),
  )
  assert(!CommandSchema.safeParse({ ...edit, supervision: { ...edit.supervision, id: director } }).success)
  assert.deepEqual(start, before)
  const c = send(start, edit)
  const personAfter = person(c, assistant)
  assert.equal(personAfter.name, 'Alice')
  assert.equal(personAfter.model, testModel)
  assert.equal(personAfter.revision, person(start, assistant).revision + 1)
  assert.equal(supervisor(c, assistant), director)
  assert.equal(rankOf(c, assistant), 'manager')
  assert(c.staffing?.includes(assistant))
  const downgraded = send(c, { ...edit, supervision: { manager: lead, rank: 'specialist', staffing: false } })
  assert(!downgraded.staffing?.includes(assistant))
  assert.equal(supervisor(downgraded, assistant), lead)
  assert.equal(downgraded.turns.length, 0)
  validateSnapshot(downgraded)
})

test('A specialist may accept a company objective, while team objectives require supervisors', () => {
  const start = send(branch(), { type: 'bind', model: testModel, enabled: true })
  const operator = send(start, { ...assign(assistant, clerk), rank: 'operator', model: testModel })
  const policy = {
    type: 'management',
    enabled: true,
    objective: 'Review outcomes',
    manager: assistant,
  } as const
  assert.throws(() => send(operator, policy), /specialist, manager or executive/)
  const specialist = send(operator, { ...assign(assistant, clerk), rank: 'specialist' })
  assert.throws(() => send(specialist, { ...policy, scope: 'team' }), /manager or executive/)
  const reviewed = send(specialist, policy)
  const manager = send(reviewed, { ...assign(assistant, clerk), rank: 'manager' })
  const team = send(manager, { ...policy, scope: 'team' })
  assert.equal(team.management?.at(-1)?.scope, 'team')
  assert(!team.staffing?.includes(assistant))
  validateSnapshot(team)
})

test('Explicit owner staffing choices apply only to eligible setup and hire requests', () => {
  const leadProfile = { ...analysts[0], rank: 'manager' as const }
  const start = send(undefined, {
    type: 'create',
    name: 'Store',
    owner: 'Adam',
    positions: 16,
    zone: 'UTC',
    people: [{ ...leadProfile, staffing: true }, leadProfile],
  })
  assert.deepEqual(start.staffing, [director])
  const added = send(start, {
    type: 'hire',
    people: [
      { ...leadProfile, rank: 'executive', staffing: true },
      { ...leadProfile, staffing: false },
    ],
  })
  assert.deepEqual(added.staffing, [director, clerk])
  assert(!added.employees.some((e) => Object.hasOwn(e, 'staffing')))
  assert.throws(() => send(start, { type: 'hire', people: [{ ...analysts[0], staffing: true }] }))
  assert.throws(() =>
    send(start, { type: 'hire', people: [{ ...leadProfile, rank: 'operator', staffing: true }] }),
  )
  assert(!exportCompanyTemplate(added).includes('"staffing"'))
  validateSnapshot(added)
})

test('Chat staffing requests reserve a slot only for their manager and only while pending', () => {
  const c = branch()
  c.turns.push({
    work: 'M-1',
    employee: director,
    lease: 'a',
    model: testModel,
    status: 'verified',
    started: 1,
    staffing: { action: 'hire', target: 'assistant', body: 'Help with inventory.', profile: 1 },
  })
  c.approvals = [
    {
      id: 'A-1',
      staffing: 'S-a',
      target: 'hire',
      action: 'task',
      subject: 'Hire assistant',
      body: 'Help with inventory.',
      binding: 'b'.repeat(64),
      approvers: [{ id: owner, revision: 1 }],
      state: 'pending',
      at: 2,
      updated: 2,
    },
  ]
  assert.equal(teamAllowance(c, director).pending, 1)
  assert.equal(teamAllowance(c, director, 'S-a').pending, 0)
  assert.equal(teamAllowance(c, lead).pending, 0)
  c.approvals[0].state = 'canceled'
  assert.equal(teamAllowance(c, director).pending, 0)
})
