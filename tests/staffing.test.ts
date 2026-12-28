import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { sample } from '../src/core/inventory'
import { supervisor } from '../src/core/organization'
import { validateSnapshot } from '../src/core/restore'
import { newEmployee, options, templates } from '../src/core/rosterTemplates'
import { staffChoices } from '../src/core/staffing'
import { analysts, person } from '../src/core/team'
import type { Command, Profile } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const owner = 'E-01',
  clerk = 'E-101',
  assistant = 'E-102',
  manager = 'E-103',
  reviewer = 'E-104'
const model = `fixture@${'a'.repeat(64)}`
const inventory = {
  type: 'assign',
  owner: clerk,
  reviewer: assistant,
  title: 'West cartons',
  csv: sample,
  target: 12,
} as const
const reports = (id: string, boss: string, staffing = false) =>
  ({ type: 'supervision', id, manager: boss, staffing }) as const

async function setup(t: TestContext, grant = true) {
  const home = mkdtempSync(join(tmpdir(), 'office-staff-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const send = (command: Command) =>
    store.apply({ company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID() })
      .snapshot
  send({ type: 'create', owner: 'Adam', positions: 16, name: 'West', zone: 'UTC' })
  send({ type: 'bind', model, enabled: true })
  send({ type: 'background', value: true })
  send({
    type: 'hire',
    people: [
      { ...analysts[0], rank: 'manager' },
      analysts[1],
      { ...analysts[1], model, name: 'Peter', roles: ['Manager'], rank: 'executive' },
      { ...analysts[0], model, name: 'David', roles: ['Staffing reviewer'] },
    ],
  })
  send(reports(manager, owner, grant))
  send(reports(clerk, manager, true))
  send(reports(assistant, clerk))
  send({
    type: 'management',
    manager,
    enabled: true,
    objective: 'Identify the staffing needed to summarize daily reports.',
  })
  send(inventory)
  let scheduler = new Scheduler(store)
  // Only local rules run in the scheduler. All model replies below are synthetic.
  await scheduler.tick()
  await scheduler.tick()
  const current = () => store.get(company)
  assert.equal(current().jobs[0].stage, 'complete')
  const root = join(home, 'company-001')
  const policy = (id: string) =>
    writeFileSync(join(root, 'PRL.csv'), `Action,Target,UpToUSD,Approvers\nhire,*,,${id}\ndismiss,*,,${id}\n`)
  policy(reviewer)
  function finish(type: 'dispatch' | 'answer', id: string, output: object) {
    const lease = randomUUID()
    store.step(company, { type, id, lease })
    return store.step(company, {
      type: 'finish',
      lease,
      output: JSON.stringify(output),
      inputTokens: 150,
      outputTokens: 26,
    })
  }
  return {
    current,
    restart() {
      store.close()
      store = new Store(home)
      scheduler = new Scheduler(store)
    },
    send,
    root,
    policy,
    propose: (action: 'hire' | 'dismiss', recipient: string) =>
      finish('dispatch', 'D-1', {
        action,
        recipient,
        body: 'Reorganize the team to summarize the two daily reports.',
      }),
    vote: (decision: 'approve' | 'reject') => {
      const question = current().approvals?.[0]?.approvers[0].question
      assert(question)
      return finish('answer', question, { decision, reason: 'Synthetic reviewer decision.' })
    },
    poll: () => scheduler.approvals.poll(current()),
  }
}

test('An independently approved hire creates one assistant and a real desk without new grants', async (t) => {
  const f = await setup(t)
  const pending = f.propose('hire', 'assistant')
  assert.equal(pending.approvals?.[0].state, 'pending')
  assert.equal(pending.approvals?.[0].staffing, 'D-1')
  assert.deepEqual(
    pending.approvals?.[0].approvers.map((a) => a.id),
    [reviewer],
  )
  const path = join(f.root, 'desks', 'E-105')
  assert(!existsSync(path))
  const reviewed = f.vote('approve')
  assert.equal(reviewed.employees.length, 5)
  const done = f.poll()
  assert.equal(done.approvals?.[0].state, 'approved')
  const employee = person(done, 'E-105')
  assert.deepEqual(employee.roles, ['Assistant'])
  assert.equal(employee.model, model)
  assert.equal(supervisor(done, employee.id), manager)
  assert.deepEqual(done.staffing, pending.staffing)
  assert(readFileSync(join(path, 'job.md'), 'utf8').includes(employee.name))
  assert(
    !readFileSync(join(path, 'tools.txt'), 'utf8')
      .split('\n')
      .some((line) => line && !line.startsWith('#')),
  )
  assert.equal(f.poll().revision, done.revision)
  validateSnapshot(done)
})

test('Independent review archives only an eligible direct AI report and moves their team up', async (t) => {
  const f = await setup(t)
  const before = f.propose('dismiss', clerk)
  assert.equal(before.approvals?.[0].state, 'pending')
  f.vote('approve')
  const c = f.poll()
  assert.equal(c.approvals?.[0].state, 'approved')
  assert.throws(() => person(c, clerk))
  assert(!c.staffing?.includes(clerk))
  assert.equal(supervisor(c, assistant), manager)
  assert.equal(person(c, owner).kind, 'human')
  assert.deepEqual(c.jobs, before.jobs)
  assert.deepEqual(c.files, before.files)
  assert(existsSync(join(f.root, 'desks', clerk, 'job.md')))
  validateSnapshot(c)
})

test('The manager cannot invent staffing authority or dismiss someone outside their immediate team', async (t) => {
  const denied = await setup(t, false)
  assert.deepEqual(staffChoices(denied.current(), manager), { hire: [], dismiss: [] })
  assert.equal(denied.propose('hire', 'assistant').dispatches?.[0].state, 'failed')
  assert(!denied.current().approvals?.length)
  const f = await setup(t)
  assert.deepEqual(staffChoices(f.current(), manager).dismiss, [clerk])
  assert.equal(f.propose('dismiss', assistant).dispatches?.[0].state, 'failed')
  assert(!f.current().approvals?.length)
})

test('The proposing manager and the subject are ineligible reviewers', async (t) => {
  for (const id of [manager, clerk]) {
    const f = await setup(t)
    f.policy(id)
    const c = f.propose('dismiss', clerk)
    assert.match(c.dispatches?.[0].staffingError ?? '', /independent/i)
    assert(!c.approvals?.length)
    assert(person(c, clerk))
  }
})

test('A rejection never hires, even with an eligible assistant and an open desk', async (t) => {
  const f = await setup(t)
  const initial = f.propose('hire', 'assistant')
  f.vote('reject')
  const rejected = f.poll()
  assert.equal(rejected.approvals?.[0].state, 'rejected')
  assert.deepEqual(rejected.employees, initial.employees)
  assert(!existsSync(join(f.root, 'desks', 'E-105')))
})

test('Reassigning a report, revoking authority, new duties or changed rules invalidate a pending dismissal', async (t) => {
  for (const change of ['manager', 'grant', 'work', 'rules']) {
    const f = await setup(t)
    f.propose('dismiss', clerk)
    f.vote('approve')
    if (change === 'manager') f.send(reports(clerk, owner))
    if (change === 'grant') f.send(reports(manager, owner))
    if (change === 'work') f.send(inventory)
    if (change === 'rules') f.policy('owner')
    const c = f.poll()
    assert.equal(c.approvals?.[0].state, 'canceled', change)
    assert(person(c, clerk))
    assert.equal(supervisor(c, assistant), clerk)
    assert.equal(f.poll().revision, c.revision)
  }
})

const limits = {
  type: 'budget',
  daily: 240000,
  reserve: 40000,
  burst: 32768,
  hours: 8,
  managerHires: 1,
} as const

test('All teams share the slot during review and after approval, even after retirement or a new day', async (t) => {
  const f = await setup(t)
  const initial = f.current()
  assert(staffChoices(initial, clerk).hire.includes('assistant'))
  const pending = f.propose('hire', 'assistant')
  assert.deepEqual(staffChoices(pending, clerk).hire, [])
  f.vote('approve')
  const approved = f.poll()
  assert.equal(approved.approvals?.[0].state, 'approved')
  const tomorrow = Date.now() + 86400000
  assert.deepEqual(staffChoices(approved, manager, tomorrow).hire, [])
  const retired = f.send({ type: 'retire', id: 'E-105' })
  assert.deepEqual(staffChoices(retired, clerk, tomorrow).hire, [])
  const increased = f.send({ ...limits, managerHires: 2 })
  assert(staffChoices(increased, manager).hire.includes('assistant'))
  validateSnapshot(increased)
})

test('A canceled staffing request releases capacity, tightening the limit after votes prevents execution', async (t) => {
  const f = await setup(t)
  f.propose('hire', 'assistant')
  f.vote('approve')
  f.send({ ...limits, managerHires: 0 })
  const blocked = f.poll()
  assert.equal(blocked.approvals?.[0].state, 'canceled')
  assert.match(blocked.approvals?.[0].reason ?? '', /hire limit/)
  assert(!existsSync(join(f.root, 'desks', 'E-105')))
  assert.deepEqual(staffChoices(blocked, manager).hire, [])
  assert(staffChoices(f.send(limits), manager).hire.includes('assistant'))
})

test('Hiring cannot use protected review tokens or exceed ordinary funding, even with an open desk', async (t) => {
  const f = await setup(t)
  const current = f.send({ ...limits, daily: 60000 })
  assert.deepEqual(staffChoices(current, manager).hire, [])
  assert.deepEqual(staffChoices(current, manager).dismiss, [clerk])
  assert.equal(f.propose('hire', 'assistant').dispatches?.[0].state, 'failed')
  assert(!f.current().approvals?.length)
})

test('An owner-set budget and prices still verify after a restart between review and execution', async (t) => {
  const f = await setup(t)
  f.send({ ...limits, apiRates: { input: 1.1, output: 4.9 } })
  f.propose('hire', 'assistant')
  f.vote('approve')
  f.restart()
  const result = f.poll()
  assert.equal(result.approvals?.[0].state, 'approved', result.approvals?.[0].reason)
  assert.equal(person(result, 'E-105').name, 'Ben')
  f.restart()
  assert.equal(f.poll().revision, result.revision)
  assert.deepEqual(staffChoices(f.current(), manager).hire, [])
})

test('automatic desk profiles stay general while specialist templates remain selectable', () => {
  const people: Profile[] = []
  for (let index = 0; index < 64; index++) people.push(newEmployee(people))
  const manager = newEmployee([], 'O01')
  assert.equal(manager.roles[0], 'Operations manager')
  for (const p of [...people, manager]) {
    assert.doesNotMatch(
      [p.roles[0], p.charter, p.personality].join(' '),
      /inventory|stock|shortage|warehouse|missing counts/i,
    )
  }
  assert(options.some((r) => r.roles[0] === 'Stock clerk'))
  const distributor = templates.find((t) => t.name === 'Small distributor')
  assert(
    distributor?.people.some((e) => e.roles[0] === 'Operations manager' && e.charter.includes('shortages')),
  )
})

for (const key of ['operations-manager', 'communications-writer']) {
  test(`an executive hiring ${key} gets a general role, independent of the distributor template`, async (t) => {
    const f = await setup(t)
    const review = f.propose('hire', key).approvals?.[0]
    assert.equal(review?.state, 'pending')
    f.vote('approve')
    const done = f.poll()
    const staff = person(done, 'E-105')
    assert.equal(staff.roles[0].toLowerCase().replace(' ', '-'), key)
    assert.doesNotMatch(
      `${staff.charter} ${staff.personality}`,
      /stock|inventory|shortage|missing counts|warehouse/i,
    )
    assert(review.body.includes(staff.charter))
    validateSnapshot(done)
  })
}

test('A team needs enough burst credit for general work before a manager can hire', async (t) => {
  const f = await setup(t)
  const writingOnly = f.send({ ...limits, burst: 8704 })
  assert.deepEqual(staffChoices(writingOnly, manager).hire, [])
  const funded = f.send({ ...limits, burst: 10240 })
  assert(staffChoices(funded, manager).hire.includes('assistant'))
})
