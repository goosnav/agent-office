import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState, replyTokens, taskTokens, writingTokens } from '../src/core/budget'
import { chatReadLimit, readReceipt } from '../src/core/chatReads'
import { file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const installed = { name: 'fixture:1b', digest: 'b'.repeat(64), size: 20_000_000 }
const model = `${installed.name}@${installed.digest}`
const worker = 'E-101'
const colleague = 'E-102'
const ask = { type: 'ask', recipient: worker, body: 'Which pickup code is in the shipping notes?' } as const
const list = '@tools/files list library'
const read = '@tools/files "library/Shipping notes.md"'
const answer = 'The pickup code is HERON-42.'

// The scheduler uses its real tool dispatcher and persisted company folder.
// Generation responses are scripted, with distinct usage for each continuation.
function office(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'ao-chat-read-'))
  const company = randomUUID()
  let store = new Store(home)
  let scheduler = new Scheduler(store)
  t.after(() => {
    scheduler.shutdown()
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const prompts: { prompt: string; stream: boolean; system?: string; options: { num_ctx: number } }[] = []
  const pending: (string | Response)[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [installed] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    prompts.push(JSON.parse(String(init.body)))
    const response = pending.shift()
    assert(response)
    if (response instanceof Response) return response
    return Response.json({
      done: true,
      response,
      prompt_eval_count: 100 * prompts.length,
      eval_count: 10 * prompts.length,
    })
  })
  const get = () => store.get(company)
  const send = (command: Command) =>
    store.apply({
      company,
      request: randomUUID(),
      expected: command.type === 'create' ? 0 : get().revision,
      command,
    }).snapshot
  send({
    type: 'create',
    name: 'Depot',
    owner: 'Peter',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      { ...analysts[0], rank: 'operator', model },
      { ...analysts[1], rank: 'specialist', model },
    ],
  })
  const root = store.workspace(company).path
  assert(root)
  writeFileSync(join(root, 'library', 'Shipping notes.md'), 'HERON-42')
  writeFileSync(join(root, 'desks', colleague, 'book.md'), 'ROBIN-57')
  return {
    send,
    get,
    prompts,
    root,
    draft: () => scheduler.draft(company, 'M-1'),
    step(command: Parameters<Store['step']>[1]) {
      return store.step(company, command)
    },
    async tick(response: string | Response) {
      scheduler.visit(company)
      pending.push(response)
      await scheduler.tick()
      assert.equal(
        pending.length,
        0,
        get().memos[0]?.failure || get().jobs[0]?.reason || 'Missing generation',
      )
      return get()
    },
    restart() {
      scheduler.shutdown()
      store.close()
      store = new Store(home)
      scheduler = new Scheduler(store)
      return get()
    },
  }
}

test('Chat reads two file pages with separate leases and usage. Restart resumes the same question once.', async (t) => {
  const f = office(t)
  const before = f.send(ask)
  const first = await f.tick(list)
  assert.equal(first.memos.length, 1)
  assert.equal(first.memos[0].state, 'waiting')
  assert.equal(first.memos[0].reads, 1)
  assert.match(first.turns[0].observation ?? '', /Shipping notes\.md/)
  assert.equal(first.turns[0].hold?.tokens, replyTokens(before.memos[0]))
  assert.equal(first.turns[0].readReceipt, readReceipt(first.turns[0]))
  assert.match(f.prompts[0].prompt, /@tools\/files/)
  assert.equal(budgetState(first, Date.now()).spent, 110)
  validateSnapshot(f.restart())
  const second = await f.tick(read)
  assert.equal(second.memos[0].reads, 2)
  assert.equal(second.memos[0].state, 'waiting')
  assert.equal(second.turns[1].readReceipt, readReceipt(second.turns[1]))
  assert.match(f.prompts[1].prompt, /Shipping notes\.md/)
  assert.match(second.turns[1].observation ?? '', /HERON-42/)
  assert.equal(second.turns[1].hold?.tokens, replyTokens(first.memos[0]))
  assert.equal(budgetState(second, Date.now()).spent, 330)
  validateSnapshot(f.restart())
  const done = await f.tick(answer)
  assert.match(f.prompts[2].prompt, /@tools\/files list library/)
  assert.match(f.prompts[2].prompt, /HERON-42/)
  assert.deepEqual(
    f.prompts.map((p) => p.options.num_ctx),
    [2048, 8192, 8192],
  )
  assert.equal(done.memos.length, 2)
  assert.equal(done.memos[0].state, 'answered')
  assert.equal(done.memos[1].replyTo, 'M-1')
  assert.equal(done.memos[1].body, answer)
  assert.equal(done.turns[2].readReceipt, undefined)
  assert.equal(done.turns[2].hold?.tokens, replyTokens(second.memos[0]))
  assert.equal(new Set(done.turns.map((t) => t.lease)).size, 3)
  assert.deepEqual(
    done.turns.map((t) => [t.work, t.status, t.input, t.output]),
    [
      ['M-1', 'verified', 100, 10],
      ['M-1', 'verified', 200, 20],
      ['M-1', 'verified', 300, 30],
    ],
  )
  assert.equal(usageSummary(done).input, 600)
  assert.equal(usageSummary(done).output, 60)
  assert.equal(budgetState(done, Date.now()).pending, 0)
  assert.deepEqual(validateSnapshot(f.restart()).turns, done.turns)
})

