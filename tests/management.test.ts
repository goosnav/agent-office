import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { budgetState, writingTokens } from '../src/core/budget'
import { commit } from '../src/core/company'
import { sample } from '../src/core/inventory'
import {
  canRetryDispatch,
  dispatchDigest,
  dispatchFields,
  dispatchPrompt,
  nextDispatch,
  observeOutcome,
} from '../src/core/management'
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
  assert(fields?.recipient.enum.includes(owner))
  assert(!fields?.recipient.enum.includes(manager))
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
