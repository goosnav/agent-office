import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { budgetState, writingTokens } from '../src/core/budget'
import { checklist } from '../src/core/checklist'
import { commit } from '../src/core/company'
import { defaultGuide, observations, reviewedExamples } from '../src/core/guidance'
import { interviewBrief, interviewFields, readInterview } from '../src/core/interview'
import { sample } from '../src/core/inventory'
import {
  canRetryDispatch,
  dispatchDigest,
  dispatchFields,
  dispatchPrompt,
  nextDispatch,
  observeOutcome,
} from '../src/core/management'
import { performanceReport } from '../src/core/performance'
import { exportText } from '../src/core/report'
import { validateSnapshot } from '../src/core/restore'
import { analysts, offline } from '../src/core/team'
import {
  type Command,
  CommandSchema,
  type Company,
  CompanySchema,
  type WorkerCommand,
} from '../src/core/types'
import { ready } from '../src/core/work'

const epoch = Date.UTC(2026, 11, 21, 9)
const now = (c: Company) => c.events.at(-1)?.at ?? epoch
const model = 'local@fixture',
  manager = 'E-103',
  owner = 'E-101',
  reviewer = 'E-102'
const policy = {
  type: 'management',
  manager,
  objective: 'Help staff resolve recurring problems before the next shift.',
  enabled: true,
} as const
const stock = { type: 'assign', title: 'Carton count', owner, reviewer, csv: sample, target: 12 } as const
const brief = {
  type: 'write',
  owner,
  reviewer,
  title: 'Tea invitation',
  brief: 'Please invite everyone to tea in the library.',
} as const
const action = (action: string, recipient = '', body = 'Review carton usage before the next count.') =>
  JSON.stringify({ action, recipient, body })
const facts = (mood?: string) =>
  JSON.stringify({ available: 8, incoming: 0, target: 12, shortfall: 4, note: 'Check the storeroom.', mood })
function send(c: Company | undefined, x: Command | WorkerCommand, at = c ? now(c) + 1 : epoch) {
  return commit(c, 'c', x, at, randomUUID())
}
function team() {
  let c = send(undefined, { type: 'create', owner: 'Lee', name: 'Company', positions: 16, zone: 'UTC' })
  c = send(c, { type: 'bind', model, enabled: true })
  return send(c, {
    type: 'hire',
    people: [...analysts, { ...analysts[1], name: 'Kai', roles: ['Operations manager'] }].map((e) => ({
      ...e,
      model,
    })),
  })
}
function delivered(c: Company, output: string) {
  const j = ready(c, now(c))
  assert(j)
  const lease = randomUUID()
  return send(send(c, { type: 'claim', id: j.id, lease }), {
    type: 'finish',
    lease,
    inputTokens: 127,
    outputTokens: 60,
    output,
  })
}
function count(c: Company, target = 12, mood?: string) {
  const response = facts(mood)
    .replace('"target":12', `"target":${target}`)
    .replace('"shortfall":4', `"shortfall":${target - 8}`)
  return delivered(delivered(send(c, { ...stock, target }), response), response)
}
function start(c: Company, lease = 'm') {
  const d = nextDispatch(c, now(c))
  assert(d)
  return send(c, { type: 'dispatch', lease, id: d.id })
}
function finish(c: Company, output: string, lease = 'm') {
  return send(c, { type: 'finish', lease, output, inputTokens: 222, outputTokens: 48 })
}
const enabled = () => send(team(), policy)
const question = 'What helped or hindered the carton count?'
const answer = JSON.stringify({
  body: '  The scanner needed practice. My reviewer helped.  ',
  report: 'Task — new to the scanner. Relationships — my reviewer was supportive.',
})

function direct(c: Company = enabled()) {
  return delivered(send(c, { type: 'task', owner, brief: 'Inspect the arrival log.' }), 'West arrived first.')
}

test('A direct task returns one verified analysis to the manager with the question and a new budget hold', () => {
  const ask = 'Which entry came first?'
  const analysis = 'West unloaded at 10am.'
  let c = finish(start(direct()), action('delegate', reviewer, ask))
  c = finish(start(c, 'answer'), analysis, 'answer')
  const [first, child, follow] = c.dispatches ?? []
  assert.equal(follow.parent, child.id)
  assert.equal(follow.employee, first.employee)
  assert.equal(follow.kind, 'judgment')
  assert.equal(follow.state, 'waiting')
  assert.equal(follow.created, child.updated)
  assert.equal(follow.observed, first.observed)
  assert.deepEqual(follow.evidence, first.evidence)
  assert.equal(nextDispatch(c, now(c))?.id, follow.id)
  const prompt = dispatchPrompt(c, follow.id)
  assert(prompt.includes(ask) && prompt.includes(analysis) && prompt.includes(policy.objective))
  assert(!prompt.includes('previousAnalysis'))
  const fields = dispatchFields(c, follow.id)
  assert(fields && 'action' in fields)
  assert(!fields.action.enum.some((a) => a === 'delegate' || a === 'interview'))
  validateSnapshot(c)
  const limited = send(c, { type: 'budget', daily: 160_000, reserve: 20_000, hours: 8, burst: 4_096 })
  assert(!nextDispatch(limited, now(limited)))
  assert.throws(() => send(limited, { type: 'dispatch', id: follow.id, lease: 'early' }))
  const running = start(c, 'closing')
  assert.equal(running.turns.at(-1)?.hold?.tokens, writingTokens)
  const final = finish(running, action('message', owner, 'Use the west log.'), 'closing')
  assert.equal(final.dispatches?.[2].recipient, owner)
  assert.equal(nextDispatch(final, now(final)), undefined)
  assert.equal(final.dispatches?.length, 3)
  validateSnapshot(final)
  const recursive = finish(running, action('delegate', owner), 'closing')
  assert.equal(recursive.dispatches?.length, 3)
  assert.equal(recursive.dispatches?.[2].state, 'failed')
  assert(!nextDispatch(recursive, now(recursive)))
  const askedOwner = finish(running, action('escalate'), 'closing')
  const answered = send(askedOwner, { type: 'respond', dispatch: follow.id, body: 'Use the west log.' })
  assert(!nextDispatch(answered, now(answered)))
  validateSnapshot(answered)
  const tampered = structuredClone(c)
  const substituted = tampered.dispatches?.[1]
  assert(substituted)
  substituted.body = tampered.turns[2].response = 'East unloaded first.'
  assert.throws(() => validateSnapshot(tampered))
  const duplicate = structuredClone(c)
  const extra = { ...follow, id: 'D-4' }
  extra.digest = dispatchDigest(duplicate, extra)
  duplicate.dispatches?.push(extra)
  assert.throws(() => validateSnapshot(duplicate))
})