test('Cancel between reads or before the next reply. Late usage settles without delivering new data.', async (t) => {
  const f = office(t)
  f.send(ask)
  await f.tick(list)
  const canceled = f.send({ type: 'cancelQuestion', id: 'M-1' })
  assert.equal(canceled.memos[0].state, 'canceled')
  assert.equal(canceled.turns.length, 1)
  assert.equal(usageSummary(canceled).missing, 0)
  validateSnapshot(f.restart())
  f.send(ask)
  await f.tick(list)
  const lease = randomUUID()
  f.step({ type: 'answer', id: 'M-2', lease })
  const stopped = f.send({ type: 'pause', id: worker, value: true })
  assert.equal(stopped.turns.at(-1)?.status, 'unknown')
  assert.equal(usageSummary(stopped).missing, 1)
  validateSnapshot(stopped)
  const settled = f.step({
    type: 'finish',
    lease,
    output: read,
    observation: answer,
    inputTokens: 407,
    outputTokens: 21,
  })
  assert.equal(settled.turns.at(-1)?.status, 'failed')
  assert.equal(settled.turns.at(-1)?.observation, undefined)
  assert.equal(settled.memos.length, 2)
  assert.equal(settled.memos[1].state, 'canceled')
  assert.equal(settled.memos[1].reads, 1)
  assert.equal(usageSummary(settled).input, 707)
  assert.equal(usageSummary(settled).missing, 0)
  validateSnapshot(f.restart())
})

test('Company file access in an ordinary operator task includes a colleague’s visible desk files', async (t) => {
  const f = office(t)
  f.send({ type: 'task', owner: worker, brief: 'Check the code in the other desk’s book.' })
  const first = await f.tick(`@tools/files desks/${colleague}/book.md`)
  assert.match(JSON.stringify(f.prompts[0]), /@tools\/files/)
  assert.equal(first.jobs[0].stage, 'prepare')
  assert.match(first.turns[0].observation ?? '', /ROBIN-57/)
  assert.equal(first.turns[0].hold?.tokens, taskTokens)
  assert.equal(first.turns[0].readReceipt, undefined)
  validateSnapshot(f.restart())
  const final = await f.tick('The book records ROBIN-57.')
  assert.match(f.prompts[1].prompt, /ROBIN-57/)
  assert.equal(final.jobs[0].stage, 'complete')
  assert.equal(file(final, final.jobs[0].report).body, 'The book records ROBIN-57.')
  validateSnapshot(f.restart())
})

test('A chat read never grants access to hidden files, another company, or sensitive content', async (t) => {
  const f = office(t)
  writeFileSync(join(f.root, 'library', 'keys.md'), 'password: kept-secret')
  f.send(ask)
  for (const path of ['.company-id', '../company-002/list.md', 'library/keys.md']) {
    const c = await f.tick(`@tools/files read ${path}`)
    assert.match(c.turns.at(-1)?.observation ?? '', /Unavailable/)
    assert.doesNotMatch(c.turns.at(-1)?.observation ?? '', /kept-secret/)
    assert.equal(c.memos.length, 1)
  }
  validateSnapshot(await f.tick('No accessible record.'))
})

