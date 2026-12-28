import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { sample } from '../src/core/inventory'
import { supervisor } from '../src/core/organization'
import { type Rank, rankOf, reportLimit, teamSize } from '../src/core/ranks'
import { validateSnapshot } from '../src/core/restore'
import { enactStaffing, staffChoices } from '../src/core/staffing'
import { analysts, person } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const owner = 'E-01',
  lead = 'E-101',
  worker = 'E-102',
  reviewer = 'E-103',
  subject = 'E-104'
const model = `fixture@${'c'.repeat(64)}`
const reports = (id: string, manager: string, rank: Rank, staffing = false) =>
  ({ type: 'supervision', id, manager, rank, staffing }) as const

// Even a caller that skips polling and goes straight to enactment must not
// be able to apply a previously authorized proposal after the facts change.
function assertFenced(c: Company) {
  const a = c.approvals?.[0]
  assert(a?.staffing)
  const before = structuredClone(c)
  assert.throws(() => enactStaffing(c, a, Date.now()))
  assert.deepEqual(c, before)
}

// Use the actual PRL file, dispatch and approval queues. Only model text is synthetic.
function office(t: TestContext, level: 'manager' | 'executive' = 'manager') {
  const home = mkdtempSync(join(tmpdir(), 'ao-ranks-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const send = (command: Command) =>
    store.apply({ company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID() })
      .snapshot
  const employee = (name: string, rank: Rank, title: string) => ({
    ...analysts[0],
    name,
    model,
    roles: [title],
    rank,
  })
  send({
    type: 'create',
    owner: 'John',
    name: 'Studio',
    positions: 32,
    zone: 'UTC',
    model,
    people: [
      employee('Henry', level, 'Production manager'),
      employee('James', 'operator', 'Assistant'),
      employee('Andrew', 'specialist', 'Staffing reviewer'),
      employee('Frank', 'specialist', 'Coordinator'),
    ],
  })
  send({ type: 'budget', daily: 400000, reserve: 40000, burst: 32768, hours: 8, managerHires: 3 })
  send(reports(lead, owner, level, true))
  send(reports(worker, lead, 'operator'))
  send(reports(subject, lead, 'specialist'))
  send({
    type: 'management',
    manager: lead,
    enabled: true,
    objective: 'Review staffing needs for productions.',
  })
  writeFileSync(
    join(home, 'company-001', 'PRL.csv'),
    `Action,Target,UpToUSD,Approvers\nhire,*,,${reviewer}\ndismiss,*,,${reviewer}\n`,
  )
  function run(type: 'claim' | 'dispatch' | 'answer', id: string, output: string) {
    const lease = randomUUID()
    store.step(company, { type, id, lease })
    return store.step(company, { type: 'finish', lease, output, inputTokens: 150, outputTokens: 28 })
  }
  return {
    send,
    current,
    add(count: number, manager = lead) {
      const before = current().employees.length
      const people = Array.from({ length: count }, (_, i) =>
        employee(`Ben ${before + i}`, 'operator', 'Assistant'),
      )
      const hired = send({ type: 'hire', people }).employees.slice(before)
      for (const p of hired) send(reports(p.id, manager, 'operator'))
      return hired.map((p) => p.id)
    },
    propose(action: 'hire' | 'dismiss', recipient: string) {
      const work = send({ type: 'task', owner: worker, brief: 'Review production coverage.' }).jobs.at(-1)
      assert(work)
      const d = run('claim', work.id, 'Weekend coverage needs review.').dispatches?.at(-1)
      assert(d && d.employee === lead && d.work === work.id)
      return run(
        'dispatch',
        d.id,
        JSON.stringify({ action, recipient, body: 'Adjust coverage for the next production.' }),
      )
    },
    approve() {
      const a = current().approvals?.[0]
      assert(a?.state === 'pending' && a.approvers[0].id === reviewer && a.approvers[0].question)
      const c = run(
        'answer',
        a.approvers[0].question,
        JSON.stringify({ decision: 'approve', reason: 'Coverage reviewed.' }),
      )
      assert.equal(c.approvals?.[0].state, 'pending')
      assert.equal(c.turns.at(-1)?.status, 'verified')
    },
    restart() {
      store.close()
      store = new Store(home)
    },
    poll() {
      return new Scheduler(store).approvals.poll(current())
    },
  }
}

test('Rank, title and staffing permission are independent. A manager cannot act against a peer.', (t) => {
  const f = office(t)
  const c = f.send(reports(subject, lead, 'manager'))
  assert.equal(rankOf(c, subject), 'manager')
  assert.equal(supervisor(c, subject), lead)
  assert.deepEqual(staffChoices(c, subject), { hire: [], dismiss: [] })
  const choices = staffChoices(c, lead)
  assert(choices.dismiss.includes(worker))
  assert(!choices.dismiss.includes(subject))
  assert(!choices.hire.includes('operations-manager'))
  assert(choices.hire.includes('assistant'))
  assert.throws(() => f.send(reports(subject, lead, 'executive')))
  assert.throws(() => f.send(reports(lead, owner, 'operator')))
  for (const rank of ['operator', 'specialist'] as const) {
    assert.throws(() => f.send(reports(worker, lead, rank, true)))
    const added = f
      .send({
        type: 'hire',
        people: [{ ...analysts[0], name: 'Sam', roles: ['Executive director'], model, rank }],
      })
      .employees.at(-1)
    assert(added)
    assert.equal(rankOf(f.current(), added.id), rank)
    assert.throws(() => f.send(reports(worker, added.id, 'operator')))
    assert.throws(() => f.send({ type: 'supervision', id: added.id, manager: owner, staffing: true }))
    assert.throws(() => validateSnapshot({ ...f.current(), staffing: [lead, added.id] }))
  }
  const denied = f.propose('dismiss', subject)
  assert.equal(denied.dispatches?.at(-1)?.state, 'failed')
  assert(!denied.approvals?.length)
  assert(person(denied, subject))
})

test('Transferring the CEO role does not let an operator supervise the human owner', (t) => {
  const f = office(t)
  f.send(reports(subject, lead, 'manager'))
  f.send({ type: 'transfer', id: lead, swap: false })
  const reportTo = (manager: string) =>
    ({ type: 'supervision', id: owner, manager, staffing: false }) as const
  const c = f.send(reportTo(subject))
  assert.equal(supervisor(c, owner), subject)
  assert.throws(() => f.send(reportTo(worker)))
  assert.throws(() => validateSnapshot({ ...c, reporting: { ...c.reporting, [owner]: worker } }))
  assert.equal(supervisor(f.current(), owner), subject)
})

test('A voted dismissal cannot archive a newly promoted executive or a newly assigned workflow owner', (t) => {
  for (const change of ['promotion', 'workflow']) {
    const f = office(t, 'executive')
    f.send(reports(subject, lead, 'manager'))
    f.propose('dismiss', subject)
    f.approve()
    if (change === 'promotion') f.send(reports(subject, lead, 'executive'))
    else
      f.send({
        type: 'publish',
        owner: subject,
        reviewer: worker,
        title: 'Weekly supplies',
        csv: sample,
        target: 12,
        time: '09:00',
        weekdays: true,
      })
    f.restart()
    assertFenced(f.current())
    const c = f.poll()
    assert.equal(c.approvals?.[0].state, 'canceled', change)
    assert.equal(supervisor(c, subject), lead)
    assert(!staffChoices(c, lead).dismiss.includes(subject))
    assert.equal(f.poll().revision, c.revision)
    validateSnapshot(c)
    if (change === 'promotion') {
      assert.equal(rankOf(c, subject), 'executive')
      const retired = f.send({ type: 'retire', id: subject })
      assert(retired.employees.find((e) => e.id === subject)?.archived)
    }
  }
})

test('A manager hire requires executive authority at enactment and grants no staffing permission', (t) => {
  for (const demote of [true, false]) {
    const f = office(t, 'executive')
    const before = f.propose('hire', 'operations-manager')
    f.approve()
    if (demote) assertFenced(f.send(reports(lead, owner, 'manager', true)))
    const c = f.poll()
    assert.equal(c.approvals?.[0].state, demote ? 'canceled' : 'approved')
    assert.equal(c.employees.length, before.employees.length + Number(!demote))
    if (!demote) {
      const hired = c.employees.at(-1)
      assert(hired)
      assert.equal(rankOf(c, hired.id), 'manager')
      assert.equal(supervisor(c, hired.id), lead)
      assert(!c.staffing?.includes(hired.id))
    }
    validateSnapshot(c)
  }
})

test('A manual assignment can fill the last place after approval and exceed the cap. The pending AI hire must then stop.', (t) => {
  for (const level of ['manager', 'executive'] as const) {
    const f = office(t, level)
    const limit = reportLimit[level]
    assert.equal(limit, level === 'manager' ? 7 : 12)
    f.add(limit - 1 - teamSize(f.current(), lead))
    const [reserve, extra, another] = f.add(3, owner)
    const before = f.propose('hire', 'assistant')
    f.approve()
    assertFenced(f.send(reports(reserve, lead, 'operator')))
    assert.equal(teamSize(f.current(), lead), limit)
    const c = f.poll()
    assert.equal(c.approvals?.[0].state, 'canceled')
    assert.equal(c.employees.length, before.employees.length)
    assert.deepEqual(staffChoices(c, lead).hire, [])
    f.send(reports(extra, lead, 'operator'))
    const over = f.send(reports(another, lead, 'operator'))
    assert.equal(teamSize(over, lead), limit + 2)
    const choices = staffChoices(over, lead)
    assert.deepEqual(choices.hire, [])
    assert(choices.dismiss.includes(extra))
    validateSnapshot(over)
  }
})

test('Two AI hires cannot reserve the same last direct report place', (t) => {
  const f = office(t)
  f.add(4)
  assert.equal(teamSize(f.current(), lead), 6)
  const before = f.propose('hire', 'assistant')
  assert.equal(before.approvals?.[0].state, 'pending')
  assert.deepEqual(staffChoices(before, lead).hire, [])
  const duplicate = f.propose('hire', 'reviewer')
  assert.equal(duplicate.approvals?.length, 1)
  f.approve()
  const c = f.poll()
  assert.equal(c.approvals?.[0].state, 'approved')
  assert.equal(teamSize(c, lead), 7)
  assert.equal(c.employees.length, before.employees.length + 1)
  validateSnapshot(c)
})

test('Dismissing a manager cannot move their reports past the executive cap after a vote', (t) => {
  const f = office(t, 'executive')
  f.send(reports(subject, lead, 'manager'))
  f.add(9)
  const team = f.add(2, subject)
  assert.equal(teamSize(f.current(), lead), 11)
  f.propose('dismiss', subject)
  f.approve()
  f.add(1)
  assertFenced(f.current())
  const c = f.poll()
  assert.equal(c.approvals?.[0].state, 'canceled')
  assert.equal(teamSize(c, lead), 12)
  assert.equal(supervisor(c, subject), lead)
  for (const id of team) assert.equal(supervisor(c, id), subject)
  validateSnapshot(c)
})
