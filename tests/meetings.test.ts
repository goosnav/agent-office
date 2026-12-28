import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState, preflightFailure, writingTokens } from '../src/core/budget'
import { commit } from '../src/core/company'
import {
  authorizeMeeting,
  canInterject,
  meetingDeadline,
  meetingFieldsFor,
  meetingLimit,
  meetingPrompt,
  meetingQueue,
  meetingSpeaker,
  meetingTranscript,
  nextMeeting,
} from '../src/core/meetings'
import { validateSnapshot } from '../src/core/restore'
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
const speech = (body: string, next: string) => JSON.stringify({ body, next })
const note = (body: string) => ({ type: 'interject', id: 'R-1', body }) as const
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

test('the chair opens and closes a metered discussion with constrained handoffs and no side calls', async (t) => {
  const f = disk(t)
  const folder = f.store.workspace(f.company).path
  assert(folder)
  writeFileSync(join(folder, 'prompts', 'meeting.md'), 'One point at a time.')
  writeFileSync(join(folder, 'desks', guest, 'context.md'), 'I work afternoons.')
  const inputs: string[] = []
  const replies = ['  What about the afternoon shift?  ', 'No input.', 'Ask the second shift for feedback.']
  const outputs = replies.map((r, i) => speech(r, [guest, chair, ''][i]))
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    const body = JSON.parse(String(init.body))
    assert.deepEqual(body.format.required, ['body', 'next'])
    assert.deepEqual(body.format.properties.next.enum, [[guest], [chair], ['', guest]][inputs.length])
    assert.equal(body.options.num_predict, 512)
    assert.equal(body.options.num_ctx, 8192)
    inputs.push(body.prompt)
    return Response.json({
      done: true,
      response: outputs[inputs.length - 1],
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
  assert(inputs[0].includes('No one has spoken yet.'))
  assert(inputs[1].includes(`Latest speaker "${people[0].name}"`))
  assert(inputs[2].includes(`Latest speaker "${people[1].name}"`))
  assert(inputs[1].includes(replies[0].trim()) && inputs[1].includes(people[1].personality))
  assert(inputs[2].includes(replies[1]) && inputs[2].includes('minutes'))
  assert(inputs.every((input) => input.includes('Only people in priorRemarks have spoken.')))
  assert.match(inputs[0], /present the shared evidence/)
  assert.match(inputs[1], /disagree or pass/)
  for (const input of inputs)
    assert.doesNotMatch(
      input,
      /\d+ words|one (?:short )?sentence|Do not mention other speakers|first person|one short follow-up/i,
    )
  assert(inputs[1].split('\n').at(-1)?.includes(people[1].roles[0]))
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
    outputs,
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
  // The first idle tick queues a private review for the chair. It has
  // no generation or additional meeting speech of its own.
  assert.equal(c.memos.length, 1)
  assert.equal(c.memos[0].context?.kind, 'meeting')
  assert.equal(c.memos[0].recipient, chair)
  assert.equal(c.memos[0].state, 'waiting')
  assert.deepEqual(c.attention, [{ kind: 'meeting', source: 'R-1', recipient: guest }])
  const record = (id: string) => join(folder, 'desks', id, 'messages', 'R-1.txt')
  assert.equal(readFileSync(record(chair), 'utf8'), readFileSync(record(guest), 'utf8'))
  assert(!existsSync(record('E-103')))
})

test('strict attendance, no overlapping invitations, duplicate starts or stale replies', () => {
  const c = office()
  for (const change of [
    { limit: 2 },
    { limit: 65 },
    { limit: 4.5 },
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
  const waiting = apply(running, finish(speech('Thoughts?', guest)))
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
    finish(speech('x'.repeat(2001), guest)),
    finish(speech(' ', guest)),
    finish(speech('bad\0', guest)),
    finish(speech('bad\ud800', guest)),
    finish(speech('Self nomination', chair)),
    finish(speech('Minutes before anyone speaks', '')),
    finish(speech('Uninvited', 'E-103')),
    finish(speech('Owner is not an AI guest', 'E-01')),
    finish(JSON.stringify({ body: 'A question', next: guest, extra: 'please' })),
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
  const bad = apply(c, finish(speech('Proposal', chair)))
  assert.match(bad.meetings?.[0].failure ?? '', /speaker handoff/)
  const missing = apply(c, { type: 'finish', lease: 'turn', output: speech('No meter.', guest) })
  assert.match(missing.meetings?.[0].failure ?? '', /token usage/)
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

test('a blocked API meeting leaves unrelated CLI and local speakers eligible', () => {
  const api = `openai+env/model@${'b'.repeat(64)}`
  const plan = `codex+plan/default@${'d'.repeat(64)}`
  const budget = { type: 'budget', apiOnly: true, daily: 0, reserve: 0, burst: 0, hours: 1 } as const
  let c = office()
  for (const model of [api, plan]) c = apply(c, { type: 'bind', model, enabled: true })
  c = apply(c, { type: 'edit', id: chair, ...people[0], model: api })
  c = apply(c, { type: 'hire', people: [{ ...people[0], name: 'Paul', model: plan }] })
  c = apply(c, budget)
  c = apply(c, meet)
  c = apply(c, { ...meet, chair: 'E-104', guests: ['E-103'] })
  assert.deepEqual(
    [...meetingQueue(c, Date.now())].map(({ id, result }) => [id, result.ok]),
    [
      ['R-1', false],
      ['R-2', true],
    ],
  )
  assert.throws(() => apply(c, speak()))
  assert.deepEqual(nextMeeting(c, Date.now()), { id: 'R-2', model: plan, index: 0 })
  c = apply(c, { ...speak(), id: 'R-2' })
  assert.equal(nextMeeting(c, Date.now()), undefined)
  c = apply(c, finish(speech('Please share your progress.', 'E-103')))
  assert.deepEqual(nextMeeting(c, Date.now()), { id: 'R-2', model, index: 1 })
  c = apply(c, { ...budget, apiOnly: false })
  assert.equal(nextMeeting(c, Date.now()), undefined)
  c = apply(c, { ...budget, daily: writingTokens, burst: writingTokens })
  assert.deepEqual(nextMeeting(c, Date.now()), { id: 'R-1', model: api, index: 0 })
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

const assignment = {
  type: 'task',
  owner: 'E-103',
  brief: 'Private request and title.\nRead the private tool data.',
} as const
const result = `Public recommendation.\nA second line.\n${'x'.repeat(240)}Hidden tail.`
function completedTask(c: Company) {
  c = apply(c, assignment)
  c = apply(c, { type: 'claim', id: 'W-1', lease: 'tool' })
  c = apply(c, {
    ...finish('@tools/math 1+2', 'tool'),
    observation: JSON.stringify({ tool: 'math', output: 'Private tool observation' }),
  })
  c = apply(c, { type: 'claim', id: 'W-1', lease: 'result' })
  return apply(c, finish(result, 'result'))
}

test('Only an explicit owner link shares the first 240 characters of the final task result with the invited speakers', () => {
  let c = completedTask(office())
  c = apply(c, { type: 'memo', recipient: chair, kind: 'message', body: 'Private memo.' })
  const unlinked = apply(c, meet)
  assert.doesNotMatch(
    meetingPrompt(apply(unlinked, speak()), 'R-1'),
    /Public recommendation|Private|Hidden tail|@tools\/math/,
  )
  const booked = apply(c, { ...meet, work: 'W-1' })
  const m = booked.meetings?.[0]
  assert(m?.evidence && m.evidence === c.jobs[0].report)
  validateSnapshot(booked)
  c = apply(booked, speak())
  for (const [i, next] of [guest, chair, ''].entries()) {
    if (i) c = apply(c, speak(i, `line${i}`))
    const prompt = meetingPrompt(c, 'R-1')
    const { shared } = JSON.parse(prompt.split('\n')[1])
    assert.deepEqual(shared, {
      work: 'W-1',
      title: 'Task',
      status: 'complete',
      owner: assignment.owner,
      requester: c.jobs[0].reviewer,
      excerpt: result.slice(0, 240),
    })
    assert.doesNotMatch(prompt, /Private|Hidden tail|@tools\/math/)
    c = apply(c, finish(speech('Discuss the evidence.', next), i ? `line${i}` : 'turn'))
  }
  assert.equal(c.meetings?.[0].state, 'complete')
  validateSnapshot(c)
  const copy = commit(undefined, randomUUID(), { type: 'restore', snapshot: c }, Date.now(), randomUUID())
  assert.equal(copy.meetings?.[0].evidence, m.evidence)
  validateSnapshot(copy)
  for (const tamper of [
    { evidence: undefined },
    { evidence: c.jobs[0].source },
    { agenda: 'Different audience and subject.' },
    { guests: ['E-103'] },
    { guests: ['E-103'], profiles: [m.profiles[0], { ...m.profiles[1], employee: 'E-103' }] },
  ]) {
    const altered = { ...booked, meetings: [{ ...m, ...tamper }] }
    assert(!authorizeMeeting(altered, altered.meetings[0]))
    assert.throws(() => validateSnapshot(altered))
  }
  const addedLater = { ...unlinked, meetings: [m] }
  assert(!authorizeMeeting(addedLater, m))
  assert.throws(() => validateSnapshot(addedLater))
  const altered = structuredClone(booked)
  const file = altered.files.find((f) => f.id === m.evidence)
  assert(file)
  file.body = 'Substituted answer.'
  assert(!authorizeMeeting(altered, m))
  assert.throws(() => validateSnapshot(altered))
})

test('Manager meeting permission shares direct task status without granting access to the deliverable or personal notes', () => {
  let c = completedTask(
    apply(office(), {
      type: 'management',
      manager: chair,
      objective: 'Arrange a review.',
      allowMeetings: true,
      enabled: true,
    }),
  )
  c = apply(c, { type: 'dispatch', id: 'D-1', lease: 'decision' })
  c = apply(
    c,
    finish(
      JSON.stringify({
        action: 'meeting',
        recipient: assignment.owner,
        body: 'How can we help?',
        observation: 'Private manager note.',
      }),
      'decision',
    ),
  )
  const m = c.meetings?.[0]
  assert(m?.origin === 'D-1', c.dispatches?.[0]?.failure)
  validateSnapshot(c)
  assert.equal(m.evidence, undefined)
  const prompt = meetingPrompt(apply(c, speak()), 'R-1')
  assert.match(prompt, /"status":"complete"/)
  assert.doesNotMatch(prompt, /Private|Public recommendation|@tools\/math|Hidden tail/)
  const altered = { ...c, meetings: [{ ...m, evidence: c.jobs[0].report }] }
  assert(!authorizeMeeting(altered, altered.meetings[0]))
  assert.throws(() => validateSnapshot(altered))
})

test('Blocked task links omit the title, task brief and diagnostic text and are revoked on retry', () => {
  let c = apply(office(), assignment)
  c = apply(c, { type: 'claim', id: 'W-1', lease: 'task' })
  c = apply(c, {
    type: 'finish',
    lease: 'task',
    error: 'Private diagnostic.',
    inputTokens: 20,
    outputTokens: 4,
  })
  c = apply(c, { ...meet, work: 'W-1' })
  validateSnapshot(c)
  const prompt = meetingPrompt(apply(c, speak()), 'R-1')
  assert.match(prompt, /"status":"blocked"/)
  assert.doesNotMatch(prompt, /Private|excerpt/)
  c = apply(c, { type: 'retryTask', id: 'W-1' })
  assert.equal(c.meetings?.[0].state, 'canceled')
  c = apply(c, { type: 'claim', id: 'W-1', lease: 'retry' })
  c = apply(c, finish(result, 'retry'))
  assert.equal(c.meetings?.[0].evidence, undefined)
  validateSnapshot(c)
})

test('all 64 AI employees can attend with a listener, 63 speakers and 64 bounded contributions', () => {
  const create = { ...setup, positions: 64 as const, people: [] }
  const team = Array.from({ length: 64 }, (_, i) => ({
    ...people[0],
    name: `Robert ${i}`,
    roles: [i < 15 ? 'Manager' : i === 63 ? 'Reception' : 'Analyst'],
  }))
  let c = commit(undefined, randomUUID(), create, Date.now(), randomUUID())
  c = apply(c, { type: 'hire', people: team })
  const members = c.employees.slice(1).map((e) => e.id)
  c = apply(c, { ...meet, guests: members.slice(1), limit: 64 })
  assert.equal(c.meetings?.[0].profiles.length, 64)
  const speakers = [...members.slice(0, 63), chair]
  for (const [index, id] of speakers.entries()) {
    const lease = `turn-${index}`
    c = apply(c, speak(index, lease))
    assert.equal(c.turns.at(-1)?.employee, id)
    const prompt = meetingPrompt(c, 'R-1')
    assert(Buffer.byteLength(prompt) <= 7300)
    if (index) assert(prompt.includes(`point-${index - 1} `))
    c = apply(c, finish(speech(`point-${index} ${'索'.repeat(1980)}`, speakers[index + 1] ?? ''), lease))
  }
  assert.equal(c.meetings?.[0].state, 'complete')
  assert.equal(c.turns.length, 64)
  validateSnapshot(c)
  assert.equal(nextMeeting(c, Date.now()), undefined)
})

test('a review copy keeps ordered lines and charges but fences waiting and active turns', () => {
  const restore = (snapshot: Company) =>
    commit(undefined, randomUUID(), { type: 'restore', snapshot }, Date.now(), randomUUID())
  const opened = apply(apply(apply(office(), meet), speak()), finish(speech('What needs attention?', guest)))
  const running = apply(opened, speak(1, 'guest'))
  const waiting = apply(running, finish(speech('No comments.', chair), 'guest'))
  const closed = apply(
    apply(waiting, speak(2, 'minutes')),
    finish(speech('No further concerns.', ''), 'minutes'),
  )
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

test('ending a meeting during model discovery cancels the single lookup before a turn is claimed', async (t) => {
  const f = disk(t)
  f.send(meet)
  const scheduler = new Scheduler(f.store)
  scheduler.visit(f.company)
  const calls: Request[] = []
  const { promise, resolve } = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(new Request(url, options))
    return promise
  })
  const pending = scheduler.tick()
  await scheduler.tick()
  assert(scheduler.isBusy(f.company))
  assert.equal(f.c.meetings?.[0].state, 'waiting')
  assert.equal(f.c.turns.length, 0)
  f.send({ type: 'endMeeting', id: 'R-1' })
  scheduler.fence()
  assert(calls[0].signal.aborted)
  resolve(Response.json({ models: [local] }))
  await pending
  assert.deepEqual(
    calls.map((r) => [r.method, r.url, r.body, [...r.headers]]),
    [['GET', 'http://127.0.0.1:11434/api/tags', null, []]],
  )
  assert.equal(f.c.meetings?.[0].state, 'canceled')
  assert.equal(f.c.meetings?.[0].lines.length, 0)
  assert.equal(f.c.turns.length, 0)
  assert.equal(f.c.planWaits, undefined)
  assert.equal(budgetState(f.c, Date.now()).pending, 0)
})

test('a second scheduler tick and a concurrent question cannot compete with an active meeting turn', async (t) => {
  const f = disk(t)
  f.send(meet)
  const scheduler = new Scheduler(f.store)
  scheduler.visit(f.company)
  const calls: string[] = []
  const started = Promise.withResolvers<AbortSignal>()
  const done = Promise.withResolvers<Response>()
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(new URL(url).pathname)
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert(options.signal)
    started.resolve(options.signal)
    return done.promise
  })
  const pending = scheduler.tick()
  const signal = await Promise.race([started.promise, pending])
  assert(signal)
  const current = f.send({ type: 'ask', recipient: chair, body: 'Any questions?' })
  assert.equal(current.meetings?.[0].state, 'running')
  assert.throws(() => f.store.step(f.company, { type: 'answer', id: 'M-1', lease: 'rival' }))
  await scheduler.tick()
  assert.equal(f.c.turns.length, 1)
  f.send({ type: 'endMeeting', id: 'R-1' })
  scheduler.fence()
  assert(signal.aborted)
  assert.equal(budgetState(f.c, Date.now()).pending, writingTokens)
  // Cancellation cannot erase paid usage or admit the late contribution.
  done.resolve(
    Response.json({
      done: true,
      response: speech('Too late.', guest),
      prompt_eval_count: 100,
      eval_count: 20,
    }),
  )
  await pending
  assert.deepEqual(calls, ['/api/tags', '/api/generate'])
  assert.equal(f.c.memos[0].state, 'waiting')
  assert.equal(f.c.meetings?.[0].state, 'canceled')
  assert.equal(f.c.turns[0].input, 100)
  assert.equal(f.c.turns[0].output, 20)
  assert.equal(f.c.turns[0].response, undefined)
  assert.equal(budgetState(f.c, Date.now()).pending, 0)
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

test('speakers can return to the same colleague, leave listeners silent and end early', () => {
  const other = 'E-103'
  let c = apply(office(), { ...meet, guests: [guest, other] })
  assert.equal(c.meetings?.[0].limit, 8)
  for (const [index, next] of [other, chair, other, chair, ''].entries()) {
    const lease = randomUUID()
    c = apply(c, speak(index, lease))
    const m = c.meetings?.[0]
    assert(m)
    const options = meetingFieldsFor(m)?.next.enum
    assert(options)
    assert(options.includes(next))
    assert(!options.includes(meetingSpeaker(m)))
    if (index === 1) {
      assert(options.includes(guest))
      assert.equal(apply(c, finish(speech('I close this meeting.', ''), lease)).meetings?.[0].state, 'failed')
    }
    c = apply(c, finish(speech(`Remark ${index}`, next), lease))
    validateSnapshot(c)
  }
  assert.deepEqual(
    c.turns.map((t) => t.employee),
    [chair, other, chair, other, chair],
  )
  assert.equal(c.meetings?.[0].state, 'complete')
  assert(!nextMeeting(c, Date.now()))
  for (const edit of [
    (x: Company) => {
      const m = x.meetings?.[0]
      if (m) m.limit = 9
    },
    (x: Company) => {
      const m = x.meetings?.[0]
      if (m) m.lines[0].next = guest
    },
    (x: Company) => {
      const m = x.meetings?.[0]
      if (m) m.lines[0].next = guest
      x.turns[0].response = speech('Remark 0', guest)
    },
    (x: Company) => {
      const m = x.meetings?.[0]
      if (m) m.lines[2].next = ''
      x.turns[2].response = speech('Remark 2', '')
    },
  ]) {
    const changed = structuredClone(c)
    edit(changed)
    assert.throws(() => validateSnapshot(changed))
  }
})

test('reserved minutes handle odd and even limits without self-handoffs or extra turns', () => {
  for (const limit of [3, 4, 5, 6]) {
    let c = apply(office(), { ...meet, limit })
    const count = limit % 2 ? limit : limit - 1
    for (let i = 0; i < count; i++) {
      const lease = randomUUID()
      c = apply(c, speak(i, lease))
      const m = c.meetings?.[0]
      assert(m)
      const last = i === count - 1
      if (last) {
        assert.deepEqual(meetingFieldsFor(m)?.next.enum, [''])
        assert.match(meetingPrompt(c, 'R-1'), /minutes/)
        assert.equal(apply(c, finish(speech('Continue?', guest), lease)).meetings?.[0].state, 'failed')
      }
      c = apply(c, finish(speech('Recorded.', last ? '' : i % 2 ? chair : guest), lease))
    }
    const m = c.meetings?.[0]
    assert(m)
    assert.equal(m.state, 'complete')
    assert.equal(m.lines.length, count)
    validateSnapshot(c)
  }
})

test('owner comments keep their order, wait for the next speaker and never extend a closing meeting', () => {
  let c = apply(office(), meet)
  assert.throws(() => apply(c, note(' ')))
  assert.throws(() => apply(c, note('x'.repeat(1201))))
  c = apply(c, note('Start with pricing.'))
  c = apply(c, speak())
  const initial = meetingPrompt(c, 'R-1')
  assert.match(initial, /\["owner","Start with pricing\."\]/)
  c = apply(c, note('Look at delivery too.'))
  assert.equal(meetingPrompt(c, 'R-1'), initial)
  validateSnapshot(c)
  c = apply(c, finish(speech('How much?', guest)))
  c = apply(c, note('Keep it brief.'))
  c = apply(c, speak(1, 'reply'))
  const prompt = meetingPrompt(c, 'R-1')
  assert.match(prompt, /How much\?.*Look at delivery.*Keep it brief/)
  c = apply(c, finish(speech('Ten dollars.', chair), 'reply'))
  c = apply(c, speak(2, 'close'))
  c = apply(c, note('For next time.'))
  assert(!meetingPrompt(c, 'R-1').includes('For next time.'))
  c = apply(c, finish(speech('The price was discussed.', ''), 'close'))
  const m = c.meetings?.[0]
  assert(m)
  assert(!canInterject(m))
  assert.deepEqual(
    m.notes?.map((n) => n.after),
    [0, 1, 1, 3],
  )
  assert.deepEqual(
    meetingTranscript(m).map((x) => x.employee),
    ['owner', chair, 'owner', 'owner', guest, chair, 'owner'],
  )
  assert.equal(c.turns.length, 3)
  assert(!nextMeeting(c, Date.now()))
  assert.throws(() => apply(c, note('Too late')))
  validateSnapshot(c)
  for (const edit of ['text', 'order', 'missing']) {
    const copy = structuredClone(c)
    const notes = copy.meetings?.[0].notes
    assert(notes)
    if (edit === 'text') notes[0].body = 'Changed'
    if (edit === 'order') notes[0].after = 1
    if (edit === 'missing') notes.pop()
    assert.throws(() => validateSnapshot(copy))
  }
  c = apply(c, meet)
  c = apply(c, { ...speak(0, 'again'), id: 'R-2' })
  assert.doesNotMatch(meetingPrompt(c, 'R-2'), /For next time|pricing|delivery/)
})

test('legacy no-limit records retain plain replies, original speaker order and replay validation', () => {
  let c = apply(office(), meet)
  const original = c.meetings?.[0]
  assert(original)
  delete original.limit
  c.events[c.events.length - 1].description = 'Called meeting · R-1 · 2 participants'
  assert.equal(meetingLimit(original), 3)
  assert.equal(meetingFieldsFor(original), undefined)
  assert.throws(() => apply(c, note('No new notes.')))
  for (const [index, employee] of [chair, guest, chair].entries()) {
    const lease = randomUUID()
    c = apply(c, speak(index, lease))
    assert.equal(c.turns.at(-1)?.employee, employee)
    c = apply(c, finish('Legacy text.', lease))
    validateSnapshot(c)
  }
  assert.equal(c.meetings?.[0].state, 'complete')
  const m = c.meetings?.[0]
  assert(m)
  m.lines[1].next = guest
  assert.throws(() => validateSnapshot(c))
})

test('bounded owner remarks fit a crowded prompt and survive a canceled turn without inference', () => {
  let c = apply(office(), { ...meet, agenda: '倉'.repeat(1200) })
  for (let i = 0; i < 63; i++) c = apply(c, note(`Note ${i} ${'品'.repeat(1100)}`))
  c = apply(c, speak())
  const prompt = meetingPrompt(c, 'R-1', 3200)
  assert(Buffer.byteLength(prompt) <= 3200)
  assert.match(prompt, /"owner","Note 62/)
  assert.match(prompt, /"omitted":[1-9]/)
  c = apply(c, note('Recorded despite cancellation.'))
  assert.throws(() => apply(c, note('One more?')))
  assert.equal(meetingPrompt(c, 'R-1', 3200), prompt)
  c = apply(c, { type: 'endMeeting', id: 'R-1' })
  const m = validateSnapshot(c).meetings?.[0]
  assert(m)
  assert.equal(meetingTranscript(m).at(-1)?.body, 'Recorded despite cancellation.')
  assert.equal(m.lines.length, 0)
  assert.equal(c.turns.length, 1)
  assert.equal(c.turns[0].status, 'unknown')
})