test('Two identical direct tasks returning out of order bind answers to the requesting decision', () => {
  let c = finish(start(direct()), action('escalate', '', 'First delivery?'))
  c = finish(start(direct(c), 'second'), action('escalate', '', 'Second delivery?'), 'second')
  c = send(c, { type: 'respond', dispatch: 'D-2', body: 'Load the blue truck.' })
  c = send(c, { type: 'respond', dispatch: 'D-1', body: 'Load the red truck.' })
  const first = dispatchPrompt(c, 'D-4')
  const second = dispatchPrompt(c, 'D-3')
  assert(first.includes('First delivery?') && first.includes('red truck') && !first.includes('blue truck'))
  assert(
    second.includes('Second delivery?') && second.includes('blue truck') && !second.includes('red truck'),
  )
  validateSnapshot(c)
})

test('A direct-task interview reaches only the manager and stops when the mandate changes', () => {
  let c = finish(start(direct()), action('interview', owner, question))
  c = finish(start(c, 'answer'), answer, 'answer')
  const follow = dispatchPrompt(c, 'D-3')
  assert(follow.includes(question) && follow.includes(JSON.parse(answer).report))
  assert.deepEqual(c.memos, [])
  const disabled = send(start(c, 'closing'), { ...policy, enabled: false })
  assert.equal(disabled.dispatches?.[2].state, 'canceled')
  assert.equal(disabled.turns.at(-1)?.status, 'unknown')
  const late = finish(disabled, action('message', reviewer), 'closing')
  assert.equal(late.dispatches?.[2].body, undefined)
  assert(late.dispatches && !canRetryDispatch(late, late.dispatches[2]))
  validateSnapshot(late)
  const changed = structuredClone(c)
  changed.turns[2].response = JSON.stringify({ ...JSON.parse(answer), report: 'Changed report.' })
  assert.throws(() => validateSnapshot(changed))
  const restored = commit(undefined, 'copy', { type: 'restore', snapshot: c }, now(c), randomUUID())
  assert.equal(restored.dispatches?.[2].state, 'canceled')
  assert.equal(nextDispatch(restored, now(c)), undefined)
})

test('Only a real answer to a current direct-task escalation returns to the manager', () => {
  const c = finish(start(direct()), action('escalate', 'E-01', 'Which dock?'))
  const item = checklist(c).find((x) => x.kind === 'escalation')
  assert(item)
  const response = { type: 'respond', dispatch: item.id, body: 'Use dock three.' } as const
  const directReply = send(c, response)
  const checklistReply = send(c, { type: 'checklist', action: 'respond', key: item.key, body: response.body })
  for (const state of [directReply, checklistReply]) {
    const prompt = dispatchPrompt(state, 'D-2')
    assert(prompt.includes('Which dock?') && prompt.includes(response.body))
    assert(!prompt.includes('previousOwnerAnswer'))
    const fields = dispatchFields(state, 'D-2')
    assert(fields && 'action' in fields && !fields.action.enum.includes('escalate'))
    assert.throws(() => send(state, response))
    validateSnapshot(state)
    const closed = finish(start(state, 'closing'), action('hold'), 'closing')
    assert.equal(nextDispatch(closed, now(closed)), undefined)
    validateSnapshot(closed)
    const repeat = finish(start(state, 'again'), action('escalate'), 'again')
    assert.equal(repeat.dispatches?.[1].state, 'failed')
  }
  const altered = structuredClone(directReply)
  assert(altered.responses)
  altered.responses[0].body = 'Another answer.'
  assert.throws(() => validateSnapshot(altered))
  const removed = send(c, { type: 'checklist', action: 'remove', key: item.key })
  const disabled = send(send(c, { ...policy, enabled: false }), response)
  const paused = send(send(c, { type: 'pause', value: true }), response)
  for (const stale of [removed, disabled, send(paused, { type: 'pause', value: false })]) {
    assert.equal(stale.responses?.length, 1)
    assert.equal(stale.dispatches?.length, 1)
    assert.equal(nextDispatch(stale, now(stale)), undefined)
    validateSnapshot(stale)
  }
})

