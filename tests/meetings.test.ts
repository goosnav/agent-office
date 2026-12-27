import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState, preflightFailure, writingTokens } from '../src/core/budget'
import { commit } from '../src/core/company'
import { meetingDeadline, meetingPrompt, nextMeeting } from '../src/core/meetings'
import { analysts, offline } from '../src/core/team'
import { type Command, CommandSchema, type Company, type WorkerCommand } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'fixture:1b', digest: 'a'.repeat(64), size: 15_000_000 }
const model = `${local.name}@${local.digest}`
const chair = 'E-101',
  guest = 'E-102'
const people = [...analysts, { ...analysts[1], name: 'James' }].map((p) => ({ ...p, model }))
const setup = {
  type: 'create',
  owner: 'Adam',
  name: 'Depot',
  positions: 16,
  purpose: 'Coordinate the depot.',
  zone: 'UTC',
  model,
  people,
} as const
const meet = { type: 'meet' as const, chair, guests: [guest], agenda: 'How can we improve handoffs?' }
const speak = (index = 0, lease = 'turn') => ({ type: 'speak', id: 'R-1', index, lease }) as const
const finish = (output: string, lease = 'turn') =>
  ({ type: 'finish', lease, inputTokens: 100, outputTokens: 20, output }) as const
const office = () => commit(undefined, randomUUID(), setup, Date.now(), randomUUID())
const apply = (c: Company, x: Command | WorkerCommand, at = Date.now()) =>
  commit(c, c.id, x, at, randomUUID())

function disk(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-meeting-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  store.apply({ company, expected: 0, command: setup, request: randomUUID() })
  return {
    company,
    get store() {
      return store
    },
    get c() {
      return store.get(company)
    },
    send(command: Command) {
      return store.apply({ company, expected: store.get(company).revision, command, request: randomUUID() })
        .snapshot
    },
    reopen() {
      store.close()
      store = new Store(root)
      return store.get(company)
    },
  }
}

test('the chair opens, every guest gets one metered voice, and only the chair closes with minutes', async (t) => {
  const f = disk(t)
  const folder = f.store.workspace(f.company).path
  assert(folder)
  writeFileSync(join(folder, 'prompts', 'meeting.md'), 'One point at a time.')
  writeFileSync(join(folder, 'desks', guest, 'context.md'), 'I work afternoons.')
  const inputs: string[] = []
  const replies = ['  What about the afternoon shift?  ', 'No input.', 'Ask the second shift for feedback.']
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    const body = JSON.parse(String(init.body))
    assert.equal(body.format, undefined)
    assert.equal(body.options.num_predict, 512)
    assert.equal(body.options.num_ctx, 8192)
    inputs.push(body.prompt)
    return Response.json({
      done: true,
      response: replies[inputs.length - 1],
      prompt_eval_count: 100,
      eval_count: 20,
    })
  })
  f.send(meet)
  assert.equal(f.reopen().meetings?.[0].state, 'waiting')
  const scheduler = new Scheduler(f.store)
  scheduler.visit(f.company)
  for (let i = 0; i < 4; i++) await scheduler.tick()
  const c = f.reopen()
  const meeting = c.meetings?.[0]
  assert.equal(meeting?.state, 'complete')
  assert.equal(inputs.length, 3)
  assert(
    inputs.every(
      (input) =>
        input.includes(setup.purpose) &&
        input.includes(meet.agenda) &&
        input.includes('One point at a time.'),
    ),
  )
  assert(inputs[0].includes(people[0].personality))
  assert(inputs[1].includes(replies[0].trim()) && inputs[1].includes(people[1].personality))
  assert(inputs[2].includes(replies[1]) && inputs[2].includes('minutes'))
  assert(inputs[1].endsWith('Do not mention other speakers.'))
  assert(inputs[1].split('\n').at(-1)?.includes(`"${people[1].name}" (${guest})`))
  assert(inputs[2].includes('only the recorded priorRemarks'))
  assert(inputs[2].includes('No new decisions'))
  assert.deepEqual(
    inputs.map((input) => input.includes('I work afternoons.')),
    [false, true, false],
  )
  assert.deepEqual(
    meeting?.lines.map((l) => l.employee),
    [chair, guest, chair],
  )
  assert.deepEqual(
    meeting?.lines.map((l) => l.body),
    replies.map((r) => r.trim()),
  )
  assert.deepEqual(
    c.turns.map((t) => t.response),
    replies,
  )
  assert(
    c.turns.every(
      (t) =>
        t.work === 'R-1' &&
        t.status === 'verified' &&
        t.contextDigest &&
        t.hold?.tokens === writingTokens &&
        t.hold.protected === 0 &&
        !t.mood,
    ),
  )
  assert.equal(budgetState(c, Date.now()).spent, 360)
  assert.equal(c.jobs.length, 0)
  assert.equal(c.memos.length, 0)
  const record = (id: string) => join(folder, 'desks', id, 'messages', 'R-1.txt')
  assert.equal(readFileSync(record(chair), 'utf8'), readFileSync(record(guest), 'utf8'))
  assert(!existsSync(record('E-103')))
})

