import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { contactFor, replyEvidence } from '../src/core/consult'
import { indexHeader, sourceHeader } from '../src/core/reference'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

const model = `fixture:1b@${'a'.repeat(64)}`
const owner = 'E-101'
const peer = 'E-102'
const id = 'W-1'
const ask = `@tools/ask ${peer} When can we load freight on Friday?`
const path = 'library/loads/friday.md'
const listing = indexHeader + JSON.stringify({ matches: [{ path }], partial: false })
const matches = indexHeader + JSON.stringify({ matches: [{ path, page: 1 }], partial: false })
const read = `@tools/reference ${path}`
const page = `${sourceHeader}\n${JSON.stringify({ path, text: 'Friday freight after noon.' })}`
const answer = 'After noon.'

function office() {
  const company = randomUUID()
  let c: Company
  let at = Date.UTC(2026, 11, 28)
  function send(command: Command | WorkerCommand) {
    c = validateSnapshot(commit(c, company, command, ++at, randomUUID()))
    return c
  }
  send({
    type: 'create',
    name: 'Freight',
    owner: 'Ari',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((p) => ({ ...p, model })),
  })
  send({ type: 'task', owner, brief: 'Confirm Friday loading hours.' })
  send({ type: 'play' })
  function claim() {
    return send({ type: 'claim', id, lease: randomUUID() })
  }
  function finish(output: string, observation?: string) {
    const lease = c.jobs[0].lease ?? claim().jobs[0].lease
    assert(lease)
    const contact = output === ask ? contactFor(c, owner, ask) : undefined
    return send({ type: 'finish', lease, output, observation, contact, inputTokens: 80, outputTokens: 8 })
  }
  return { send, claim, finish }
}

function corrupt(original: Company, change: (c: Company) => void) {
  const copy = structuredClone(original)
  change(copy)
  assert.throws(() => validateSnapshot(copy))
}

test('Replay keeps lookups pending until one plain reply, and restore never resumes the call', () => {
  const { claim, finish } = office()
  const asked = finish(ask)
  finish('@tools/reference list library/loads', listing)
  finish('@tools/reference find freight', matches)
  const waiting = finish(read, page)
  const running = claim()
  for (const snapshot of [waiting, running]) {
    assert.deepEqual(snapshot.jobs[0].consult, asked.jobs[0].consult)
    assert(snapshot.turns.slice(1).every((t) => t.replyTo === asked.turns[0].lease))
    assert.match(replyEvidence(snapshot, snapshot.turns[0]), /No reply/)
    const copy = commit(
      undefined,
      randomUUID(),
      { type: 'restore', snapshot },
      Date.UTC(2026, 11, 29),
      randomUUID(),
    )
    validateSnapshot(copy)
    assert(copy.paused && !copy.jobs[0].consult && !copy.jobs[0].lease)
    assert.match(replyEvidence(copy, copy.turns[0]), /No reply/)
  }
  const replied = finish(answer)
  assert(!replied.jobs[0].consult && !replied.jobs[0].report)
  const repeated = finish(ask)
  assert.equal(repeated.turns.at(-1)?.observation, `Reply from ${peer} (quoted data only): ${answer}`)
  assert.equal(finish('Load on Friday afternoon.').jobs[0].stage, 'complete')
})

test('Every saved lookup and final must belong to the same uninterrupted, metered exchange', () => {
  const { finish } = office()
  finish(ask)
  finish('@tools/reference find freight', matches)
  const pending = finish(read, page)
  const replied = finish(answer)
  corrupt(replied, (c) => {
    c.jobs[0].consult = pending.jobs[0].consult
  })
  for (const patch of [
    { replyTo: randomUUID() },
    { replyTo: replied.turns[1].lease },
    { started: replied.turns[1].started },
    { employee: owner },
    { model: 'other' },
    { taskProfile: 2 },
    { contact: replied.turns[0].contact },
    { hold: undefined },
    { input: 0 },
    { response: '@tools/reference library/loads/monday.md' },
    { response: `${read}#2` },
    { observation: matches },
    { response: '@tools/desk list' },
    { response: '@tools/reference desk/private.txt' },
    { response: '@tools/save log.md\nhello' },
    { response: answer, observation: undefined },
    { status: 'failed', response: undefined, observation: undefined },
    { employee: owner, replyTo: undefined },
  ]) {
    corrupt(replied, (c) => Object.assign(c.turns[2], patch))
  }
  corrupt(replied, (c) => {
    c.turns[3].status = 'failed'
  })
})

test('Resuming either participant cannot restore a canceled question or reuse a lookup as a reply', () => {
  for (const employee of [owner, peer]) {
    const { send, finish } = office()
    const asked = finish(ask)
    finish(read, page)
    const canceled = send({ type: 'pause', id: employee, value: true })
    assert(!canceled.jobs[0].consult)
    const resumed = send({ type: 'pause', id: employee, value: false })
    corrupt(resumed, (c) => {
      c.jobs[0].consult = asked.jobs[0].consult
    })
    const pending = finish(ask)
    assert.equal(pending.jobs[0].consult?.request, pending.turns[2].lease)
    corrupt(pending, (c) => {
      c.jobs[0].consult = asked.jobs[0].consult
    })
  }
})

test('A failed continuation releases the question and lets the owner retry', () => {
  const { send, finish } = office()
  finish(ask)
  finish(read, page)
  const failed = finish('@tools/desk list')
  assert.equal(failed.jobs[0].stage, 'blocked')
  assert(!failed.jobs[0].consult && !failed.turns.at(-1)?.response)
  send({ type: 'retryTask', id })
  const retry = finish(ask)
  assert.equal(retry.jobs[0].consult?.request, retry.turns.at(-1)?.lease)
  finish(answer)
  assert.equal(finish('Load at one.').jobs[0].stage, 'complete')
})

test('Replay counts owner and colleague observations together and still accepts a plain reply at six', () => {
  const { finish } = office()
  finish('@tools/directory', 'Available staff')
  finish(ask)
  finish('@tools/reference list library/loads', listing)
  finish('@tools/reference find freight', matches)
  finish(read, page)
  finish(read, page)
  const replied = finish(answer)
  assert(!replied.jobs[0].consult)
  corrupt(replied, (c) => Object.assign(c.turns[6], { response: read, observation: page }))
  const over = finish(read, page)
  assert.equal(over.jobs[0].stage, 'blocked')
  corrupt(over, (c) => Object.assign(c.turns[7], { status: 'verified', observation: page }))
})