test('A manager can ask one participating employee and retain a dated answer only for related judgments', () => {
  let c = start(count(enabled(), 12, 'frustrated'))
  const fields = dispatchFields(c, 'D-1')
  assert(fields && 'action' in fields && [...fields.action.enum].includes('interview'))
  c = finish(c, action('interview', owner, question))
  c = start(c, 'answer')
  assert.equal(c.turns.at(-1)?.hold?.tokens, writingTokens)
  assert.deepEqual(dispatchFields(c, 'D-2'), interviewFields)
  const prompt = dispatchPrompt(c, 'D-2')
  assert(prompt.includes(question))
  assert(prompt.includes('"yourID":"E-101","yourPart":"owner"'))
  assert(!prompt.includes('"reviewer":"E-102"'))
  assert(!prompt.includes(policy.objective) && !prompt.includes('frustrated'))
  c = finish(c, answer, 'answer')
  c = CompanySchema.parse(JSON.parse(JSON.stringify(c)))
  const d = c.dispatches?.[1]
  assert(d)
  assert.equal(d.kind, 'interview')
  assert.equal(d.state, 'complete')
  assert.equal(d.employee, owner)
  assert.equal(d.parent, 'D-1')
  assert.equal(d.recipient, manager)
  assert.equal(d.action, undefined)
  assert.deepEqual(d.participants, [owner, reviewer])
  assert.equal(d.digest, dispatchDigest(c, d))
  assert.equal(d.body, readInterview(answer).body)
  assert.equal(c.turns.at(-1)?.response, answer)
  assert.equal(nextDispatch(c, now(c)), undefined)
  assert.equal(c.dispatches?.length, 2)
  assert.equal(c.memos.length, 0)
  assert.equal(c.jobs.length, 1)
  const unrelated = delivered(
    delivered(send(c, brief), 'Join us for tea in the library.'),
    JSON.stringify({ decision: 'accept', reason: 'Clear invitation.' }),
  )
  assert(!dispatchPrompt(unrelated, 'D-3').includes('scanner'))
  const revised = send(c, { ...policy, objective: 'Help HR identify training needs.' })
  assert(!dispatchPrompt(count(revised, 14), 'D-3').includes('scanner'))
  c = start(count(c, 14), 'later')
  const later = dispatchPrompt(c, 'D-3')
  assert(later.includes(new Date(d.updated).toISOString()))
  assert(later.includes('W-1') && later.includes(owner))
  assert(later.includes(JSON.stringify(interviewBrief(answer))))
  c = finish(c, action('delegate', reviewer, 'Check the revised count.'), 'later')
  assert(!dispatchPrompt(c, 'D-4').includes('scanner'))
})

test('The interview roster excludes the manager, human, offline and unrelated staff but permits a collaborator', () => {
  const fourth = 'E-104'
  const base = send(enabled(), { type: 'hire', people: [{ ...analysts[0], name: 'Sam', model }] })
  const active = start(count(base))
  for (const id of [fourth, manager, 'E-01']) {
    const result = finish(active, action('interview', id, question))
    assert.equal(result.dispatches?.[0].state, 'failed')
    assert.equal(result.dispatches?.length, 1)
  }
  const self = start(count(send(team(), { ...policy, manager: owner })))
  assert.equal(finish(self, action('interview', owner, question)).dispatches?.[0].state, 'failed')
  const disconnected = structuredClone(active)
  for (const employee of disconnected.employees)
    if ([owner, reviewer].includes(employee.id)) employee.model = offline
  const fields = dispatchFields(disconnected, 'D-1')
  assert(fields && 'action' in fields && ![...fields.action.enum].includes('interview'))
  assert.equal(finish(disconnected, action('interview', owner, question)).dispatches?.[0].state, 'failed')
  const assigned = send(base, { ...stock, collaborators: [fourth] })
  const c = finish(
    start(delivered(delivered(assigned, facts()), facts())),
    action('interview', fourth, question),
  )
  const d = c.dispatches?.[1]
  assert(d)
  assert.deepEqual(d.participants, [owner, reviewer, fourth])
  assert.notEqual(dispatchDigest(c, { ...d, participants: [owner, reviewer] }), d.digest)
  assert.equal(nextDispatch(c, now(c))?.id, d.id)
  const running = start(c, 'staff')
  assert(dispatchPrompt(running, 'D-2').includes(`"yourID":"${fourth}","yourPart":"collaborator"`))
  c.jobs[0].collaborators = []
  assert.equal(nextDispatch(c, now(c)), undefined)
  running.jobs[0].collaborators = []
  assert.equal(finish(running, answer, 'staff').dispatches?.[1].state, 'failed')
})

test('Interview cancellation, malformed and belated answers never start another turn or gain authority', () => {
  const active = start(finish(start(count(enabled())), action('interview', reviewer, question)), 'staff')
  assert(dispatchPrompt(active, 'D-2').includes('"yourID":"E-102","yourPart":"reviewer"'))
  const invalid = finish(active, JSON.stringify({ action: 'delegate', recipient: owner }), 'staff')
  assert.equal(invalid.dispatches?.[1].state, 'failed')
  assert(!invalid.turns.at(-1)?.response)
  assert(!nextDispatch(invalid, now(invalid)))
  const stopped = send(active, { ...policy, enabled: false })
  assert.equal(budgetState(stopped, now(stopped)).pending, writingTokens)
  const late = finish(stopped, answer, 'staff')
  assert.equal(budgetState(late, now(late)).pending, 0)
  assert.equal(late.dispatches?.[1].state, 'canceled')
  assert(!late.dispatches?.[1].body)
  const extra = finish(
    active,
    JSON.stringify({ ...JSON.parse(answer), action: 'interview', recipient: owner }),
    'staff',
  )
  assert.equal(extra.dispatches?.length, 2)
  assert.equal(extra.dispatches?.[1].action, undefined)
  assert(!nextDispatch(extra, now(extra)))
})

