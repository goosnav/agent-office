import {hireAllowance} from '../src/core/staffingBudget'
// Local-only staffing trial. Observe genuine replies, never inject a vote or retry.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sample } from '../src/core/inventory'
import { supervisor } from '../src/core/organization'
import { validateSnapshot } from '../src/core/restore'
import { analysts, offline } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'office-staffing-'))
const company = randomUUID()
const folder = join(home, 'company-001')
const manager = 'E-103',
  reviewer = 'E-104'
let store = new Store(home)
const send = (command: Command) =>
  store.apply({ company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID() }).snapshot
const local = globalThis.fetch
const endpoint = 'http://127.0.0.1:11434/api/'
const replies: { response: string; prompt_eval_count: number; eval_count: number }[] = []
let tag = '',
  calls = 0
globalThis.fetch = async (url, opts) => {
  if (url === `${endpoint}tags`) return local(url, opts)
  assert.equal(url, `${endpoint}generate`)
  const req = JSON.parse(String(opts?.body))
  const fields = req.format.properties
  assert.equal(req.model, tag)
  assert(req.options.num_predict <= 512 && !req.tools)
  assert(++calls <= 2)
  assert.match(req.prompt,/Billed API daily token limit: 240000/)
  assert.match(req.prompt,/Company manager hires: 0 used .* of 1 total/)
  assert.match(req.prompt,/API estimate/)
  if (calls === 1) assert(fields.action.enum.includes('hire') && fields.recipient.enum.includes('assistant'))
  else assert(fields.decision && fields.reason && req.prompt.includes('You are Henry'))
  const res = await local(url, opts)
  replies.push(await res.clone().json())
  return res
}
function receipt(c: Company, index: number, employee: string, id: string) {
  const turn = c.turns[index + 2]
  const reply = replies[index]
  assert(turn && reply, turn?.status ?? 'Missing local model reply')
  assert.equal(turn.employee, employee)
  assert.equal(turn.work, id)
  assert.equal(turn.status, 'verified')
  assert.equal(turn.input, reply.prompt_eval_count)
  assert.equal(turn.output, reply.eval_count)
  assert(turn.input && turn.output && turn.response)
  assert.equal(turn.response.trim(), reply.response.trim())
  console.log(employee, turn.input, 'in', turn.output, 'out', turn.response)
  return JSON.parse(turn.response)
}

async function trial() {
  const installed = await models()
  const model = ['llama3:latest', 'llama3.2:1b']
    .map((name) => installed.find((m) => m.model.startsWith(`${name}@`))?.model)
    .find(Boolean)
  assert(model, 'Install llama3:latest or llama3.2:1b locally.')
  tag = model.split('@')[0]
  console.log('Installed local model', tag)
  send({ type: 'create', name: 'Training depot', positions: 16, zone: 'UTC', owner: 'Adam' })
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
        roles: ['Warehouse manager'],
        charter: 'Organize daily reporting and identify staffing needs.',
      },
      {
        ...analysts[0],
        model,
        name: 'Henry',
        roles: ['Staffing reviewer'],
        charter: 'Independently evaluate the need for staffing changes.',
      },
    ],
  })
  writeFileSync(join(folder, 'PRL.csv'), 'Action,Target,UpToUSD,Approvers\nhire,*,,E-104\n')
  send({ type: 'supervision', id: manager, manager: 'E-01', rank:'manager', staffing: true })
  send({
    type: 'management',
    manager,
    enabled: true,
    objective:
      'Each morning two analysts produce a stock report and a separate review. Neither has time to consolidate daily shortage summaries for our receiving team. Request one assistant to summarize these two records and flag follow-up needs. Use action "hire", recipient "assistant". In body explain this specific reporting need and cite today’s shortfall. Request no other action.',
  })
  send({
    type: 'assign',
    owner: 'E-101',
    reviewer: 'E-102',
    title: 'West daily carton inventory',
    csv: sample,
    target: 12,
  })
  const scheduler = new Scheduler(store)
  await scheduler.tick()
  await scheduler.tick()
  const initial = store.get(company)
  assert.equal(initial.jobs[0].stage, 'complete')
  assert.equal(initial.turns.length, 2)
  assert(initial.turns.every((t) => t.model === offline && t.status === 'verified'))
  assert.equal(calls, 0)
  await scheduler.tick()
  const proposed = store.get(company)
  const d = proposed.dispatches?.[0]
  assert(d && d.state === 'complete', d?.failure ?? 'Manager did not finish.')
  const action = receipt(proposed, 0, manager, d.id)
  assert.equal(action.action, d.action)
  assert.equal(proposed.employees.length, initial.employees.length)
  assert.equal(d.action, 'hire', 'The manager did not propose hiring. No hire was simulated.')
  assert.equal(d.recipient, 'assistant')
  const review = proposed.approvals?.[0]
  assert(review && review.state === 'pending', d.staffingError)
  assert.equal(review.staffing, d.id)
  assert.deepEqual(
    review.approvers.map((a) => a.id),
    [reviewer],
  )
  const question = review.approvers[0].question
  assert(question)
  await scheduler.tick()
  const answered = store.get(company)
  const vote = receipt(answered, 1, reviewer, question)
  assert.equal(answered.employees.length, initial.employees.length)
  const done = scheduler.approvals.poll(answered)
  const request = done.approvals?.[0]
  assert(request)
  assert.equal(request.approvers[0].decision, vote.decision)
  assert.equal(request.approvers[0].reason, vote.reason.trim())
  assert.equal(calls, 2)
  assert.equal(done.turns.length, 4)
  const hired = done.employees[initial.employees.length]
  const jobFile = join(folder, 'desks', 'E-105', 'job.md')
  if (vote.decision === 'approve') {
    assert.equal(request.state, 'approved')
    assert.equal(done.employees.length, initial.employees.length + 1)
    assert.equal(hired.id, 'E-105')
    assert.deepEqual(hired.roles, ['Assistant'])
    assert.equal(hired.model, model)
    assert.equal(supervisor(done, hired.id), manager)
    assert(!done.staffing?.includes(hired.id))
    assert(readFileSync(jobFile, 'utf8').includes(hired.name))
    console.log('Verified hire and desk', hired.id, hired.name, hired.station)
  } else {
    assert.equal(vote.decision, 'reject')
    assert.equal(request.state, 'rejected')
    assert(!hired && !existsSync(jobFile))
    console.log('Reviewer declined. No hire or new desk.')
  }
  validateSnapshot(done)
  store.close()
  store = new Store(home)
  const restored = store.get(company)
  assert.deepEqual(restored.approvals, done.approvals)
  assert.deepEqual(restored.employees, done.employees)
  if (hired) assert(readFileSync(jobFile, 'utf8').includes(hired.name))
  if(hired) assert.equal(hireAllowance(restored,Date.now(),model).capacity,0)
  console.log(hireAllowance(restored,Date.now(),model).brief)
  assert.equal(new Scheduler(store).approvals.poll(restored).revision, done.revision)
}
try {
  await trial()
} finally {
  globalThis.fetch = local
  store.close()
  rmSync(home, { recursive: true, force: true })
}
