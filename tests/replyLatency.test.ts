import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState, replyTokens } from '../src/core/budget'
import { sample } from '../src/core/inventory'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'test:1b', digest: 'a'.repeat(64), size: 20_000_000 }
const model = `${local.name}@${local.digest}`
const people = analysts.map((p) => ({ ...p, model }))
const ask = { type: 'ask', recipient: 'E-101', body: 'Hello!' } as const
const task = {
  type: 'assign',
  title: 'Stock',
  owner: ask.recipient,
  reviewer: 'E-102',
  target: 12,
  csv: sample,
} as const
const receipt = { done: true, response: 'Hi!', prompt_eval_count: 56, eval_count: 8 }
const profile = {
  Role: 'Review stock',
  Objective: 'Locate shortages.',
  Boundaries: 'Do not order.',
  Relationships: 'Report to Adam.',
}

function fixture(t: TestContext, reply: () => Response) {
  const root = mkdtempSync(join(tmpdir(), 'reply-'))
  const store = new Store(root)
  const scheduler = new Scheduler(store)
  const calls: { stream: boolean; prompt: string; options: { num_ctx: number } }[] = []
  t.after(() => {
    scheduler.shutdown()
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    calls.push(JSON.parse(String(init.body)))
    return reply()
  })
  function create(develop = false) {
    const id = randomUUID()
    const get = () => store.get(id)
    const send = (command: Command) =>
      store.apply({
        company: id,
        request: randomUUID(),
        command,
        expected: command.type === 'create' ? 0 : get().revision,
      }).snapshot
    send({ type: 'create', name: 'Depot', owner: 'Adam', zone: 'UTC', positions: 16, model, people, develop })
    scheduler.visit(id, develop)
    return { id, get, send, folder: store.workspace(id).path }
  }
  return { scheduler, create, calls }
}

function stream(t: TestContext) {
  let out!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      out = controller
    },
  })
  const { scheduler, create, calls } = fixture(t, () => new Response(body))
  const f = create()
  f.send(ask)
  const tick = scheduler.tick()
  const chunk = Buffer.from(`${JSON.stringify({ response: 'Hi Noël', thinking: 'private', done: false })}\n`)
  const split = chunk.indexOf('ë') + 1
  out.enqueue(chunk.subarray(0, split))
  out.enqueue(chunk.subarray(split))
  const draft = () => scheduler.draft(f.id, 'M-1')
  return { ...f, scheduler, calls, tick, draft, out }
}

test('only plain local text streams, never as a saved message before a complete metered reply', async (t) => {
  const f = stream(t)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(f.calls[0].stream, true)
  assert.equal(f.draft(), 'Hi Noël')
  assert.equal(f.scheduler.isBusy(f.id), true)
  assert.equal(f.scheduler.draft(f.id, 'M-2'), '')
  assert.equal(f.scheduler.draft(randomUUID(), 'M-1'), '')
  assert.equal(f.get().memos.length, 1)
  assert.equal(f.get().memos[0].state, 'running')
  await f.scheduler.tick()
  assert.equal(f.calls.length, 1)
  f.out.enqueue(Buffer.from(JSON.stringify({ ...receipt, response: '!' })))
  f.out.close()
  await f.tick
  assert.equal(f.draft(), '')
  assert.equal(f.scheduler.isBusy(f.id), false)
  const c = validateSnapshot(f.get())
  assert.equal(c.memos[1].body, 'Hi Noël!')
  assert.equal(c.memos[1].replyTo, 'M-1')
  assert.equal(c.turns[0].status, 'verified')
  assert(c.turns[0].ended)
  assert.equal(budgetState(c, Date.now()).spent, 64)
  assert.equal(budgetState(c, Date.now()).pending, 0)
})

test('a stalled stream drops the draft when the turn times out and retains the reservation', async (t) => {
  const deadline = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  t.mock.method(AbortSignal, 'timeout', (ms: number) => (ms === 90000 ? deadline.signal : timeout(ms)))
  const f = stream(t)
  await new Promise((resolve) => setImmediate(resolve))
  assert(f.draft())
  deadline.abort(new DOMException('Timeout', 'TimeoutError'))
  assert.equal(f.draft(), '')
  await f.tick
  const c = validateSnapshot(f.get())
  assert.equal(c.memos[0].state, 'failed')
  assert.match(c.memos[0].failure ?? '', /timed out/i)
  assert.equal(budgetState(c, Date.now()).pending, replyTokens(c.memos[0]))
})

