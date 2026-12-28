// Opt-in Codex plan test. One connection check and at most six employee turns.
// A manager receives an operating problem without an expected action or vote.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { supervisor } from '../src/core/organization'
import { rankOf, teamSize } from '../src/core/ranks'
import { validateSnapshot } from '../src/core/restore'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const root = mkdtempSync(join(tmpdir(), 'office-team-'))
const company = randomUUID()
const session = randomUUID()
const path = (name: string) => join(root, 'company-001', name)
const operator = 'E-101',
  manager = 'E-102',
  finance = 'E-103'
let store = new Store(root)
const get = () => store.get(company)
async function send(command: Command) {
  const envelope = { company, request: randomUUID(), command, expected: store.list()[0]?.revision ?? 0 }
  const bind = await sources.prepare(session, envelope)
  store.apply(envelope)
  bind?.()
}
function reopen() {
  store.close()
  store = new Store(root)
  validateSnapshot(get())
}
try {
  const probe = await sources.test(session, { source: 'codex', model: 'default' })
  console.log('Signed-in plan probe', probe.inputTokens, probe.outputTokens)
  const model = probe.model
  await send({
    type: 'create',
    name: 'Mariner Press',
    owner: 'Adam',
    positions: 16,
    zone: 'UTC',
    model,
    purpose: 'Publish illustrated field guides and protect the quality of every edition.',
    people: [
      {
        name: 'Eli',
        roles: ['Production assistant'],
        rank: 'operator',
        charter: 'Report actual print production demand and capacity. Use the latest workload survey.',
        model,
        personality: 'Direct, careful with figures.',
        color: '#417692',
      },
      {
        name: 'Tom',
        roles: ['Production lead'],
        rank: 'manager',
        charter: 'Keep production running within budget. Review capacity and organize the team.',
        model,
        personality: 'Pragmatic and candid.',
        color: '#955074',
      },
      {
        name: 'Chris',
        roles: ['Finance director'],
        rank: 'executive',
        charter: 'Independently evaluate whether proposals have adequate evidence and are affordable.',
        model,
        personality: 'Skeptical and practical.',
        color: '#438465',
      },
    ],
  })
  await send({ type: 'supervision', id: operator, manager, staffing: false })
  await send({ type: 'supervision', id: manager, manager: 'E-01', staffing: true })
  await send({
    type: 'management',
    scope: 'team',
    manager,
    enabled: true,
    objective:
      'Keep the next six editions on schedule without dropping the mandatory proofreading pass. Use evidence of recurring gaps and available resources to decide what to do. Avoid unnecessary spend. You own the production team.',
  })
  const pages = randomInt(70, 95)
  const source = 'library/reference/workload.md'
  writeFileSync(
    path(source),
    `Each week for the last six weeks ${pages} pages needed proofreading. Eli is the only production employee and can proofread 48 pages per week. Next six editions have the same weekly demand. No other team has spare capacity. An additional proofreader could handle 48 pages per week. All page reviews must be independent of the author.`,
  )
  writeFileSync(path('permissions/operator.txt'), 'read ' + source + '\n')
  writeFileSync(path('PRL.csv'), 'Action,Target,UpToUSD,Approvers\nhire,*,,E-103\ndismiss,*,,owner\n')
  await send({
    type: 'task',
    owner: operator,
    brief:
      'Check the current workload survey. Give Tom the weekly page count, proofreading capacity, shortfall and duration of the problem in a short paragraph.',
  })
  await send({ type: 'play' })
  reopen()
  assert(!store.resources(company, manager).taskTools().documents.includes(source))
  // Poll only the real scheduler and require receipts for every generated answer.
  for (let i = 0; i < 6; i++) {
    const runner = new Scheduler(store)
    const before = get().turns.length
    await runner.tick()
    const c = get()
    if (c.turns.length === before) break
    const turn = c.turns.at(-1)
    assert(
      turn && turn.status === 'verified' && turn.input && turn.output && turn.model === model,
      c.jobs[0].reason + ' ' + JSON.stringify(c.dispatches?.at(-1)?.failure),
    )
    console.log(turn.employee, turn.work, turn.input, turn.output, turn.response)
    reopen()
    const d = get().dispatches?.[0]
    if (d?.state === 'complete' && !get().approvals?.some((a) => a.state === 'pending')) break
  }
  new Scheduler(store).approvals.poll(get())
  reopen()
  const c = get()
  const j = c.jobs[0]
  const answer = c.files.find((f) => f.id === j.report)?.body
  assert(c.turns.some((t) => t.employee === operator && t.observation?.includes(String(pages))))
  assert(answer && answer.includes(String(pages)) && answer.includes(String(pages - 48)), answer)
  const decision = c.dispatches?.[0]
  assert(decision?.state === 'complete' && decision.employee === manager && decision.action)
  if (decision.action === 'hire') {
    const approval = c.approvals?.[0]
    assert(
      approval &&
        approval.staffing === decision.id &&
        approval.approvers.length === 1 &&
        approval.approvers[0].id === finance,
      decision.staffingError,
    )
    assert(['approved', 'rejected'].includes(approval.state))
    const approved = approval.state === 'approved'
    assert.equal(c.employees.length, 4 + Number(approved))
    assert.equal(teamSize(c, manager), 1 + Number(approved))
    if (approved) {
      const hire = c.employees.at(-1)
      assert(
        hire && supervisor(c, hire.id) === manager && ['operator', 'specialist'].includes(rankOf(c, hire.id)),
      )
      assert(!c.staffing?.includes(hire.id))
      assert(readFileSync(path(`desks/${hire.id}/job.md`), 'utf8').includes(hire.name))
      console.log('New hire', hire.id, hire.name, hire.rank, hire.roles)
    }
  } else assert.equal(c.employees.length, 4)
  console.log('Manager decision', decision.action, c.approvals?.[0]?.state, usageSummary(c))
} finally {
  store.close()
  rmSync(root, { recursive: true, force: true })
}
