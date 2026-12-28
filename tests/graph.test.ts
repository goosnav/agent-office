import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { jobStatus, turnLabel } from '../src/browser/shared'
import { commit } from '../src/core/company'
import { type Trial, traceWorkflow, trialFor, validateGraph, workflowGraph } from '../src/core/graph'
import { file, inventory, report, sample } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

const at = Date.parse('2026-12-28T17:00:00Z')
const send = (c: Company | undefined, command: Command | WorkerCommand, time = at) =>
  commit(c, 'c', command, time, randomUUID())
const example = () => send(undefined, { type: 'example' })
const stage = (c: Company, trial?: Trial) => {
  const j = c.jobs[c.jobs.length - 1]
  const trace = traceWorkflow(c, j, workflowGraph(c, j), at, trial)
  return trace[trace.length - 1]
}
function turn(c: Company, output?: string) {
  const lease = randomUUID()
  const id = c.jobs[c.jobs.length - 1].id
  return send(send(c, { type: 'claim', id, lease }), {
    type: 'finish',
    lease,
    output,
    inputTokens: 135,
    outputTokens: 61,
  })
}

test('Northstar graph matches the acceptance fixture and follows every typed branch without effects', () => {
  const fixture = JSON.parse(readFileSync('dev/examples/stock-check.json', 'utf8'))
  const c = example()
  const saved = structuredClone(c)
  const j = c.jobs[0]
  const graph = workflowGraph(c, j)
  assert.deepEqual(graph.links, fixture.workflow.edges)
  const nodes = Object.fromEntries(graph.nodes.map((n) => [n.id, n.type]))
  assert.deepEqual(
    nodes,
    Object.fromEntries(
      fixture.workflow.nodes.map(({ id, type }: { id: string; type: string }) => [id, type]),
    ),
  )
  assert.equal(graph.nodes.find((n) => n.id === 'N-17')?.employee, fixture.employee.id)
  assert.equal(graph.nodes.find((n) => n.id === 'N-4')?.employee, fixture.humanEmployee.id)
  assert.equal(stage(c).id, fixture.work.activeNode)
  const original = trialFor(c, j)
  const test = (changes: Partial<Trial>) => stage(c, { ...original, ...changes })
  for (const [from, port, to] of graph.links) {
    if (from === 'N-4') assert.equal(test({ decision: port }).id, to)
    if (from === 'N-5') assert.equal(test({ decision: 'approved and funded', effect: port }).id, to)
  }
  assert.equal(test({ source: sample.replace(',8,', ',,') }).id, 'N-8')
  assert.equal(test({ report: original.report.replace(',12,4', ',12,0') }).via?.[1], 'unknown')
  assert.match(test({ report: '' }).reason, /Input needed/)
  const source = `${sample.replace(',,0', ',PO-90,4')}CARTON-1,West,8,PO-90,4\n`
  assert.equal(test({ source, report: report(inventory(source, 12)) }).id, 'N-6')
  assert.equal(test({ source: `${source}CARTON-1,West,8,PO-90,3\n` }).via?.[1], 'blocked or failed')
  assert.deepEqual(c, saved)
})

test('missing, cyclic and ambiguous outputs fail validation before tracing', () => {
  const c = example()
  const graph = () => workflowGraph(c, c.jobs[0])
  const missing = graph()
  missing.links.splice(5, 1)
  assert.throws(() => validateGraph(missing), /Reconnect N-3/)
  const loop = graph()
  loop.links[0][2] = 'N-1'
  assert.throws(() => validateGraph(loop), /cycle/)
  const repeated = graph()
  repeated.links.push(['N-1', 'due', 'N-7'])
  assert.throws(() => validateGraph(repeated), /Ambiguous/)
})

test('the saved approval, decline and changed quote take distinct paths', () => {
  for (const [decision, end] of [
    ['approve', 'N-7'],
    ['reject', 'N-10'],
    ['change', 'N-11'],
  ] as const) {
    assert.equal(stage(send(example(), { type: 'decide', decision, id: 'W-42' })).id, end)
  }
  const veto = send(example(), { type: 'veto', id: 'W-42', reason: 'Cancel this purchase' })
  assert.match(stage(veto).reason, /Cancel this purchase/)
})