test('an inactive company waits for a visit and only answers while the employee is connected and active', async (t) => {
  const { create, scheduler, calls } = fixture(t, () => Response.json(receipt))
  const f = create()
  f.send({ type: 'pause', id: ask.recipient, value: true })
  assert.throws(() => f.send(ask), /resume work/i)
  f.send({ type: 'pause', id: ask.recipient, value: false })
  f.send({ type: 'bind', enabled: false, model })
  assert.throws(() => f.send(ask), /connected model/i)
  f.send({ type: 'bind', enabled: true, model })
  f.send(ask)
  await scheduler.tick(Date.now() + 9000)
  assert.equal(f.get().memos[0].state, 'waiting')
  assert.equal(calls.length, 0)
  scheduler.visit(f.id)
  await scheduler.tick()
  assert.equal(f.get().memos[0].state, 'answered')
  assert.equal(calls.length, 1)
})

test('file references and internal mail use the final, validated response only', async (t) => {
  const { create, scheduler, calls } = fixture(t, () => Response.json(receipt))
  const f = create()
  assert(f.folder)
  writeFileSync(join(f.folder, 'library', 'status.md'), 'The shipment was delayed.')
  f.send({ ...ask, body: 'What happened? @library/status.md' })
  await scheduler.tick()
  f.send({ ...ask, type: 'mail', cc: [], subject: 'Status', reply: true })
  await scheduler.tick()
  assert.deepEqual(
    calls.map((c) => c.stream),
    [false, false],
  )
  assert.equal(validateSnapshot(f.get()).turns.filter((t) => t.status === 'verified').length, 2)
})

for (const command of [
  { type: 'cancelQuestion', id: 'M-1' },
  { type: 'pause', value: true },
  { type: 'bind', model, enabled: false },
] as const) {
  test(`${command.type} hides a streamed draft immediately and fences the unfinished call`, async (t) => {
    const f = stream(t)
    await new Promise((resolve) => setImmediate(resolve))
    assert(f.draft())
    f.send(command)
    assert.equal(f.draft(), '')
    assert(f.scheduler.isBusy(f.id))
    f.scheduler.fence()
    await f.tick
    assert(!f.scheduler.isBusy(f.id))
    const c = validateSnapshot(f.get())
    assert.equal(c.memos.length, 1)
    assert.equal(c.memos[0].state, 'canceled')
    assert.equal(c.turns[0].status, 'unknown')
    assert.equal(budgetState(c, Date.now()).pending, replyTokens(c.memos[0]))
  })
}

test('direct messages bypass profile generation on launch, then profile work resumes privately', async (t) => {
  const { create, scheduler, calls } = fixture(t, () =>
    Response.json(calls.length === 1 ? receipt : { ...receipt, response: JSON.stringify(profile) }),
  )
  const f = create(true)
  await scheduler.tick()
  assert.equal(calls.length, 0)
  f.send(ask)
  await scheduler.tick()
  assert.equal(f.get().memos[2].state, 'answered')
  assert.equal(f.get().memos[0].state, 'waiting')
  await scheduler.tick()
  assert.equal(calls.length, 1)
  f.send({ type: 'background', value: true })
  await scheduler.tick(Date.now() + 9000)
  assert.equal(calls[1].stream, false)
  assert.equal(f.get().memos[0].state, 'answered')
})

test('chat gets the next slot across companies but yields to ordinary work after three replies', async (t) => {
  const { create, scheduler, calls } = fixture(t, () => Response.json(receipt))
  const first = create()
  const second = create()
  first.send(task)
  second.send(task)
  for (let i = 0; i < 4; i++) {
    second.send(ask)
    await scheduler.tick()
  }
  assert.deepEqual(
    calls.map((c) => c.stream),
    [true, true, true, false],
  )
  assert.equal(first.get().turns[0].work, 'W-1')
  assert.equal(second.get().turns.length, 3)
  await scheduler.tick()
  assert.equal(second.get().turns.at(-1)?.work, 'M-7')
})

test('a question that cannot fit does not silence another employee, and runs after limits change', async (t) => {
  const { create, scheduler, calls } = fixture(t, () => Response.json(receipt))
  const f = create()
  const budget = { type: 'budget', daily: 20000, reserve: 1000, burst: 2400, hours: 8 } as const
  f.send(budget)
  const long = '鍵'.repeat(1200)
  f.send({ ...ask, body: long })
  await scheduler.tick()
  assert.equal(calls.length, 0)
  f.send({ ...ask, recipient: 'E-102' })
  await scheduler.tick()
  assert.equal(f.get().memos[0].state, 'waiting')
  assert.equal(f.get().memos[1].state, 'answered')
  f.send({ ...budget, burst: 10000 })
  await scheduler.tick()
  assert.equal(f.get().memos[0].state, 'answered')
  assert(calls[1].prompt.includes(long))
  assert.equal(calls[1].options.num_ctx, 6144)
  validateSnapshot(f.get())
})

