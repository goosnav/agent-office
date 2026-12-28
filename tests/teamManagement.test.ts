import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { sample } from '../src/core/inventory'
import { nextDispatch } from '../src/core/management'
import { policyFor } from '../src/core/organization'
import { validateSnapshot } from '../src/core/restore'
import { staffingReview } from '../src/core/staffing'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

const west = 'E-101',
  east = 'E-102',
  review = 'E-103',
  john = 'E-104',
  ben = 'E-105',
  fred = 'E-106'
const model = 'local@fixture'
const lead = { type: 'management', manager: fred, enabled: true, objective: 'Company reports' } as const
const a = { ...lead, scope: 'team', manager: john, objective: 'West results' } as const
const b = { ...a, manager: ben, objective: 'East results' } as const
const now = (c: Company) => c.events[c.events.length - 1].at
function send(c: Company | undefined, command: Command | WorkerCommand) {
  return commit(c, 'office', command, c ? now(c) + 1 : Date.UTC(2026, 10, 1), randomUUID())
}
const reports = (id: string, manager: string) =>
  ({ type: 'supervision', id, manager, staffing: false }) as const
function team() {
  let c = send(undefined, { type: 'create', positions: 16, owner: 'Adam', name: 'Depot', zone: 'UTC' })
  c = send(c, { type: 'bind', enabled: true, model })
  c = send(c, {
    type: 'hire',
    people: [
      ...analysts,
      analysts[1],
      ...['John', 'Ben', 'Fred'].map((name) => ({ ...analysts[0], model, name, rank: 'manager' as const })),
    ],
  })
  for (const command of [lead, a, b, reports(west, john), reports(east, ben), reports(john, ben)])
    c = send(c, command)
  return c
}
function count(c: Company, owner: string) {
  c = send(c, {
    type: 'assign',
    owner,
    reviewer: review,
    title: 'Stock',
    csv: sample,
    target: 12 + c.jobs.length,
  })
  const id = c.jobs[c.jobs.length - 1].id
  for (let i = 0; i < 2; i++) {
    const lease = randomUUID()
    c = send(send(c, { type: 'claim', id, lease }), { type: 'finish', lease })
  }
  return c
}

test('One nearest supervisor, a separate team, and a company default share one review per outcome', () => {
  let c = team()
  assert.equal(policyFor(c, john)?.manager, ben)
  assert.equal(policyFor(c, ben)?.manager, fred)
  c = count(count(c, west), east)
  assert.deepEqual(
    c.dispatches?.map((d) => d.employee),
    [john, ben],
  )
  c = send(c, { ...a, enabled: false })
  assert.deepEqual(
    c.dispatches?.map((d) => d.state),
    ['canceled', 'waiting'],
  )
  assert.equal(nextDispatch(c, now(c))?.id, 'D-2')
  c = count(c, west)
  assert.equal(c.dispatches?.[2].employee, ben)
  c = send(c, { ...b, enabled: false })
  c = count(c, west)
  assert.deepEqual(
    c.dispatches?.map((d) => d.employee),
    [john, ben, ben, fred],
  )
  assert(c.turns.every((t) => t.work.startsWith('W-')))
  validateSnapshot(c)
  const tamper = structuredClone(c)
  assert(tamper.management)
  tamper.management[2].scope = 'company'
  assert.throws(() => validateSnapshot(tamper))
})

test('A different Team mandate and company changes leave another manager running. Superseding their own interrupts the lease.', () => {
  let c = send(count(team(), west), { type: 'dispatch', id: 'D-1', lease: 'west' })
  c = send(c, { ...lead, enabled: false })
  c = send(c, { ...b, objective: 'Inspect East orders' })
  assert.equal(c.dispatches?.[0].state, 'running')
  validateSnapshot(c)
  c = send(c, { ...a, objective: 'Inspect West orders' })
  assert.equal(c.dispatches?.[0].state, 'canceled')
  assert.equal(c.turns.at(-1)?.status, 'unknown')
  c = send(c, { type: 'finish', lease: 'west', inputTokens: 48, outputTokens: 10, output: 'late' })
  assert.equal(c.turns.at(-1)?.status, 'failed')
  assert.equal(c.turns.at(-1)?.response, undefined)
  assert.equal(c.dispatches?.[0].state, 'canceled')
  assert(!nextDispatch(c, now(c)))
  validateSnapshot(c)
})

test('Moving one report fences old authority without reassigning an already reviewed outcome', () => {
  let c = count(count(team(), west), east)
  c = send(c, { type: 'dispatch', id: 'D-1', lease: 'moving' })
  c = send(c, reports(west, ben))
  assert.deepEqual(
    c.dispatches?.map((d) => d.state),
    ['canceled', 'waiting'],
  )
  assert.equal(nextDispatch(c, now(c))?.id, 'D-2')
  assert.throws(() => send(c, { type: 'retryDispatch', id: 'D-1' }))
  assert.equal(count(c, west).dispatches?.[2].employee, ben)
  validateSnapshot(c)
})

test('Staffing authority follows the original team supervisor through independent policy and reporting edits', () => {
  const granted = send(team(), { ...reports(john, ben), staffing: true })
  let c = send(count(granted, west), { type: 'dispatch', id: 'D-1', lease: 'staff' })
  c = send(c, {
    type: 'finish',
    lease: 'staff',
    inputTokens: 80,
    outputTokens: 19,
    output: JSON.stringify({
      action: 'dismiss',
      recipient: west,
      body: 'Propose a staffing change for independent review.',
    }),
  })
  const d = c.dispatches?.[0]
  assert(d)
  const rules = 'Action,Target,UpToUSD,Approvers\ndismiss,*,,E-106\n'
  const proposed = staffingReview(c, d, rules)
  c = send(c, { ...b, objective: 'Inspect East reports' })
  c = send(c, reports(east, fred))
  assert.equal(staffingReview(c, d, rules).binding, proposed.binding)
  c = send(c, { ...a, enabled: false })
  assert.throws(() => staffingReview(c, d, rules))
  validateSnapshot(c)
})