test('published workflow, target reply, employee handoff, evidence and version retention', () => {
  let c = example()
  const w = c.workflows[0]
  const g = workflowGraph(c, w)
  assert.equal(traceWorkflow(c, w, g, at).length, 1)
  assert.match(traceWorkflow(c, w, g, at + 86_400_001, trialFor(c, w)).at(-1)?.reason ?? '', /24 hours/)
  c = send(c, { type: 'run', revision: 5 })
  assert.equal(stage(c).id, 'prepare')
  c = turn(c)
  assert.equal(stage(c).id, 'review')
  c = turn(c)
  assert.equal(stage(c).id, 'done')
  assert.equal(stage(c, trialFor(c, c.jobs[1])).id, 'done')
  c = send(c, { type: 'decide', decision: 'approve', id: 'W-42' })
  assert.equal(stage(c).id, 'done')
  c = send(c, { type: 'assign', owner: w.owner, reviewer: w.reviewer, title: 'Stock count', csv: sample })
  assert.equal(stage(c).id, 'target')
  c = send(c, { type: 'reply', id: 'W-3', target: 12 })
  assert.equal(stage(c).id, 'prepare')
  c = turn(c)
  assert.equal(stage(c).id, 'review')
  assert.equal(stage(send(c, { type: 'veto', id: 'W-3', reason: 'Recheck' })).id, 'veto')
  c = turn(c)
  assert.equal(stage(c).id, 'done')
  assert.equal(stage(c, { ...trialFor(c, c.jobs[2]), target: '11' }).id, 'repair')
  file(c, c.jobs[2].result).author = w.owner
  assert.throws(() => stage(c), /Independent reviewer/)
})

test('a writing graph follows one correction, then acceptance or a bounded stop', () => {
  const model = 'local-test@digest'
  let c = send(undefined, { type: 'create', name: 'Station', owner: 'John', positions: 16, zone: 'UTC' })
  c = send(c, { type: 'bind', model, enabled: true })
  c = send(c, { type: 'hire', people: analysts.map((e) => ({ ...e, model })) })
  c = send(c, {
    type: 'write',
    title: 'Tea invitation',
    brief: 'Please invite people to the library for tea.',
    owner: 'E-101',
    reviewer: 'E-102',
  })
  assert.equal(stage(c).id, 'write')
  const revise = JSON.stringify({ decision: 'revise', reason: 'Please include the location.' })
  c = turn(c, 'Join us for tea.')
  assert.equal(stage(c).id, 'edit')
  c = turn(c, revise)
  assert.equal(stage(c).id, 'rewrite')
  c = turn(c, 'Join us in the library for tea.')
  assert.equal(stage(c).id, 'recheck')
  assert.equal(stage(turn(c, revise)).id, 'blocked')
  const accepted = turn(
    c,
    JSON.stringify({ decision: 'accept', reason: 'This covers all details in the brief.' }),
  )
  assert.equal(stage(accepted).id, 'done')
  file(accepted, accepted.jobs[0].feedback).author = 'E-101'
  assert.throws(() => stage(accepted), /Wrong author/)
})

test('a single employee task traces a result, retry or veto without inventory or reviewer branches', () => {
  const model = 'local-test@digest'
  let c = send(undefined, { type: 'create', name: 'Studio', owner: 'John', positions: 16, zone: 'UTC' })
  c = send(c, { type: 'bind', model, enabled: true })
  c = send(c, { type: 'hire', people: [{ ...analysts[0], model }] })
  c = send(c, { type: 'task', owner: 'E-101', brief: 'Name our next story.' })
  const task = c.jobs[0]
  const graph = workflowGraph(c, task)
  assert.equal(stage(c).id, 'work')
  assert.deepEqual(
    graph.nodes.filter((n) => n.employee).map((n) => n.employee),
    ['E-101'],
  )
  assert.doesNotMatch(JSON.stringify(graph), /stock|inventory|review/i)
  assert.throws(() => trialFor(c, task), /only available for inventory/)
  const blocked = turn(c, '')
  assert.equal(stage(blocked).id, 'blocked')
  assert.equal(stage(send(blocked, { type: 'veto', id: task.id, reason: 'Cancelled' })).id, 'veto')
  const complete = turn(send(blocked, { type: 'retryTask', id: task.id }), 'The Silent Atlas')
  assert.equal(stage(complete).id, 'done')
  assert.match(stage(complete).reason, /result.md/)
  assert.equal(jobStatus(complete.jobs[0]), 'Result returned')
  assert.equal(graph.nodes.find((n) => n.id === 'done')?.label, 'Result returned')
  assert.deepEqual(complete.turns.map(turnLabel), ['failed', 'response received'])
  file(complete, complete.jobs[0].report).author = 'E-01'
  assert.throws(() => stage(complete), /unrelated result/)
})
