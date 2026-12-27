// Opt-in local trial. Staff use a real local manager and analyst. No hosted accounts.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { budgetState } from '../src/core/budget'
import { sample } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Store } from '../src/runner/store'
import { Scheduler } from '../src/runner/scheduler'
import { models } from '../src/runner/ollama'
import { validateSnapshot } from '../src/core/restore'
const home = mkdtempSync(join(tmpdir(), 'office-manager-'))
const company = randomUUID()
let store = new Store(home)
function send(command: Command) {
  const expected = store.list()[0]?.revision ?? 0
  return store.apply({ company, request: randomUUID(), expected, command }).snapshot
}
const manager = 'E-103'
const assignment = {
  type: 'assign',
  owner: 'E-101',
  reviewer: 'E-102',
  csv: sample.replace('CARTON-1', 'CABLE-95'),
  target: 12,
  title: 'Cables for West',
} as const
const briefs = [
  'I need an independent receiving plan for the next shipment of these cables. Sam is our receiving analyst. Have Sam give you a two-sentence plan using the actual stock figures.',
  'Keep a private summary for the archive. The owner and receiving team already know the figures and need no further work.',
]
try {
  const name = process.env.AO_MANAGER_MODEL ?? 'llama3:latest'
  const model = (await models()).find((m) => m.model.startsWith(name + '@'))?.model
  console.log({ model })
  assert(model, 'Install the selected local model first.')
  send({ type: 'create', name: 'Trial', positions: 16, zone: 'UTC', owner: 'Jack' })
  send({ type: 'bind', model, enabled: true })
  send({ type: 'background', value: true })
  send({
    type: 'hire',
    people: [
      ...analysts,
      {
        ...analysts[1],
        model,
        name: 'Robert',
        roles: ['Manager'],
        charter: 'Coordinate the warehouse team and meet the current objective.',
        personality: 'Practical. Respects the roles of colleagues.',
      },
      {
        ...analysts[0],
        model,
        name: 'Sam',
        roles: ['Receiving analyst'],
        charter: 'Plan stock receipts and report confirmed quantities.',
      },
    ],
  })
  const actions = []
  for (const objective of briefs) {
    const policy = send({ type: 'management', manager, objective, enabled: true }).management!.at(-1)!
    const work = send(assignment).jobs.at(-1)!.id
    for (let i = 0; i < 4; i++) {
      const scheduler = new Scheduler(store)
      await scheduler.tick()
      store.close()
      store = new Store(home)
      const d = store.get(company).dispatches?.at(-1)
      if (d?.state === 'failed' || d?.state === 'canceled') throw Error(d.failure)
    }
    const c = store.get(company)
    const dispatches = c.dispatches?.filter((d) => d.policy === policy.revision) ?? []
    const decision = dispatches[0]
    assert(decision && decision.state === 'complete' && decision.work === work)
    actions.push(decision.action)
    const calls = c.turns.filter((t) => dispatches.some((d) => d.id === t.work))
    assert(
      calls.every(
        (t) => t.model === model && t.input && t.output && t.hold?.tokens === 8704 && t.status === 'verified',
      ),
    )
    assert.equal(calls.length, decision.action === 'delegate' ? 2 : 1)
    console.log({
      objective,
      action: decision.action,
      recipient: decision.recipient,
      body: decision.body,
      answer: dispatches[1]?.body,
      usage: calls.map((t) => [t.input, t.output]),
    })
    if (decision.action === 'delegate') {
      assert.equal(decision.recipient, 'E-104')
      assert.equal(dispatches[1].state, 'complete')
      assert.equal(dispatches[1].recipient, manager)
      assert.match(dispatches[1].body!, /cable/i)
      assert.match(dispatches[1].body!, /\b(4|four)\b/i)
    }
    assert.equal(c.spent, 0)
    assert.equal(budgetState(c, Date.now()).pending, 0)
    assert.equal(validateSnapshot(c).revision, c.revision)
    await new Scheduler(store).tick()
    assert.equal(store.get(company).revision, c.revision)
  }
  assert.deepEqual(
    actions,
    ['delegate', 'hold'],
    'Manager must obtain analysis and then respect the private audience.',
  )
  assert(new Set(actions).size > 1, 'Different objectives produced the same action.')
  console.log('Verified distinct manager decisions, independent analysis, restart and idle.')
} finally {
  store.close()
  rmSync(home, { recursive: true, force: true })
}