test('Six chat lookups are the limit and an extra request fails with its metered receipt', async (t) => {
  const f = office(t)
  f.send(ask)
  for (let i = 0; i < chatReadLimit; i++) await f.tick(read)
  const blocked = await f.tick(list)
  assert.match(f.prompts.at(-1)?.prompt ?? '', /Read limit reached/)
  assert.equal(blocked.memos[0].reads, chatReadLimit)
  assert.equal(blocked.memos[0].state, 'failed')
  assert.equal(blocked.turns.at(-1)?.status, 'failed')
  assert.equal(blocked.turns.at(-1)?.input, 700)
  assert.equal(usageSummary(blocked).missing, 0)
  validateSnapshot(f.restart())
})

test('Restore rejects a changed read receipt, usage, ordering, scope or missing history', async (t) => {
  const f = office(t)
  f.send(ask)
  await f.tick(list)
  await f.tick(read)
  const done = await f.tick(answer)
  const mutations: Record<string, (c: Company) => void> = {
    result: (c) => {
      c.turns[0].observation = 'Other file'
    },
    command: (c) => {
      c.turns[0].response = '@tools/files other.md'
    },
    recipient: (c) => {
      c.memos[0].recipient = colleague
    },
    context: (c) => {
      c.turns[0].contextDigest = 'f'.repeat(64)
    },
    usage: (c) => {
      c.turns[0].input = 900
    },
    count: (c) => {
      c.memos[0].reads = 1
    },
    removed: (c) => {
      c.turns.shift()
    },
    missing: (c) => {
      delete c.turns[0].readReceipt
    },
    answer: (c) => {
      c.turns[2].readReceipt = c.turns[1].readReceipt
    },
    receipt: (c) => {
      c.turns[0].readReceipt = c.turns[1].readReceipt
    },
    order: (c) => {
      ;[c.turns[1], c.turns[0]] = [c.turns[0], c.turns[1]]
    },
    hold: (c) => {
      delete c.turns[0].hold
    },
    tokens: (c) => {
      const hold = c.turns[0].hold
      assert(hold)
      hold.tokens = writingTokens
    },
  }
  for (const [label, mutate] of Object.entries(mutations)) {
    const changed = structuredClone(done)
    mutate(changed)
    assert.throws(() => validateSnapshot(changed), label)
  }
})

test('A malformed command still records the model call and returns no data', async (t) => {
  const f = office(t)
  f.send(ask)
  const failed = await f.tick(`@tools/files ${'x'.repeat(1250)}`)
  assert.equal(failed.memos[0].state, 'failed')
  assert.equal(failed.turns[0].observation, undefined)
  assert.equal(failed.turns[0].input, 100)
  assert.equal(usageSummary(failed).missing, 0)
  validateSnapshot(f.restart())
})

test('An unfinished read command and the following turn with private results are never previewed', async (t) => {
  const f = office(t)
  f.send(ask)
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      stream = ctrl
    },
  })
  const tick = f.tick(new Response(body))
  stream.enqueue(Buffer.from(`${JSON.stringify({ response: '@tools/files ', done: false })}\n`))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(f.prompts[0].stream, true)
  assert.equal(f.draft(), '')
  stream.enqueue(
    Buffer.from(
      JSON.stringify({
        done: true,
        response: '"library/Shipping notes.md"',
        prompt_eval_count: 100,
        eval_count: 10,
      }),
    ),
  )
  stream.close()
  const read = await tick
  assert.equal(read.memos[0].state, 'waiting')
  assert.equal(read.memos[0].reads, 1)
  const result = await f.tick(answer)
  assert.equal(f.prompts[1].stream, false)
  assert.equal(result.memos[1].body, answer)
})