test('strict attendance, no overlapping invitations, duplicate starts or stale replies', () => {
  const c = office()
  for (const change of [
    { guests: [] },
    { guests: [guest, guest] },
    { guests: [chair] },
    { chair: 'E-01' },
    { chair: 'missing' },
    { agenda: ' ' },
    { agenda: 'x'.repeat(1201) },
    { work: 'W-999' },
  ])
    assert.throws(() => apply(c, { ...meet, ...change }))
  assert.throws(() => CommandSchema.parse({ ...meet, origin: 'D-1' }))
  assert.throws(() => CommandSchema.parse(speak()))
  for (const invalid of [
    apply(c, { type: 'pause', id: guest, value: true }),
    apply(c, { type: 'edit', id: guest, ...people[1], model: offline }),
    apply(c, { type: 'bind', enabled: false, model }),
  ])
    assert.throws(() => apply(invalid, meet))
  const booked = apply(c, meet)
  assert.throws(() => apply(booked, { ...meet, chair: 'E-103' }))
  assert.throws(() => apply(booked, speak(1)))
  const running = apply(booked, speak())
  assert.throws(() => apply(running, speak(0, 'second')))
  assert.throws(() => apply(running, finish('Invented', 'different')))
  const waiting = apply(running, finish('Thoughts?'))
  assert.throws(() => apply(waiting, finish('Changed.')))
  assert.throws(() => apply(waiting, speak(0, 'second')))
  assert.throws(() => apply(waiting, speak(1)))
  assert.equal(waiting.meetings?.[0].lines.length, 1)
  assert.equal(waiting.turns.length, 1)
})

test('cancellation, membership changes and restart fence the current speaker, allowing only late accounting', (t) => {
  const f = disk(t)
  f.send(meet)
  const speaking = f.store.step(f.company, speak())
  const stops: Command[] = [
    { type: 'pause', id: guest, value: true },
    { type: 'pause', value: true },
    { type: 'bind', model, enabled: false },
    { type: 'retire', id: guest },
    { type: 'edit', id: guest, ...people[1], name: 'Robert' },
    { type: 'transfer', id: guest, swap: false },
    { type: 'memo', kind: 'address', body: 'All hands.' },
    { type: 'endMeeting', id: 'R-1' },
  ]
  const reopened = f.reopen()
  assert.match(reopened.meetings?.[0].failure ?? '', /restarted/)
  for (const c of [reopened, ...stops.map((x) => apply(speaking, x))]) {
    assert.equal(c.meetings?.[0].state, 'canceled')
    assert.equal(c.turns[0].status, 'unknown')
    assert.equal(budgetState(c, Date.now()).pending, writingTokens)
    const late = apply(c, finish('Do not publish.'))
    assert.equal(late.turns[0].status, 'failed')
    assert.equal(late.turns[0].response, undefined)
    assert.equal(late.meetings?.[0].lines.length, 0)
    assert.equal(budgetState(late, Date.now()).spent, 120)
    assert.throws(() => apply(late, finish('Still canceled.')))
  }
})