const request = { type: 'task', owner: 'E-101', brief: 'Summarize the handoff.' } as const

test('T11 · delayed polls still yield after three chats while other work is ready', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { create, scheduler } = fixture(t, () => Response.json(receipt))
  const waiting = create()
  const chat = create()
  for (const office of [waiting, chat]) office.send({ type: 'background', value: true })
  waiting.send(request)
  for (let i = 0; i < 4; i++) {
    chat.send(ask)
    // The message is queued throughout the gap, even as the profile delay expires.
    now += 9000
    await scheduler.tick()
  }
  assert.equal(waiting.get().jobs[0].stage, 'complete')
  assert.equal(chat.get().turns.length, 3)
  assert.equal(chat.get().memos.at(-1)?.state, 'waiting')
  await scheduler.tick()
  assert.equal(chat.get().turns.length, 4)
})

test('a genuinely idle scheduler gives a new conversation its first turn back', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { create, scheduler } = fixture(t, () => Response.json(receipt))
  const office = create()
  office.send({ type: 'background', value: true })
  for (let i = 0; i < 3; i++) {
    office.send(ask)
    await scheduler.tick()
  }
  now += 9000
  await scheduler.tick()
  office.send(request)
  office.send(ask)
  await scheduler.tick()
  assert.equal(office.get().turns.at(-1)?.work, 'M-7')
  await scheduler.tick()
  assert.equal(office.get().jobs[0].stage, 'complete')
})

test('ready assignments and manager reviews alternate without consuming the turn reserved for chat', async (t) => {
  const response = JSON.stringify({ action: 'hold', recipient: '', body: 'The handoff is clear.' })
  const { create, scheduler } = fixture(t, () => Response.json({ ...receipt, response }))
  const f = create()
  f.send({ type: 'management', manager: 'E-102', objective: 'Review handoffs.', enabled: true })
  for (let i = 0; i < 5; i++) f.send({ ...request, brief: `Summarize handoff ${i}.` })
  await scheduler.tick()
  await scheduler.tick()
  f.send(ask)
  for (let i = 0; i < 5; i++) await scheduler.tick()
  const c = validateSnapshot(f.get())
  assert.deepEqual(
    c.turns.map((turn) => turn.work),
    ['W-1', 'W-2', 'M-1', 'D-1', 'W-3', 'D-2', 'W-4'],
  )
  assert(c.turns.every((turn) => turn.status === 'verified'))
})

test('continuous chat gives each other office a turn even when its nearest neighbor has a backlog', async (t) => {
  const { create, scheduler } = fixture(t, () => Response.json(receipt))
  const chat = create()
  const offices = [create(), create()]
  for (const office of offices) for (let i = 0; i < 4; i++) office.send(request)
  for (let i = 0; i < 12; i++) {
    if (!chat.get().memos.some((m) => m.state === 'waiting')) chat.send(ask)
    await scheduler.tick()
  }
  for (const office of offices) assert.equal(office.get().jobs[0].stage, 'complete')
})

test('local rules share idle time without stealing the next generation from a waiting office', async (t) => {
  let finish!: ReadableStreamDefaultController<Uint8Array>
  const pending = new ReadableStream<Uint8Array>({
    start(controller) {
      finish = controller
    },
  })
  let first = true
  const { create, scheduler } = fixture(t, () => {
    if (!first) return Response.json(receipt)
    first = false
    return new Response(pending)
  })
  const busy = create()
  const waiting = create()
  const localOffices = [create(), create()]
  busy.send(request)
  busy.send(request)
  waiting.send(request)
  for (const office of localOffices) {
    office.send({ type: 'edit', id: 'E-101', ...analysts[0] })
    office.send({ type: 'edit', id: 'E-102', ...analysts[1] })
    office.send(task)
  }
  const active = scheduler.tick()
  try {
    await scheduler.tick()
    await scheduler.tick()
    for (const office of localOffices) assert.equal(office.get().jobs[0].stage, 'review')
    assert.equal(waiting.get().turns.length, 0)
  } finally {
    finish.enqueue(Buffer.from(JSON.stringify(receipt)))
    finish.close()
    await active
  }
  await scheduler.tick()
  assert.equal(waiting.get().jobs[0].stage, 'complete')
  assert.equal(busy.get().turns.length, 1)
})