test('Only the latest related interview reaches the next judgment, including after out-of-order retries', () => {
  let c = finish(start(count(enabled())), action('interview', owner, question))
  c = finish(start(c, 'first'), 'invalid', 'first')
  c = finish(start(count(c, 14), 'second'), action('interview', reviewer, question), 'second')
  assert(!dispatchPrompt(c, 'D-4').includes('previousInterview'))
  c = finish(start(c, 'reviewer'), JSON.stringify({ body: 'The ledger was hard to read.' }), 'reviewer')
  assert(dispatchPrompt(count(c, 16), 'D-5').includes('ledger'))
  c = send(c, { type: 'retryDispatch', id: 'D-2' })
  assert(!dispatchPrompt(c, 'D-2').includes('ledger'))
  c = finish(start(c, 'retry'), answer, 'retry')
  const prompt = dispatchPrompt(count(c, 16), 'D-5')
  assert(prompt.includes('scanner'))
  assert(!prompt.includes('ledger'))
})

test('No backlog. One judgment per distinct result in the current policy, independent of mood', () => {
  let c = count(team())
  assert.equal(c.dispatches, undefined)
  c = send(c, policy)
  assert.equal(nextDispatch(c, now(c)), undefined)
  c = count(c)
  assert.equal(c.dispatches?.length, 1)
  assert.equal(c.dispatches?.[0].work, 'W-2')
  assert.equal(c.dispatches?.[0].employee, manager)
  assert.deepEqual(nextDispatch(c, now(c)), { id: 'D-1', model })
  observeOutcome(c, c.jobs[1], c.jobs[1].updated)
  c = count(c, 12, 'happy')
  assert.equal(c.dispatches?.length, 1)
  c = finish(start(c), action('hold'))
  assert.equal(c.dispatches?.[0].recipient, undefined)
  assert.equal(c.dispatches?.[0].state, 'complete')
  assert.equal(nextDispatch(c, now(c)), undefined)
  const changed = count(c, 14, 'frustrated')
  assert.equal(changed.dispatches?.length, 2)
  const revised = send(c, { ...policy, objective: 'Resolve any new issues promptly.' })
  assert.equal(count(revised).dispatches?.length, 2)
})

test('One bounded delegation sends the original work and returns plain analysis only to the manager', () => {
  let c = send(enabled(), {
    type: 'memo',
    kind: 'message',
    recipient: reviewer,
    body: 'PRIVATE unrelated exchange',
  })
  c = start(count(c, 12, 'frustrated'))
  const turn = c.turns.at(-1)
  assert.equal(turn?.hold?.tokens, writingTokens)
  assert.equal(turn?.employee, manager)
  const text = dispatchPrompt(c, 'D-1')
  assert.match(text, /CARTON-1/)
  assert.match(text, /frustrated/)
  assert(text.includes(policy.objective))
  assert(!text.includes('PRIVATE unrelated exchange'))
  const fields = dispatchFields(c, 'D-1')
  assert(fields && 'recipient' in fields && 'action' in fields)
  assert(fields.recipient.enum.includes(owner))
  assert(!fields.recipient.enum.includes(manager))
  c = finish(c, action('delegate', owner, 'Explain the impact of the shortage.'))
  assert.equal(c.dispatches?.length, 2)
  c = CompanySchema.parse(JSON.parse(JSON.stringify(c)))
  const d = c.dispatches?.[1]
  assert(d)
  assert.equal(d.parent, 'D-1')
  assert.equal(d.employee, owner)
  assert.equal(d.recipient, manager)
  assert.equal(d.digest, dispatchDigest(c, d))
  c = start(c, 'delegate')
  assert.equal(dispatchFields(c, 'D-2'), undefined)
  assert.match(dispatchPrompt(c, 'D-2'), /Explain the impact/)
  c = finish(c, 'A shortage of four cartons would delay packing.', 'delegate')
  assert.equal(c.dispatches?.[1].state, 'complete')
  assert.equal(c.dispatches?.[1].action, undefined)
  assert.equal(nextDispatch(c, now(c)), undefined)
  assert.equal(c.memos.length, 1)
  assert.equal(c.jobs.length, 1)
  assert.equal(c.spent, 0)
  assert.throws(() => finish(c, 'An extra answer', 'delegate'))
  c = start(count(c, 14), 'next')
  assert.match(dispatchPrompt(c, 'D-3'), /would delay packing/)
})

test('decision excerpts leave room for local prompts without losing a verified objective', () => {
  const long = 'Provide support. '.repeat(60)
  let c = send(enabled(), { ...brief, brief: long })
  c = delivered(c, 'We are available to help. '.repeat(42))
  c = delivered(c, JSON.stringify({ decision: 'accept', reason: 'The draft matches the instructions.' }))
  const prompt = dispatchPrompt(c, 'D-1')
  const space = Buffer.byteLength(prompt) - 500
  const briefPrompt = dispatchPrompt(c, 'D-1', space)
  assert(Buffer.byteLength(briefPrompt) <= space)
  assert(briefPrompt.includes('Provide support.') && briefPrompt.includes(policy.objective))
  assert.throws(() => dispatchPrompt(c, 'D-1', 50), /context cannot fit/)
})

