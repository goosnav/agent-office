// One manager decision plus a three-turn meeting with a missing inventory count.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetState, writingTokens } from '../src/core/budget'
import { sample } from '../src/core/inventory'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'office-review-'))
const company = randomUUID()
let store = new Store(home)
function send(command: Command) {
  const expected = store.list()[0]?.revision ?? 0
  return store.apply({ company, request: randomUUID(), expected, command }).snapshot
}
try {
  const name = process.env.AO_MANAGER_MODEL ?? 'llama3:latest'
  const model = (await models()).find((m) => m.model.startsWith(name + '@'))?.model
  assert(model, 'Install the selected local model first.')
  console.log({ model })
  send({ type: 'create', name: 'West receiving', positions: 16, zone: 'UTC', owner: 'Jack' })
  send({ type: 'bind', model, enabled: true })
  send({ type: 'background', value: true })
  send({
    type: 'hire',
    people: [
      { ...analysts[0], model },
      analysts[1],
      {
        ...analysts[1],
        model,
        name: 'Robert',
        roles: ['HR manager'],
        charter: 'Help the team communicate about obstacles to their work.',
        personality: 'Curious, tactful and concise.',
      },
    ],
  })
  const manager = 'E-103',
    employee = 'E-101'
  send({
    type: 'management',
    manager,
    allowMeetings: true,
    enabled: true,
    objective:
      'Chair a private one-on-one performance review meeting with Miles (E-101) on blocked work. Ask for feedback about what went well, what blocked the count and how to help. Record minutes.',
  })
  send({
    type: 'assign',
    owner: employee,
    reviewer: 'E-102',
    title: 'Stock count for West',
    target: 12,
    csv: sample.replace('CARTON-1,West,8', 'CABLE-51,West,'),
  })
  for (let i = 0; i < 5; i++) {
    await new Scheduler(store).tick()
    store.close()
    store = new Store(home)
    const c = store.get(company)
    assert.equal(c.jobs[0].stage, 'blocked')
    const d = c.dispatches?.[0]
    console.log({ state: d?.state, action: d?.action, body: d?.body, failure: d?.failure })
    console.log(c.meetings?.[0].lines.at(-1))
    validateSnapshot(c)
    if (i > 0) assert.equal(d?.state, 'complete')
    if (i === 1) assert.equal(d?.action, 'meeting')
  }
  const c = store.get(company)
  assert.equal(c.meetings?.[0].state, 'complete')
  assert.deepEqual(c.meetings?.[0].guests, [employee])
  console.log(c.turns.map((t) => [t.input, t.output, t.status]))
  assert.equal(c.turns.length, 4)
  assert.equal(c.jobs[0].reason, 'Missing or invalid available count. Supply a whole number of units.')
  const lines = c.meetings?.[0].lines
  assert(lines)
  for (const line of lines.slice(1)) assert.match(line.body, /missing|invalid|available count/i)
  assert(
    c.turns.every(
      (t) =>
        t.model === model &&
        t.input &&
        t.output &&
        t.hold?.tokens === writingTokens &&
        t.status === 'verified',
    ),
  )
  assert.equal(c.spent, 0)
  assert.equal(budgetState(c, Date.now()).pending, 0)
  assert.equal(validateSnapshot(c).revision, c.revision)
  await new Scheduler(store).tick()
  assert.equal(store.get(company).revision, c.revision)
  console.log('Verified private managed meeting, minutes, restart and idle. Original blocker still present.')
} finally {
  store.close()
  if (process.env.AO_KEEP_TRIAL === '1') console.log('Trial home', home)
  else rmSync(home, { recursive: true, force: true })
}