for (const [reason, respond, pattern, spent] of [
  ['empty', () => Response.json({ ...receipt, response: ' ' }), /empty/i, 64],
  ['length', () => Response.json({ ...receipt, done_reason: 'length' }), /limit/i, 64],
  ['malformed', () => new Response('bad json'), /incomplete/i, 0],
  ['missing receipt', () => new Response('{"response":"Hi","done":false}\n'), /incomplete/i, 0],
  [
    'duplicate receipt',
    () => new Response([receipt, receipt].map((r) => JSON.stringify(r)).join('\n')),
    /incomplete/i,
    0,
  ],
  ['invalid counters', () => Response.json({ ...receipt, eval_count: -1 }), /usage/i, 0],
  [
    'zero receipt',
    () => Response.json({ ...receipt, prompt_eval_count: 0, eval_count: 0 }),
    /zero usage/i,
    0,
  ],
  [
    'timeout',
    () => {
      throw new DOMException('Timed out', 'TimeoutError')
    },
    /timed out/i,
    0,
  ],
] as const) {
  test(`${reason} on the first reply fails visibly, accounts for usage, and allows explicit retry`, async (t) => {
    let retry = false
    const { create, scheduler, calls } = fixture(t, () => (retry ? Response.json(receipt) : respond()))
    const f = create()
    f.send(ask)
    await scheduler.tick()
    const c = validateSnapshot(f.get())
    assert.equal(c.memos.length, 1)
    assert.equal(c.memos[0].state, 'failed')
    assert.match(c.memos[0].failure ?? '', pattern)
    assert.equal(scheduler.draft(f.id, 'M-1'), '')
    assert.equal(scheduler.isBusy(f.id), false)
    const state = budgetState(c, Date.now())
    assert.equal(state.spent, spent)
    assert.equal(state.pending, spent ? 0 : replyTokens(c.memos[0]))
    await scheduler.tick()
    assert.equal(calls.length, 1)
    retry = true
    f.send(ask)
    await scheduler.tick()
    assert.equal(validateSnapshot(f.get()).memos[1].state, 'answered')
    assert.equal(calls.length, 2)
  })
}

test('a meeting gets the next free turn ahead of queued work, then the task continues', async (t) => {
  const { create, scheduler, calls } = fixture(t, () =>
    Response.json({
      ...receipt,
      response:
        calls.length === 1
          ? JSON.stringify({ body: 'Let us discuss access.', next: 'E-102' })
          : 'Use the side door.',
    }),
  )
  const f = create()
  f.send({ type: 'task', owner: 'E-101', brief: 'Suggest an entrance for the artists.' })
  f.send({ type: 'meet', chair: 'E-101', guests: ['E-102'], agenda: 'Access for the show' })
  await scheduler.tick()
  assert.equal(f.get().turns[0].work, 'R-1')
  assert.equal(f.get().meetings?.[0].state, 'waiting')
  f.send({ type: 'endMeeting', id: 'R-1' })
  await scheduler.tick()
  assert.equal(f.get().turns[1].work, 'W-1')
  assert.equal(validateSnapshot(f.get()).jobs[0].stage, 'complete')
  assert(!('format' in calls[1]))
})

test('Short local assignments use a small context, expand for a requested desk page and contract for the next task', async (t) => {
  const replies = ['@tools/desk MERIDIAN', 'Meridian meets at noon.', 'Done.']
  const { scheduler, create, calls } = fixture(t, () =>
    Response.json({ ...receipt, response: replies.shift() }),
  )
  const f = create()
  assert(f.folder)
  writeFileSync(
    join(f.folder, 'desks/E-101/files/guide.txt'),
    `${'Plan '.repeat(10000)}MERIDIAN meets at noon. ${'Review '.repeat(500)}`,
  )
  const job = { type: 'task', owner: 'E-101', brief: 'Check meeting arrangements.' } as const
  f.send(job)
  await scheduler.tick()
  await scheduler.tick()
  f.send(job)
  await scheduler.tick()
  assert.deepEqual(
    calls.map((c) => c.options.num_ctx),
    [4096, 8192, 4096],
  )
  assert(
    !calls[0].prompt.includes('noon') &&
      calls[1].prompt.includes('noon') &&
      !calls[2].prompt.includes('noon'),
  )
  assert(validateSnapshot(f.get()).jobs.every((j) => j.stage === 'complete'))
})