test('invalid or unmetered contributions fail closed while confirmed preflight failures settle at zero', () => {
  const c = apply(apply(office(), meet), speak())
  for (const failure of [
    finish('   '),
    finish('x\0'),
    finish('\ud800'),
    finish('x'.repeat(2001)),
    { ...finish('Over'), outputTokens: 513 },
    { ...finish('Over'), inputTokens: 8193 },
  ]) {
    const stopped = apply(c, failure)
    assert.equal(stopped.meetings?.[0].state, 'failed')
    assert.equal(stopped.turns[0].response, undefined)
    assert.equal(stopped.turns[0].status, 'failed')
    assert(!nextMeeting(stopped, Date.now()))
  }
  assert.equal(apply(c, finish('Late'), c.turns[0].started + 90001).meetings?.[0].state, 'failed')
  const missing = apply(c, { type: 'finish', lease: 'turn', output: 'No meter.' })
  assert.equal(budgetState(missing, Date.now()).pending, writingTokens)
  assert.equal(missing.turns[0].status, 'unknown')
  const unsent = apply(c, preflightFailure('turn', 'Offline'))
  assert.equal(unsent.meetings?.[0].state, 'failed')
  assert.equal(budgetState(unsent, Date.now()).pending, 0)
})

test('protected review tokens cannot fund meetings and idle invitations expire without any call', async (t) => {
  const f = disk(t)
  f.send({ type: 'budget', daily: writingTokens, reserve: 1, burst: writingTokens, hours: 1 })
  const c = f.send(meet)
  const m = c.meetings?.[0]
  assert(m)
  assert.equal(nextMeeting(c, Date.now()), undefined)
  assert.throws(() => apply(c, speak()))
  assert.throws(() => apply(c, { type: 'expireMeeting', id: m.id }))
  const scheduler = new Scheduler(f.store)
  await scheduler.tick(meetingDeadline(m))
  assert.equal(f.c.meetings?.[0].state, 'canceled')
  assert.equal(f.c.turns.length, 0)
})

test('only explicit outcome facts reach the meeting, and reopened work cancels pending reviews', () => {
  let c = apply(office(), {
    type: 'write',
    owner: chair,
    reviewer: guest,
    title: 'Notice',
    brief: 'Personal brief for the author.',
  })
  const review = { ...meet, work: 'W-1' }
  assert.throws(() => apply(c, review))
  c = apply(c, { type: 'claim', id: 'W-1', lease: 'draft' })
  const blocked = apply(c, {
    type: 'finish',
    lease: 'draft',
    error: 'Private error details.',
    inputTokens: 12,
    outputTokens: 10,
  })
  const reviewBlocked = apply(apply(blocked, review), speak())
  assert(!meetingPrompt(reviewBlocked, 'R-1').includes('Private error details.'))
  assert.equal(apply(reviewBlocked, { type: 'retryWriting', id: 'W-1' }).meetings?.[0].state, 'canceled')
  c = apply(c, finish('Original author draft.', 'draft'))
  c = apply(c, { type: 'claim', id: 'W-1', lease: 'edit' })
  c = apply(
    c,
    finish(
      JSON.stringify({ decision: 'accept', reason: 'Glanceable and clear.', mood: 'frustrated' }),
      'edit',
    ),
  )
  c = apply(c, { type: 'memo', recipient: chair, kind: 'message', body: 'Confidential discussion.' })
  const prompt = meetingPrompt(apply(apply(c, review), speak()), 'R-1')
  assert(prompt.includes('Glanceable and clear.') && prompt.includes('Notice') && prompt.includes('complete'))
  for (const hidden of [
    'Personal brief',
    'Original author draft',
    'frustrated',
    'Confidential discussion',
    'SHA-256',
  ])
    assert(!prompt.includes(hidden))
  assert(!meetingPrompt(apply(apply(c, meet), speak()), 'R-1').includes('Notice'))
})

test('a full office has 63 distinct speakers and 64 bounded contributions', () => {
  const create = { ...setup, positions: 64 as const, people: [] }
  const team = Array.from({ length: 63 }, (_, i) => ({
    ...people[0],
    name: `Robert ${i}`,
    roles: [i < 14 ? 'Manager' : i === 62 ? 'Reception' : 'Analyst'],
  }))
  let c = commit(undefined, randomUUID(), create, Date.now(), randomUUID())
  c = apply(c, { type: 'hire', people: team })
  const members = c.employees.slice(1).map((e) => e.id)
  c = apply(c, { ...meet, guests: members.slice(1) })
  for (const [index, id] of [...members, chair].entries()) {
    const lease = `turn-${index}`
    c = apply(c, speak(index, lease))
    assert.equal(c.turns.at(-1)?.employee, id)
    const prompt = meetingPrompt(c, 'R-1')
    assert(Buffer.byteLength(prompt) <= 7300)
    if (index) assert(prompt.includes(`point-${index - 1} `))
    c = apply(c, finish(`point-${index} ${'索'.repeat(1980)}`, lease))
  }
  assert.equal(c.meetings?.[0].state, 'complete')
  assert.equal(c.turns.length, 64)
  assert.equal(nextMeeting(c, Date.now()), undefined)
})