test('Writing records and the latest owner response reach a subsequent judgment with no response-triggered model call', () => {
  let c = send(enabled(), brief)
  c = delivered(c, 'Please join the team in the library for tea.')
  c = delivered(
    c,
    JSON.stringify({ decision: 'accept', mood: 'steady', reason: 'The invitation states where to gather.' }),
  )
  c = start(c)
  const prompt = dispatchPrompt(c, 'D-1')
  assert.match(prompt, /invite everyone/)
  assert.match(prompt, /join the team/)
  assert.match(prompt, /invitation states/)
  c = finish(c, action('escalate', 'E-01', 'Would you like an RSVP?'))
  assert.equal(c.dispatches?.[0].recipient, 'E-01')
  c = send(c, { type: 'respond', dispatch: 'D-1', body: 'No RSVP needed.' })
  assert(!nextDispatch(c, now(c)))
  assert.throws(() => send(c, { type: 'respond', dispatch: 'D-1', body: 'Repeat' }))
  c = start(count(c), 'next')
  const next = dispatchPrompt(c, 'D-2')
  assert.match(next, /No RSVP needed/)
  assert.match(next, /W-1/)
  assert(!next.includes('Please join the team in the library'))
  c = finish(c, action('message', reviewer), 'next')
  assert.equal(c.dispatches?.[1].recipient, reviewer)
  assert(!nextDispatch(c, now(c)))
})

test('Blocked preflight, repair and veto fence undelivered work and keep uncertain usage', () => {
  let c = send(enabled(), { ...stock, csv: 'bad header' })
  c = send(c, { type: 'claim', id: 'W-1', lease: 'invalid-input' })
  assert.equal(c.jobs[0].stage, 'blocked')
  assert.equal(c.dispatches?.[0].stage, 'blocked')
  const repaired = send(c, { type: 'repair', id: 'W-1', csv: sample })
  assert.equal(repaired.dispatches?.[0].state, 'canceled')
  assert.throws(() => send(repaired, { type: 'retryDispatch', id: 'D-1' }))
  c = start(c)
  c = send(c, { type: 'veto', id: 'W-1', reason: 'Stop the assignment.' })
  assert.equal(c.dispatches?.[0].state, 'canceled')
  assert.equal(budgetState(c, now(c)).pending, writingTokens)
  c = finish(c, action('delegate', owner))
  assert.equal(budgetState(c, now(c)).pending, 0)
  assert.equal(c.dispatches?.length, 1)
  assert.equal(c.dispatches?.[0].body, undefined)
})

test('Authority, current source, current policy and connected models are checked at both dispatch boundaries', () => {
  assert.throws(() => send(send(undefined, { type: 'example' }), policy))
  assert.throws(() => send(team(), { ...policy, manager: 'E-01' }))
  assert.throws(() => send(send(team(), { type: 'pause', id: manager, value: true }), policy))
  assert.throws(() => send(send(team(), { type: 'bind', model, enabled: false }), policy))
  assert(!CommandSchema.safeParse({ ...policy, objective: '  ' }).success)
  assert(!CommandSchema.safeParse({ ...policy, external: true }).success)
  const queued = count(enabled())
  const waiting = structuredClone(queued)
  waiting.files[0].body = 'altered after verification'
  assert.equal(nextDispatch(waiting, now(waiting)), undefined)
  assert.throws(() => send(waiting, { type: 'dispatch', id: 'D-1', lease: 'bad' }))
  const active = start(queued)
  for (const change of [
    (c: Company) => {
      c.files[0].body = 'changed'
    },
    (c: Company) => {
      c.employees[3].revision++
    },
    (c: Company) => {
      c.employees[1].model = offline
    },
    (c: Company) => {
      c.models = []
    },
  ]) {
    const copy = structuredClone(active)
    change(copy)
    const stopped = finish(copy, action('delegate', owner))
    assert.equal(stopped.dispatches?.[0].state, 'failed')
    assert.equal(stopped.dispatches?.length, 1)
  }
  for (const x of [
    { ...policy, enabled: false },
    { type: 'pause', value: true },
    { type: 'bind', model, enabled: false },
  ] as const) {
    const canceled = send(active, x)
    assert.equal(canceled.dispatches?.[0].state, 'canceled')
    assert.equal(canceled.turns.at(-1)?.status, 'unknown')
    assert(!nextDispatch(canceled, now(canceled)))
  }
})

test('No external operations, self-delegation, extra fields, automatic retries or duplicate attempts', () => {
  let c = count(enabled(), 12, 'stuck')
  c = send(c, { type: 'dispatch', id: 'D-1', lease: 'a' }, now(c) + 8 * 86_400_000)
  assert(!dispatchPrompt(c, 'D-1').includes('"stuck"'))
  assert.throws(() => send(c, { type: 'dispatch', id: 'D-1', lease: 'b' }))
  c = finish(c, action('email', owner), 'a')
  assert.equal(c.dispatches?.[0].state, 'failed')
  assert(!nextDispatch(c, now(c)))
  c = send(c, { type: 'retryDispatch', id: 'D-1' })
  c = finish(start(c, 'b'), action('delegate', manager), 'b')
  c = send(c, { type: 'retryDispatch', id: 'D-1' })
  c = finish(
    start(c, 'c'),
    JSON.stringify({ action: 'hold', body: 'notice', recipient: '', extra: true }),
    'c',
  )
  const d = c.dispatches?.[0]
  assert(d && !canRetryDispatch(c, d))
  assert.throws(() => send(c, { type: 'retryDispatch', id: 'D-1' }))
  assert.equal(c.dispatches?.length, 1)
  assert.equal(c.memos.length, 0)
})

