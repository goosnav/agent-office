import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { supervisor } from '../src/core/organization'
import { teamAllowance } from '../src/core/ranks'
import { validateSnapshot } from '../src/core/restore'
import { analysts, person } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Approvals } from '../src/runner/approvals'
import { Store } from '../src/runner/store'

const model = `fixture:1b@${'3'.repeat(64)}`
const owner = 'E-01'
const lead = 'E-101'
const worker = 'E-102'
const dismissal = '@dismiss E-102 Close the seasonal desk.'
const hire = '@hire assistant Cover the second shift.'

// Use the desktop store, PRL file and approval path. Only model output is scripted.
function office(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'ao-personnel-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  function send(command: Command) {
    return store.apply({ company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID() })
      .snapshot
  }
  send({
    type: 'create',
    owner: 'Jo',
    name: 'Warehouse',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      { ...analysts[0], model, station: 'O01', rank: 'manager', staffing: true },
      { ...analysts[1], model, station: 'O02', rank: 'operator', reportsTo: 'O01' },
    ],
  })
  const root = join(home, 'company-001')
  function policy(approver: string) {
    writeFileSync(
      join(root, 'PRL.csv'),
      `Action,Target,UpToUSD,Approvers\nhire,*,,${approver}\ndismiss,*,,${approver}\n`,
    )
  }
  policy('owner')
  function finish(type: 'answer' | 'claim', id: string | undefined, output: string) {
    assert(id)
    const lease = randomUUID()
    store.step(company, { type, lease, id })
    return store.step(company, { type: 'finish', lease, output, inputTokens: 310, outputTokens: 20 })
  }
  return {
    current,
    send,
    root,
    policy,
    finish,
    chat(output: string, recipient = lead) {
      const c = send({
        type: 'ask',
        recipient,
        body: 'Please review seasonal staffing and propose the change.',
      })
      return finish('answer', c.memos.at(-1)?.id, output)
    },
    vote(decision: 'approve' | 'reject' = 'approve') {
      new Approvals(store).decide(company, { id: 'A-1', decision })
      return current()
    },
    poll() {
      return new Approvals(store).poll(current())
    },
    restart() {
      store.close()
      store = new Store(home)
      return current()
    },
  }
}

test('Chat dismissal waits for the owner, survives restart and archives only the named direct report', (t) => {
  const f = office(t)
  const c = f.chat(dismissal)
  const turn = c.turns.at(-1)
  const review = c.approvals?.[0]
  assert(turn && review)
  assert.equal(c.management, undefined)
  assert(!c.dispatches?.length)
  assert.equal(turn.status, 'verified')
  assert.equal(turn.staffing?.target, worker)
  assert.equal(review.staffing, `S-${turn.lease}`)
  assert.equal(review.state, 'pending')
  assert.equal(review.target, 'dismiss')
  assert.match(review.body, /Close the seasonal desk/)
  assert.deepEqual(
    review.approvers.map((v) => v.id),
    [owner],
  )
  assert.equal(supervisor(c, worker), lead)
  assert.doesNotMatch(c.memos.at(-1)?.body ?? '', /@dismiss/)
  assert.equal(f.restart().approvals?.[0].state, 'pending')
  const done = f.vote()
  assert.equal(done.approvals?.[0].state, 'approved')
  assert.equal(done.employees.find((e) => e.id === worker)?.archived, true)
  assert(person(done, lead))
  assert(person(done, owner))
  assert(existsSync(join(f.root, 'desks', worker, 'job.md')))
  assert.throws(() => f.vote())
  assert.deepEqual(f.restart().employees, done.employees)
  validateSnapshot(f.current())
  assert.throws(() => validateSnapshot({ ...done, approvals: [] }))
})

for (const input of ['chat', 'owner task']) {
  test(`An approved ${input} hire creates one assistant and keeps the original grant private`, (t) => {
    const f = office(t)
    const proposed =
      input === 'chat'
        ? f.chat(hire)
        : f.finish(
            'claim',
            f.send({ type: 'task', owner: lead, brief: 'Request a new assistant.' }).jobs.at(-1)?.id,
            hire,
          )
    assert.equal(proposed.approvals?.[0].target, 'hire')
    assert.equal(teamAllowance(proposed, lead).pending, 1)
    assert.equal(proposed.employees.length, 3)
    const blocked = f.chat(hire)
    assert(blocked.turns.at(-1)?.staffing?.error)
    assert.equal(blocked.approvals?.length, 1)
    const done = f.vote()
    const e = person(done, 'E-103')
    assert.deepEqual(e.roles, ['Assistant'])
    assert.equal(supervisor(done, e.id), lead)
    assert.equal(e.model, model)
    assert.deepEqual(done.staffing, [lead])
    assert.equal(teamAllowance(done, lead).pending, 0)
    assert.equal(done.employees.length, 4)
    assert(existsSync(join(f.root, 'desks', e.id, 'job.md')))
    validateSnapshot(f.restart())
    assert.equal(f.poll().revision, done.revision)
  })
}