test('a review copy keeps ordered lines and charges but fences waiting and active turns', () => {
  const restore = (snapshot: Company) =>
    commit(undefined, randomUUID(), { type: 'restore', snapshot }, Date.now(), randomUUID())
  const opened = apply(apply(apply(office(), meet), speak()), finish('What needs attention?'))
  const running = apply(opened, speak(1, 'guest'))
  const waiting = apply(running, finish('No comments.', 'guest'))
  const closed = apply(apply(waiting, speak(2, 'minutes')), finish('No further concerns.', 'minutes'))
  for (const c of [opened, running, waiting, closed]) {
    const copy = restore(c)
    assert.equal(copy.reviewOnly, true)
    assert.equal(copy.meetings?.[0].state, c === closed ? 'complete' : 'canceled')
    assert.deepEqual(copy.meetings?.[0].lines, c.meetings?.[0].lines)
    assert(!nextMeeting(copy, Date.now()))
    assert.equal(budgetState(copy, Date.now()).pending, c === running ? writingTokens : 0)
  }
  for (const alter of [
    (m: Company) => {
      m.turns[1].response = 'Other reply.'
    },
    (m: Company) => {
      m.turns[0].employee = guest
    },
    (m: Company) => {
      m.turns[2].mood = 'happy'
    },
    (m: Company) => {
      m.meetings?.[0].lines.reverse()
    },
    (m: Company) => {
      m.meetings?.[0].guests.push(guest)
    },
    (m: Company) => {
      m.turns[0].work = 'R-2'
    },
  ]) {
    const copy = structuredClone(closed)
    alter(copy)
    assert.throws(() => restore(copy))
  }
})

test('a second scheduler tick and a concurrent question cannot compete with an active meeting turn', async (t) => {
  const f = disk(t)
  f.send(meet)
  const scheduler = new Scheduler(f.store)
  scheduler.visit(f.company)
  let lookups = 0
  const { promise, resolve } = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    lookups++
    assert(url.endsWith('/tags'))
    return promise
  })
  const pending = scheduler.tick()
  const current = f.send({ type: 'ask', recipient: chair, body: 'Any questions?' })
  assert.equal(current.meetings?.[0].state, 'running')
  assert.throws(() => f.store.step(f.company, { type: 'answer', id: 'M-1', lease: 'rival' }))
  await scheduler.tick()
  assert.equal(f.c.turns.length, 1)
  f.send({ type: 'endMeeting', id: 'R-1' })
  scheduler.fence()
  resolve(Response.json({ models: [local] }))
  await pending
  assert.equal(lookups, 1)
  assert.equal(f.c.meetings?.[0].state, 'canceled')
  assert.equal(f.c.turns[0].input, 0)
  assert.equal(f.c.turns[0].output, 0)
  assert.equal(f.c.meetings?.[0].lines.length, 0)
})

test('blocked discussions share fixed inventory validation without revealing source values or arbitrary diagnostics', () => {
  const c = apply(office(), {
    type: 'assign',
    owner: chair,
    reviewer: guest,
    title: 'Monthly count',
    csv: 'sku,location,available,order_id,incoming\nPRIVATE-SKU,West,,,0\n',
    target: 12,
  })
  const blocked = apply(c, { type: 'claim', id: 'W-1', lease: 'private' })
  assert.equal(blocked.jobs[0].stage, 'blocked')
  const prompt = (job: Company) => meetingPrompt(apply(apply(job, { ...meet, work: 'W-1' }), speak()), 'R-1')
  assert.match(prompt(blocked), /Missing or invalid available count/)
  assert.doesNotMatch(prompt(blocked), /PRIVATE-SKU/)
  blocked.jobs[0].reason = 'Conflicting quantities for order PRIVATE-ORDER'
  assert.doesNotMatch(prompt(blocked), /PRIVATE-ORDER/)
  assert.match(prompt(blocked), /Cause unknown/)
})