test('The ordinary company allowance gates each attempt. Late receipts cannot finish a replacement or trigger a child.', () => {
  let c = count(enabled())
  const limits = { type: 'budget', daily: 160_000, reserve: 20_000, hours: 8, burst: 4_096 } as const
  c = send(c, limits)
  assert.equal(nextDispatch(c, now(c)), undefined)
  assert.throws(() => send(c, { type: 'dispatch', id: 'D-1', lease: 'early' }))
  c = send(c, { ...limits, burst: 32_768 })
  c = start(c, 'old')
  c = send(c, { type: 'cancelDispatch', id: 'D-1' })
  assert.equal(budgetState(c, now(c)).pending, writingTokens)
  c = send(c, { type: 'retryDispatch', id: 'D-1' })
  c = start(c, 'replacement')
  assert.equal(budgetState(c, now(c)).pending, 2 * writingTokens)
  c = finish(c, action('delegate', owner), 'old')
  assert.equal(c.dispatches?.[0].lease, 'replacement')
  assert.equal(c.dispatches?.length, 1)
  assert.equal(budgetState(c, now(c)).pending, writingTokens)
  c = finish(c, action('hold'), 'replacement')
  assert.equal(c.dispatches?.[0].action, 'hold')
  assert.equal(c.dispatches?.length, 1)
  assert.equal(budgetState(c, now(c)).pending, 0)
})

test('An interrupted child has no action authority and no automatic re-dispatch after restart', () => {
  let c = finish(start(count(enabled())), action('delegate', owner))
  c = start(c, 'child')
  c = send(c, { type: 'interrupt', lease: 'child', reason: 'Runner restarted' })
  c = CompanySchema.parse(JSON.parse(JSON.stringify(c)))
  assert.equal(nextDispatch(c, now(c)), undefined)
  assert.equal(c.dispatches?.[0].state, 'complete')
  assert.equal(c.dispatches?.[1].state, 'canceled')
  c = send(c, { type: 'retryDispatch', id: 'D-2' })
  c = start(c, 'again')
  c = finish(c, action('delegate', reviewer), 'again')
  assert.equal(c.dispatches?.length, 2)
  assert.equal(c.dispatches?.[1].action, undefined)
  assert.equal(nextDispatch(c, now(c)), undefined)
})

test('A manager can step straight back or use a different method without changing the employee harness', () => {
  const guide = 'Consider the cost of delay. Leave the choice to the author.'
  let c = count(send(team(), { ...policy, guidance: guide }))
  assert.equal(c.management?.[0].guidance, guide)
  const text = dispatchPrompt(c, 'D-1')
  assert(text.includes(guide))
  assert(!text.includes(defaultGuide))
  assert(!text.includes('reviewedWorkWithSameTitle'))
  const note = 'Miles checked the count with Julian. He can run the next count independently.'
  const result = JSON.stringify({
    action: 'message',
    recipient: owner,
    body: 'Thanks for checking.',
    observation: note,
  })
  c = finish(start(c), result)
  const [n] = observations(c, owner)
  assert.deepEqual([n.work, n.manager, n.employee, n.body], ['W-1', manager, owner, note])
  assert.equal(observations(c, reviewer).length, 0)
  assert.equal(c.dispatches?.[0].body, 'Thanks for checking.')
  assert.equal(c.dispatches?.length, 1)
  assert.equal(nextDispatch(c, now(c)), undefined)
  assert.equal(c.jobs[0].stage, 'complete')
  const tampered = structuredClone(c)
  if (tampered.management) tampered.management[0].guidance = 'Something else'
  assert(tampered.dispatches)
  assert.notEqual(dispatchDigest(tampered, tampered.dispatches[0]), c.dispatches?.[0].digest)
  const revised = send(c, { ...policy, guidance: '' })
  const disabled = count(revised, 16)
  assert(!dispatchPrompt(disabled, 'D-2').includes(guide))
  assert(!('observation' in (dispatchFields(disabled, 'D-2') ?? {})))
  assert(!CommandSchema.safeParse({ ...policy, guidance: 'x'.repeat(1801) }).success)
})
test('A manager gets at most two matching recent reviewed examples, never a required stage', () => {
  let c = enabled()
  for (const target of [12, 13, 14, 15]) c = count(c, target)
  const j = c.jobs[3]
  const examples = reviewedExamples(c, j, now(c))
  assert.deepEqual(
    examples?.map((e) => e.work),
    ['W-3', 'W-2'],
  )
  assert(!reviewedExamples(c, { ...j, title: 'Other work' }, now(c)))
  assert(!reviewedExamples(c, { ...j, owner: reviewer }, now(c)))
  assert(!reviewedExamples(c, j, now(c) + 31 * 86400000))
  const prompt = dispatchPrompt(c, 'D-4')
  assert(prompt.includes(defaultGuide))
  assert(prompt.includes(JSON.stringify(examples)))
  assert(!prompt.includes('W-1'))
  assert(!prompt.includes('previousInterview'))
})
test('Paused manager leaves a skipped review receipt and cannot trigger a hidden backlog', () => {
  let c = count(send(enabled(), { type: 'pause', id: manager, value: true }))
  assert.equal(c.jobs[0].stage, 'complete')
  assert.match(c.events.at(-1)?.description ?? '', /Skipped review.*W-1.*E-103/)
  c = send(c, { type: 'pause', id: manager, value: false })
  assert(!nextDispatch(c, now(c)))
  assert.equal(count(c, 15).dispatches?.[0].work, 'W-2')
})