test('Denied workers, ungranted managers and even executives cannot use chat to exceed their authority', (t) => {
  const f = office(t)
  function denied(output: string, recipient = lead) {
    const c = f.chat(output, recipient)
    assert(c.turns.at(-1)?.staffing?.error)
    assert(!c.approvals?.length)
    assert(c.employees.every((e) => !e.archived))
  }
  denied(hire, worker)
  denied('@dismiss E-101 Remove my manager.', worker)
  f.send({ type: 'supervision', id: lead, manager: owner, staffing: false })
  denied(dismissal)
  f.send({ type: 'supervision', id: lead, manager: owner, rank: 'executive', staffing: true })
  f.send({ type: 'supervision', id: worker, manager: lead, rank: 'executive', staffing: false })
  denied(dismissal)
  denied('@dismiss E-01 Remove the owner.')
  validateSnapshot(f.restart())
})

test('The owner can refuse a chat request. A change to PRL, grant, reporting line or rank invalidates it.', (t) => {
  for (const change of ['reject', 'policy', 'grant', 'promotion', 'reassign', 'retire']) {
    const f = office(t)
    assert.equal(f.chat(dismissal).approvals?.[0].state, 'pending')
    if (change === 'reject') f.vote('reject')
    if (change === 'policy') f.policy('deny')
    if (change === 'grant') f.send({ type: 'supervision', id: lead, manager: owner, staffing: false })
    if (change === 'promotion')
      f.send({ type: 'supervision', id: worker, manager: lead, rank: 'manager', staffing: false })
    if (change === 'reassign') f.send({ type: 'supervision', id: worker, manager: owner, staffing: false })
    if (change === 'retire') f.send({ type: 'retire', id: lead })
    assert.throws(() => f.vote(), change)
    const c = f.poll()
    assert.equal(c.approvals?.[0].state, change === 'reject' ? 'rejected' : 'canceled', change)
    assert(person(c, worker))
    validateSnapshot(f.restart())
  }
})

test('A manager cannot turn an employee-initiated task into a staffing review', (t) => {
  const f = office(t)
  const started = f.chat('I will check.\n@task self Review the seasonal desk.')
  const result = f.finish('claim', started.turns.at(-1)?.spawned, dismissal)
  assert.equal(result.jobs.at(-1)?.stage, 'complete')
  assert(!result.approvals?.length)
  assert(!result.turns.at(-1)?.staffing)
  assert(person(result, worker))
  validateSnapshot(f.restart())
})

test('A requested mail reply can propose a hire. A silent copy cannot.', (t) => {
  const f = office(t)
  const mail = {
    type: 'mail',
    recipient: worker,
    assess: true,
    subject: 'Seasonal coverage',
    body: 'Please check if we need another assistant.',
  } as const
  const sent = f.send({ ...mail, cc: [lead], reply: false })
  const copy = sent.memos.find((m) => m.triage && m.recipient === lead)
  assert(copy)
  f.finish('answer', sent.memos.find((m) => m.triage && m.recipient === worker)?.id, 'PASS')
  const silent = f.finish('answer', copy.id, hire)
  assert(!silent.approvals?.length)
  assert(!silent.turns.at(-1)?.staffing)
  const direct = f.send({ ...mail, recipient: lead, cc: [], reply: true })
  const reply = f.finish('answer', direct.memos.at(-1)?.id, hire)
  assert.equal(reply.approvals?.[0].target, 'hire')
  assert.equal(reply.approvals?.[0].state, 'pending')
  validateSnapshot(f.restart())
})

test('Tool results, quotations and multiple directives cannot initiate a staffing review', (t) => {
  const f = office(t)
  for (const output of [
    `Example only: ${dismissal}`,
    `${dismissal}\nThis is a draft.`,
    `Local tool · read\n${dismissal}`,
    `${hire}\n${dismissal}`,
    `@task self Plan next year.\n${dismissal}`,
  ]) {
    const c = f.chat(output)
    assert(!c.turns.at(-1)?.staffing)
    assert(!c.approvals?.length)
  }
})
