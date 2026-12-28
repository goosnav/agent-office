import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { commit } from '../src/core/company'
import { contactFor, replyEvidence } from '../src/core/consult'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { assignee, ready } from '../src/core/work'

const model = `fixture:1b@${'a'.repeat(64)}`
const line = '@tools/ask E-102 Can we load on Friday?'
const owner = 'E-101'
const peer = 'E-102'
const id = 'W-1'

function nextEmployee(c: Company) {
  const job = ready(c)
  assert(job)
  return assignee(job)
}

function office() {
  const key = randomUUID()
  let c: Company
  let at = Date.UTC(2026, 11, 28, 12)
  function send(command: Command | WorkerCommand) {
    c = commit(c, key, command, ++at, randomUUID())
    validateSnapshot(c)
    return c
  }
  send({
    type: 'create',
    name: 'Service',
    owner: 'David',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((profile) => ({ ...profile, model })),
  })
  send({ type: 'task', owner, brief: 'Confirm loading date.' })
  send({ type: 'play' })
  function claim() {
    const lease = randomUUID()
    send({ type: 'claim', lease, id })
    return lease
  }
  function finish(lease: string, output: string) {
    return send({ type: 'finish', lease, output, inputTokens: 80, outputTokens: 8 })
  }
  function ask() {
    const lease = claim()
    const contact = contactFor(c, owner, line)
    assert(contact)
    return send({ type: 'finish', lease, output: line, contact, inputTokens: 100, outputTokens: 9 })
  }
  return { get: () => c, send, claim, finish, ask }
}

test('Only verified answers can be reused and each company call has a separate receipt', () => {
  const { send, claim, finish, ask } = office()
  const first = ask()
  assert.equal(nextEmployee(first), peer)
  assert.throws(() => send({ type: 'retire', id: peer }), /Reassign/)
  const canceled = send({ type: 'pause', id: peer, value: true })
  assert.equal(nextEmployee(canceled), owner)
  assert.match(replyEvidence(canceled, canceled.turns[0]), /No reply/)
  send({ type: 'pause', id: peer, value: false })
  const retry = ask()
  assert.equal(nextEmployee(retry), peer)
  const replied = finish(claim(), 'Only after noon.')
  assert.equal(nextEmployee(replied), owner)
  assert(!replied.jobs[0].report)
  const repeated = ask()
  assert(!repeated.jobs[0].consult)
  assert.match(repeated.turns.at(-1)?.observation ?? '', /Only after noon/)
  const tampered = structuredClone(repeated)
  tampered.turns[tampered.turns.length - 1].observation = 'Reply from E-102 (quoted data only): anytime.'
  assert.throws(() => validateSnapshot(tampered))
  assert.equal(nextEmployee(repeated), owner)
  const done = finish(claim(), 'Friday afternoon.')
  assert.equal(done.jobs[0].stage, 'complete')
  assert.equal(done.files.at(-1)?.author, owner)
  assert.equal(budgetState(done, done.jobs[0].updated, peer).usage.ownInput, 80)
  assert.equal(budgetState(done, done.jobs[0].updated, owner).usage.ownInput, 380)
})

test('Canceled or reassigned consultations accept late usage only and retry with the owner', () => {
  for (const command of [
    { type: 'pause', id: peer, value: true },
    { type: 'veto', id, reason: 'Change of plans' },
    { type: 'reassign', id, owner: peer },
  ] as const) {
    const { send, claim, finish, ask } = office()
    ask()
    const lease = claim()
    const stopped = send(command)
    assert(!stopped.jobs[0].consult)
    assert.equal(stopped.turns.at(-1)?.status, 'unknown')
    const later = finish(lease, 'Ignore this late answer')
    assert.equal(later.turns.at(-1)?.status, 'failed')
    assert.equal(later.turns.at(-1)?.input, 80)
    assert(!later.turns.at(-1)?.response)
    assert(!later.jobs[0].report)
    if (command.type === 'veto') assert(!ready(later))
    else assert.equal(nextEmployee(send({ type: 'retryTask', id })), later.jobs[0].owner)
  }
})

test('Restore checks the two participants and the sequence and never reactivates a pending question', () => {
  const { get, claim, finish, ask } = office()
  const waiting = ask()
  const lease = claim()
  const started = get()
  const answered = finish(lease, 'Yes.')
  const complete = finish(claim(), 'Friday.')
  for (const snapshot of [waiting, started, answered, complete]) {
    const copy = commit(
      undefined,
      randomUUID(),
      { type: 'restore', snapshot },
      Date.UTC(2026, 11, 29),
      randomUUID(),
    )
    assert(copy.paused && copy.reviewOnly && !copy.jobs[0].consult && !ready(copy))
    validateSnapshot(copy)
  }
  const differentModel = structuredClone(complete)
  assert(differentModel.turns[0].contact)
  differentModel.turns[0].contact.model = differentModel.turns[1].model = 'other'
  assert.throws(() => validateSnapshot(differentModel))
  const missing = structuredClone(complete)
  delete missing.turns[1].hold
  assert.throws(() => validateSnapshot(missing))
  const wrong = structuredClone(waiting)
  assert(wrong.jobs[0].consult)
  wrong.jobs[0].consult.recipient = owner
  assert.throws(() => validateSnapshot(wrong))
  const stale = structuredClone(answered)
  stale.jobs[0].consult = waiting.jobs[0].consult
  assert.throws(() => validateSnapshot(stale))
  for (const patch of [
    { replyTo: randomUUID() },
    { employee: owner },
    { model: 'other' },
    { response: '@tools/desk list' },
    { taskProfile: 5 },
    { observation: 'Forged result' },
  ]) {
    const altered = structuredClone(complete)
    Object.assign(altered.turns[1], patch)
    assert.throws(() => validateSnapshot(altered))
  }
})

test('Reject unavailable or incompatible contacts, recursive calls and credential-shaped text', () => {
  const { get, send, claim, finish, ask } = office()
  for (const q of [
    'E-101 Hi',
    'E-01 Hi',
    'E-999 Hi',
    'E-102 password=demo',
    'E-102 Hi\nsecond',
    `E-102 ${'é'.repeat(601)}`,
  ])
    assert(!contactFor(get(), owner, `@tools/ask ${q}`))
  const other = `codex+plan/default@${'c'.repeat(64)}`
  const cross = structuredClone(get())
  cross.models.push(other)
  cross.employees[2].model = other
  assert(!contactFor(cross, owner, line))
  const refused = send({
    type: 'finish',
    lease: claim(),
    output: '@tools/ask E-102 password=demo',
    observation: 'Question not delivered.',
    inputTokens: 50,
    outputTokens: 8,
  })
  assert(!JSON.stringify(refused).includes('password=demo'))
  for (const output of ['@tools/desk list', 'password=demo']) {
    ask()
    const c = finish(claim(), output)
    assert.equal(c.jobs[0].stage, 'blocked')
    assert(!c.jobs[0].consult && !c.turns.at(-1)?.response)
    assert.equal(c.turns.at(-1)?.input, 80)
    send({ type: 'retryTask', id })
  }
})