test('An omitted or unusable private report cannot block a valid action or leak into its message', () => {
  for (const observation of [undefined, 42, { action: 'delegate' }, 'a'.repeat(601)]) {
    const c = finish(
      start(count(enabled())),
      JSON.stringify({ action: 'message', recipient: owner, body: 'Thanks.', observation }),
    )
    assert.equal(c.jobs[0].stage, 'complete')
    assert.deepEqual(
      c.dispatches?.map((d) => [d.state, d.body]),
      [['complete', 'Thanks.']],
    )
    assert.equal(observations(c, owner).length, 0)
  }
  const blank = count(send(team(), { ...policy, guidance: '' }))
  const c = finish(
    start(blank),
    JSON.stringify({ action: 'hold', recipient: '', body: 'Recorded.', observation: 'Unrequested.' }),
  )
  assert.equal(c.dispatches?.[0].state, 'complete')
  assert.equal(observations(c, owner).length, 0)
})

test('optional manager review is metered, backed by receipts, and included only in the guest report', () => {
  const meetingPolicy = { ...policy, allowMeetings: true }
  let c = start(count(send(team(), meetingPolicy)))
  assert.match(dispatchPrompt(c, 'D-1'), /private review/)
  c = finish(c, action('meeting', owner, question))
  assert.equal(c.meetings?.[0].origin, 'D-1')
  validateSnapshot(c)
  for (const [index, line] of [
    question,
    'A shorter checklist would help me.',
    'Try a shorter checklist.',
  ].entries()) {
    const lease = randomUUID()
    c = finish(
      send(c, { type: 'speak', id: 'R-1', index, lease }),
      JSON.stringify({ body: line, next: [owner, manager, ''][index] }),
      lease,
    )
  }
  const backup = validateSnapshot(JSON.parse(JSON.stringify(c)))
  for (const e of backup.employees) {
    const report = exportText(backup, e, performanceReport(backup, e.id, now(c)), now(c))
    assert.equal(report.includes('A shorter checklist'), e.id === owner)
  }
  const m = backup.meetings?.[0]
  assert(m)
  m.lines[1].body = 'Altered.'
  assert.throws(() => validateSnapshot(backup), /meeting record/)
})

test('manager cannot convene a meeting without consent or continue one once it is revoked', () => {
  const denied = finish(start(count(enabled())), action('meeting', owner))
  assert.equal(denied.dispatches?.[0].state, 'failed')
  assert(!denied.meetings?.length)
  const allow = () => start(count(send(team(), { ...policy, allowMeetings: true })))
  assert(!finish(allow(), action('meeting', manager)).meetings?.length)
  const c = finish(allow(), action('meeting', 'team'))
  assert.deepEqual(c.meetings?.[0].guests.sort(), [owner, reviewer])
  validateSnapshot(c)
  const revoked = send(c, policy)
  assert.equal(revoked.meetings?.[0].state, 'canceled')
  validateSnapshot(revoked)
})

test('A task review includes only the delivered revisions and pins them during delegated analysis', () => {
  let c = send(enabled(), { type: 'task', owner, brief: 'Prepare a plain checklist and floor notes.' })
  c = delivered(c, '@tools/save notes.txt\nSuperseded details')
  assert(!c.dispatches?.length)
  c = delivered(c, '@tools/save notes.txt\nBlue hall')
  c = delivered(c, '@tools/save checklist.md\nCheck the left door')
  c = delivered(c, 'Both files are ready.')
  const review = c.dispatches?.[0]
  assert(review)
  assert.deepEqual(review.evidence, ['F-1', 'F-5', 'F-3', 'F-4'])
  const prompt = dispatchPrompt(c, review.id)
  assert(prompt.includes('Blue hall') && prompt.includes('Check the left door'))
  assert(!prompt.includes('Superseded details'))
  validateSnapshot(c)
  c = finish(start(c), action('delegate', reviewer, 'Which room needs a check?'))
  const child = c.dispatches?.[1]
  assert(child)
  assert.deepEqual(child.evidence, review.evidence)
  assert(dispatchPrompt(c, child.id).includes('Blue hall'))
  validateSnapshot(c)
  child.evidence[2] = 'F-2'
  child.digest = dispatchDigest(c, child)
  assert.throws(() => validateSnapshot(c))
})

const register =
  'Birmingham, archived, Q2\n'.repeat(55) +
  'MÉRÍDIAN ✦, settlement (2.8), code LK-91507\n' +
  'Dublin, closed, Q3\n'.repeat(70) +
  'Final total: 928 units'
function submitted(record = register) {
  let c = send(enabled(), { type: 'task', owner, brief: 'Check two releases for the July meeting.' })
  c = delivered(c, '@tools/save export.csv\nOld settlement: LK-10284')
  c = delivered(c, '@tools/save export.csv\n' + record)
  return delivered(c, 'Revised export saved.')
}

