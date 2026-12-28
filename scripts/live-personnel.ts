// Opt-in local trial. No production company, external communications or purchases.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'office-staff-'))
const company = randomUUID(),
  session = randomUUID()
let store = new Store(home)
async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}
async function run() {
  const scheduler = new Scheduler(store)
  try {
    await scheduler.tick()
  } finally {
    scheduler.shutdown()
  }
  store.close()
  store = new Store(home)
  return validateSnapshot(store.get(company))
}
try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Plan probe', inputTokens, outputTokens)
  const employee = (name: string, job: string) => ({
    ...analysts[0],
    name,
    roles: [job],
    model,
    personality: 'Direct and concise.',
    charter: 'Staff the production department responsibly and act on approved restructuring.',
  })
  await send({
    type: 'create',
    positions: 16,
    owner: 'Alex',
    name: 'Workroom',
    model,
    zone: 'UTC',
    people: [
      { ...employee('Ben', 'Production manager'), rank: 'manager', staffing: true },
      { ...employee('Sam', 'Assistant'), rank: 'specialist' },
    ],
  })
  await send({ type: 'supervision', id: 'E-102', manager: 'E-101', staffing: false })
  await send({ type: 'play' })
  const lead = 'E-101',
    target = 'E-102'
  for (const [action, body] of [
    [
      'dismiss',
      'Ben, eliminate the duplicate assistant position. Put through the dismissal of Sam on your team now and retain his records.',
    ],
    [
      'hire',
      'We have approval for an extra assistant position next quarter. Please submit a hiring request for one assistant to support your team.',
    ],
  ] as const) {
    await send({ type: 'ask', recipient: lead, body })
    let c = await run()
    console.log('Reply', c.memos.at(-1)?.body, c.turns.at(-1)?.staffing)
    const a = c.approvals?.at(-1)
    assert(a && a.state === 'pending' && a.target === action && a.approvers[0].id === 'E-01')
    const reviewer = new Scheduler(store)
    try {
      reviewer.approvals.decide(company, { id: a.id, decision: 'approve' })
    } finally {
      reviewer.shutdown()
    }
    store.close()
    store = new Store(home)
    c = validateSnapshot(store.get(company))
    assert.equal(c.approvals?.at(-1)?.state, 'approved')
    assert.equal(c.employees.find((e) => e.id === target)?.archived, true)
    if (action === 'hire') assert.equal(c.reporting?.['E-103'], lead)
    console.log('Approved', c.approvals?.at(-1)?.reason)
  }
  console.log('PASS · Manager submitted both real staffing actions from chat. Reopened after each action.')
} finally {
  if (store.list().length) console.log('Usage', usageSummary(store.get(company)))
  store.close()
  rmSync(home, { force: true, recursive: true })
}
