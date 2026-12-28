import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { contactFor } from '../src/core/consult'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

const model = `fixture:1b@${'a'.repeat(64)}`
const owner = 'E-101'
const backup = 'E-102'
const primary = 'E-103'
const guide = 'E-104'
const freight = 'Freight coordinator'
const question = '@tools/ask "Freight coordinator" What time?'
const named = (id: string) => `@tools/ask ${id} What time?`
const staff = (name: string, ...roles: string[]) => ({ ...analysts[0], name, roles, model })

function office(role = freight) {
  const company = randomUUID()
  let c: Company
  let at = Date.UTC(2026, 11, 28, 12)
  function send(command: Command | WorkerCommand) {
    c = commit(c, company, command, ++at, randomUUID())
    validateSnapshot(c)
    return c
  }
  send({
    type: 'create',
    name: 'Exhibit Services',
    owner: 'Daniel',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      staff('Lee', 'Producer'),
      staff('Sam', 'Loader', role),
      staff('Sam', role),
      staff('Pat', 'Guide'),
    ],
  })
  function assign(...others: string[]) {
    send({ type: 'task', owner, others, brief: 'Check the loading time.' })
  }
  function claim(id: string) {
    const lease = randomUUID()
    send({ type: 'claim', id, lease })
    return lease
  }
  function finish(lease: string, output: string, contact?: ReturnType<typeof contactFor>) {
    return send({ type: 'finish', lease, output, contact, inputTokens: 80, outputTokens: 10 })
  }
  function ask(id: string, line = question) {
    const lease = claim(id)
    const turn = c.turns.at(-1)
    assert(turn && turn.lease === lease)
    const contact = contactFor(c, turn.employee, line)
    assert(contact)
    return finish(lease, line, contact)
  }
  return { get: () => c, send, assign, claim, finish, ask }
}

test('T26 · the first non-CEO role takes priority over a namesake backup, while IDs stay exact', () => {
  const { get, send } = office()
  assert.equal(contactFor(get(), owner, question)?.recipient, primary)
  send({ type: 'transfer', id: primary, swap: false })
  assert.equal(contactFor(get(), owner, question)?.recipient, primary)
  send({ type: 'pause', id: primary, value: true })
  assert.equal(contactFor(get(), owner, question)?.recipient, backup)
  assert.equal(contactFor(get(), owner, named(primary)), undefined)
  send({ type: 'pause', id: backup, value: true })
  assert.equal(contactFor(get(), owner, question), undefined)
})

test('T26 · duplicate primaries require an explicit ID and roles stay inside their company', () => {
  const first = office()
  const other = office('Lighting coordinator')
  assert.equal(contactFor(first.get(), owner, question)?.recipient, primary)
  assert.equal(contactFor(other.get(), owner, question), undefined)
  first.send({ type: 'hire', people: [staff('Taylor', freight)] })
  assert.equal(contactFor(first.get(), owner, question), undefined)
  assert.equal(contactFor(first.get(), owner, named('E-105'))?.recipient, 'E-105')
  assert.equal(contactFor(other.get(), owner, named('E-105')), undefined)
})

test('T26 · each pending question reserves one employee until their own reply', () => {
  const { get, assign, ask, claim, finish } = office()
  assign(guide)
  ask('W-1')
  assert.equal(contactFor(get(), guide, named(primary)), undefined)
  assert.equal(contactFor(get(), guide, question)?.recipient, backup)
  const waiting = ask('W-2')
  assert.deepEqual(
    waiting.jobs.map((j) => j.consult?.recipient),
    [primary, backup],
  )
  assert.equal(contactFor(waiting, owner, question), undefined)
  const answered = finish(claim('W-1'), 'Noon.')
  assert.equal(contactFor(answered, owner, question)?.recipient, primary)
  assert.equal(answered.jobs[1].consult?.recipient, backup)
  const both = finish(claim('W-2'), 'After noon.')
  assert(!both.jobs.some((j) => j.consult))
  assert.deepEqual(
    both.turns.slice(2).map((t) => t.employee),
    [primary, backup],
  )
  assert.equal(contactFor(both, guide, named(backup))?.recipient, backup)
})

test('T26 · a stale selection cannot reach a replacement or a changed profile', () => {
  for (const role of [freight, 'Loader']) {
    const { get, send, assign, claim, finish } = office()
    assign()
    const lease = claim('W-1')
    const selected = contactFor(get(), owner, question)
    assert(selected && selected.recipient === primary)
    send({ type: 'edit', id: primary, ...staff('Taylor', role) })
    assert.equal(contactFor(get(), owner, question)?.recipient, role === freight ? primary : backup)
    const changed = finish(lease, question, selected)
    assert(!changed.jobs[0].consult && !changed.jobs[0].report)
    assert(!changed.turns[0].contact)
    assert.match(changed.turns[0].observation ?? '', /not delivered/i)
  }
})

test('T26 · two assignments selecting the same primary can only reserve that person once', () => {
  const { get, assign, claim, finish } = office()
  assign(guide)
  const first = claim('W-1')
  const second = claim('W-2')
  const a = contactFor(get(), owner, question)
  const b = contactFor(get(), guide, question)
  assert(a?.recipient === primary && b?.recipient === primary)
  finish(second, question, b)
  const raced = finish(first, question, a)
  assert.equal(raced.jobs[1].consult?.recipient, primary)
  assert(!raced.jobs[0].consult && !raced.turns[0].contact)
  assert.match(raced.turns[0].observation ?? '', /not delivered/i)
  assert.equal(contactFor(raced, owner, question)?.recipient, backup)
})

test('T26 · a handoff cannot point back to the requester through a different assignment', () => {
  const { get, assign, ask } = office()
  assert.equal(contactFor(get(), owner, named(owner)), undefined)
  assert.equal(contactFor(get(), owner, '@tools/ask "Producer" What time?'), undefined)
  assign(primary)
  ask('W-1', named(primary))
  assert.equal(contactFor(get(), primary, named(owner)), undefined)
  ask('W-2', named(guide))
  assert.equal(contactFor(get(), guide, named(owner)), undefined)
  assert.equal(contactFor(get(), guide, '@tools/ask "Producer" What time?'), undefined)
  assert.equal(contactFor(get(), guide, named(backup))?.recipient, backup)
})

test('T26 · changing coverage cannot revive an older answer from the same desk', () => {
  const { assign, ask, claim, finish, send } = office()
  assign()
  ask('W-1')
  finish(claim('W-1'), 'Noon.')
  send({ type: 'pause', id: primary, value: true })
  assert.equal(ask('W-1').jobs[0].consult?.recipient, backup)
  finish(claim('W-1'), 'One o’clock.')
  send({ type: 'pause', id: primary, value: false })
  assert.equal(ask('W-1').jobs[0].consult?.recipient, primary)
  finish(claim('W-1'), 'Two o’clock.')
  const repeated = ask('W-1')
  assert(!repeated.jobs[0].consult)
  assert.match(repeated.turns.at(-1)?.observation ?? '', /Two o’clock/)
})