test('A manager reads more evidence on demand and delegates without forwarding private searches', () => {
  let c = submitted()
  const base = dispatchPrompt(c, 'D-1')
  assert(base.includes('inspect') && base.includes('export.csv'))
  assert.doesNotMatch(base, /LK-91507|LK-10284|928 units/)
  const fields = dispatchFields(c, 'D-1')
  assert(fields && 'action' in fields && fields.action.enum.includes('inspect'))
  assert(fields.recipient.enum.includes('F-3') && !fields.recipient.enum.includes('F-2'))
  const read = (query: string, lease: string) => {
    c = finish(start(c, lease), action('inspect', 'F-3', query), lease)
    validateSnapshot(c)
    assert.equal(c.dispatches?.[0].state, 'waiting')
    assert(!c.dispatches?.[0].body && !c.dispatches?.[0].action)
    assert.equal(c.turns.at(-1)?.hold?.tokens, writingTokens)
    assert.equal(c.events.at(-1)?.inspection?.lease, lease)
    assert.deepEqual(observations(c), [])
    return dispatchPrompt(c, 'D-1')
  }
  const noMatch = read('find settlement (2.9)', 'missing')
  assert(noMatch.includes('"matched":false'))
  assert(!noMatch.includes('LK-91507'))
  const found = read('find MÉRÍDIAN ✦', 'paid')
  assert.match(found, /LK-91507/)
  assert(!found.includes('LK-10284'))
  const checked = read('last', 'total')
  assert.match(checked, /928 units/)
  assert.match(checked, /No reads remain/)
  const closed = dispatchFields(c, 'D-1')
  assert(closed && 'action' in closed && !closed.action.enum.includes('inspect'))
  const over = finish(start(c, 'over'), action('inspect', 'F-3', '2'), 'over')
  assert.equal(over.dispatches?.[0].state, 'failed')
  assert.equal(over.turns.at(-1)?.status, 'failed')
  assert(!over.turns.at(-1)?.response)
  validateSnapshot(over)
  c = finish(start(c), action('delegate', reviewer, 'Independently check the settlement.'), 'm')
  const fresh = dispatchPrompt(c, 'D-2')
  assert.doesNotMatch(fresh, /LK-91507|2\.9|928 units/)
  assert.match(fresh, /@tools\/evidence/)
  c = finish(start(c, 'read'), '@tools/evidence F-3 find settlement (2.8)', 'read')
  assert.equal(c.dispatches?.length, 2)
  assert.match(dispatchPrompt(c, 'D-2'), /LK-91507/)
  assert(!c.dispatches?.[1].body)
  c = finish(start(c, 'report'), 'Verified the settlement in F-3.', 'report')
  assert.equal(c.dispatches?.length, 3)
  const follow = dispatchPrompt(c, 'D-3')
  assert(follow.includes('Verified the settlement in F-3.'))
  assert.doesNotMatch(follow, /LK-91507|2\.9|928 units/)
  c = finish(start(c, 'final'), action('hold', '', 'Review complete.'), 'final')
  assert.equal(c.dispatches?.[2].state, 'complete')
  assert(!nextDispatch(c, now(c)))
  validateSnapshot(c)
})

test('A review cannot open a superseded file, another assignment, a path or an invented ID', () => {
  const c = delivered(send(submitted(), { type: 'task', owner, brief: 'Unrelated.' }), 'Another result.')
  for (const id of ['F-2', 'F-6', 'F-400', 'library/brief.md', '../desk']) {
    const denied = finish(start(c), action('inspect', id, 'last'))
    assert.equal(denied.dispatches?.[0].state, 'failed', id)
    assert(!denied.turns.at(-1)?.observation)
    assert(!denied.turns.at(-1)?.response)
    validateSnapshot(denied)
  }
  for (const query of ['0', 'page 900', 'find', 'find ' + 'x'.repeat(162), 'find bearer abcdefgh123']) {
    const denied = finish(start(c), action('inspect', 'F-3', query))
    assert.equal(denied.dispatches?.[0].state, 'failed', query)
    assert(!denied.turns.at(-1)?.response)
  }
  const answer = finish(start(count(enabled())), action('inspect', 'F-1', 'last'))
  assert.equal(answer.dispatches?.[0].state, 'failed')
  validateSnapshot(answer)
})

test('Page offsets preserve exact UTF-8 data and protect the latest passage in a small review window', () => {
  const data = '©東𠮷bb'.repeat(230) + 'last count 21'
  let c = submitted(data)
  for (const page of ['1', 'page 2', 'last']) {
    const lease = randomUUID()
    c = finish(start(c, lease), action('inspect', 'F-3', page), lease)
    const { text, offset } = JSON.parse(c.turns.at(-1)?.observation ?? '{}')
    assert(!text.includes('\uFFFD') && text.isWellFormed())
    assert.equal(
      Buffer.from(data)
        .subarray(offset, offset + Buffer.byteLength(text))
        .toString(),
      text,
    )
    const prompt = dispatchPrompt(c, 'D-1', 4050)
    assert(Buffer.byteLength(prompt) <= 4050)
    assert(prompt.includes(text) && prompt.includes(policy.objective))
  }
  assert.match(dispatchPrompt(c, 'D-1'), /last count 21/)
  validateSnapshot(c)
})