test('The primary email recipient can check a file before a single private reply, including after restart', async (t) => {
  const f = office(t)
  f.send({
    type: 'mail',
    recipient: worker,
    cc: [colleague],
    subject: 'Dispatch',
    body: ask.body,
    reply: true,
  })
  const waiting = await f.tick(`Checking the shipping notes.\n${read}`)
  assert.equal(waiting.memos[0].state, 'waiting')
  assert.equal(waiting.memos.length, 1)
  assert.match(waiting.turns[0].observation ?? '', /HERON-42/)
  validateSnapshot(f.restart())
  const done = await f.tick(answer)
  assert.match(f.prompts[1].prompt, /HERON-42/)
  assert.equal(done.memos.length, 2)
  assert.equal(done.memos[1].body, answer)
  assert.equal(done.memos[1].mail?.parent, 'M-1')
  assert.deepEqual(done.memos[1].mail?.cc, [])
  assert.equal(done.turns.length, 2)
  validateSnapshot(f.restart())
})

test('Local chat accepts a Library directory citation and can inspect it on demand', async (t) => {
  const f = office(t)
  f.send({ ...ask, body: 'Look in @library/reference. What do you see?' })
  const c = await f.tick('@tools/files list library/reference')
  assert.match(f.prompts[0].prompt, /"path":"library\/reference","folder":true/)
  assert.match(c.turns[0].observation ?? '', /Company files/)
  const done = await f.tick('No reference documents yet.')
  assert.equal(done.memos[1].body, 'No reference documents yet.')
  validateSnapshot(f.restart())
})

test('An executive who asks to check a named folder after a progress sentence reads it before replying', async (t) => {
  const f = office(t)
  const path = 'library/References/Beacon-Brain'
  mkdirSync(join(f.root, path), { recursive: true })
  writeFileSync(join(f.root, path, 'README.md'), 'We restore marine clocks. The intake tag is TIDE-761.')
  f.send({ type: 'supervision', id: worker, rank: 'executive', manager: 'E-01', staffing: true })
  f.send({
    type: 'mail',
    recipient: colleague,
    cc: [worker],
    subject: 'Read the company guide',
    body: 'Use Beacon-Brain under References, and confirm our intake tag.',
    reply: false,
  })
  f.send({ ...ask, body: 'I sent you an email! What kind of work do we do?' })
  const first = await f.tick("I'll check the library.\n\n@tools/files find Beacon-Brain")
  assert.match(f.prompts[0].prompt, /Use Beacon-Brain/)
  assert.equal(first.memos.length, 2)
  assert.equal(first.memos[1].state, 'waiting')
  assert.equal(first.turns[0].response, '@tools/files find Beacon-Brain')
  assert.match(first.turns[0].observation ?? '', /Beacon-Brain\/README.md/)
  validateSnapshot(f.restart())
  const next = await f.tick('Found the guide.\n@tools/files "library/References/Beacon-Brain/README.md"')
  assert.match(next.turns[1].observation ?? '', /TIDE-761/)
  const done = await f.tick('We restore marine clocks. Our intake tag is TIDE-761.')
  assert.match(f.prompts[2].prompt, /TIDE-761/)
  assert.equal(done.memos[2].replyTo, 'M-2')
  assert.equal(done.memos.length, 3)
  assert(!done.memos.some((m) => m.body.includes('@tools/')))
  validateSnapshot(f.restart())
  f.send({ ...ask, body: 'Which direction did I give you by email?' })
  const mail = await f.tick('Checking my inbox.\n@tools/mail M-1')
  assert.match(mail.turns[3].observation ?? '', /Use Beacon-Brain/)
  await f.tick('Confirm our intake tag using Beacon-Brain.')
  validateSnapshot(f.restart())
})

test('Chat cannot turn multiple commands or a quoted batch into an action', async (t) => {
  for (const text of [
    '@tools/files list\n@tools/files find plans',
    'Got it\n@task self Something else\n@tools/files list',
    'A sample:\n```\n@tools/mail list\n```',
  ]) {
    const f = office(t)
    f.send(ask)
    const c = await f.tick(text)
    assert.equal(c.turns[0].status, 'failed')
    assert(!c.turns[0].observation)
    assert(!c.jobs.length)
    validateSnapshot(c)
  }
})
