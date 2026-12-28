import assert from 'node:assert/strict'
import processAPI from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { analysts } from '../src/core/team'
import type { Envelope } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Sources, sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const session = 'browser-one'
const key = 'sk-synthetic-test-account'
const another = 'sk-synthetic-replacement'
const anthropic = 'sk-ant-synthetic-account'
const first = 'gpt-4.1-mini'
const second = 'gpt-5-mini'
const sonnet = 'claude-sonnet-4-6'
const company = randomUUID()
const other = randomUUID()

function bind(model: string, enabled = true, id = company): Envelope {
  return { company: id, request: randomUUID(), expected: 1, command: { type: 'bind', model, enabled } }
}

function fixture(t: TestContext) {
  const env = process.env
  process.env = { ...env, OPENAI_API_KEY: key, ANTHROPIC_API_KEY: anthropic }
  const blocked = () => {
    throw Error('Unit tests cannot start a process.')
  }
  const unsupported = t.mock.method(os, 'platform', () => 'test')
  const exec = t.mock.method(processAPI, 'execFile', blocked)
  const spawn = t.mock.method(processAPI, 'spawn', blocked)
  syncBuiltinESMExports()
  t.after(() => {
    unsupported.mock.restore()
    exec.mock.restore()
    spawn.mock.restore()
    syncBuiltinESMExports()
    process.env = env
  })
  const calls: Request[] = []
  const status: { ready: boolean; hold?: Promise<void>; answer?: string } = { ready: true }
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const req = new Request(url, options)
    calls.push(req)
    if (status.hold) await status.hold
    if (req.method === 'GET') return Response.json({ data: [first, second, sonnet].map((id) => ({ id })) })
    const usage = { input_tokens: 40, output_tokens: 9 }
    const text = status.answer ?? JSON.stringify({ status: status.ready ? 'ready' : 'unavailable' })
    const message = { type: 'message', role: 'assistant' }
    return Response.json(
      req.url.endsWith('/messages')
        ? { ...message, stop_reason: 'end_turn', usage, content: [{ type: 'text', text }] }
        : {
            status: 'completed',
            usage,
            output: [{ ...message, status: 'completed', content: [{ type: 'output_text', text }] }],
          },
    )
  })
  const s = new Sources()
  const list = (credential = key) => s.list(session, { source: 'openai', key: credential })
  const check = (ticket: string, model = first) => s.test(session, { source: 'openai', model, ticket })
  return { s, list, check, calls, status }
}

test('Discovery tickets restrict session, provider and model before any paid request', async (t) => {
  const { s, list, check, calls, status } = fixture(t)
  const listing = await list()
  assert.deepEqual(listing.models, [first, second])
  const attempt = { source: 'openai', model: first, ticket: listing.ticket }
  await assert.rejects(s.test('another-session', attempt))
  await assert.rejects(s.test(session, { ...attempt, source: 'anthropic', model: sonnet }))
  await assert.rejects(check(listing.ticket, 'gpt-4o'))
  await assert.rejects(s.test(session, { source: 'openai', model: first }))
  await assert.rejects(list(anthropic))
  assert.equal(calls.length, 1)
  const result = await check(listing.ticket)
  assert.match(result.model, /^openai\+session\/gpt-4\.1-mini@[a-f0-9]{64}$/)
  assert.deepEqual(result, { model: result.model, inputTokens: 40, outputTokens: 9 })
  assert(!JSON.stringify({ listing, result }).includes(key))
  await assert.rejects(s.prepare('another-session', bind(result.model)))
  await assert.rejects(s.prepare(session, bind(result.model.replace(first, second))))
  // A valid receipt with the wrong text does not grant the second browser a binding.
  const next = await s.list('another-session', { source: 'openai', key })
  status.ready = false
  await assert.rejects(s.test('another-session', { ...attempt, ticket: next.ticket }))
  await assert.rejects(s.prepare('another-session', bind(result.model)))
  assert.equal(calls.length, 4)
  assert(calls.every((call) => call.headers.get('authorization') === `Bearer ${key}`))
})

test('Create and bind publish pasted keys only after commit, isolated by company and lost on restart', async (t) => {
  const { s, list, check } = fixture(t)
  const { model } = await check((await list()).ticket)
  const create: Envelope = {
    ...bind(model),
    expected: 0,
    command: { type: 'create', name: 'Branch', owner: 'Alice', positions: 16, zone: 'UTC', model },
  }
  // Dropping the callback models a rejected store transaction.
  await s.prepare(session, create)
  assert.throws(() => s.credentials(company, model))
  const commit = await s.prepare(session, create)
  assert(commit)
  commit()
  assert.deepEqual(s.credentials(company, model), { source: 'openai', model: first, key })
  assert.throws(() => s.credentials(other, model))
  const publish = await s.prepare(session, bind(model, true, other))
  assert(publish)
  assert.throws(() => s.credentials(other, model))
  publish()
  const disconnect = await s.prepare(session, bind(model, false))
  assert(disconnect)
  assert.equal(s.credentials(company, model)?.key, key)
  disconnect()
  assert.throws(() => s.credentials(company, model))
  assert.equal(s.credentials(other, model)?.key, key)
  // The exact same key exists in the environment, but this binding is session-only.
  assert.throws(() => new Sources().credentials(other, model))
})

test('Disconnect revokes all pending tests of that credential, including other models, only on commit', async (t) => {
  const { s, list, check, calls } = fixture(t)
  const ticket = (await list()).ticket
  const a = await check(ticket)
  const b = await check((await list()).ticket, second)
  const pending = (await list()).ticket
  const unrelated = await check((await list(another)).ticket, second)
  const connect = await s.prepare(session, bind(a.model))
  assert(connect)
  connect()
  const disconnect = await s.prepare(session, bind(a.model, false))
  assert(disconnect)
  assert(await s.prepare(session, bind(b.model)))
  disconnect()
  await assert.rejects(s.prepare(session, bind(a.model)))
  await assert.rejects(s.prepare(session, bind(b.model)))
  const before = calls.length
  await assert.rejects(check(ticket))
  await assert.rejects(check(pending, second))
  assert.equal(calls.length, before)
  const keep = await s.prepare(session, bind(unrelated.model))
  assert(keep)
  keep()
  assert.equal(s.credentials(company, unrelated.model)?.key, another)
})

test('A late discovery or paid test cannot recreate a disconnected grant', async (t) => {
  const { s, list, check, calls, status } = fixture(t)
  const { ticket } = await list()
  const { model } = await check(ticket)
  const publish = await s.prepare(session, bind(model))
  assert(publish)
  publish()
  const paused = Promise.withResolvers<void>()
  status.hold = paused.promise
  const replies = Promise.allSettled([list(), check(ticket, second)])
  assert.equal(calls.length, 4)
  const disconnect = await s.prepare(session, bind(model, false))
  assert(disconnect)
  disconnect()
  paused.resolve()
  assert.deepEqual(
    (await replies).map((r) => r.status),
    ['rejected', 'rejected'],
  )
  await assert.rejects(s.prepare(session, bind(model)))
  assert.throws(() => s.credentials(company, model))
  // A fresh explicit connection can still be made.
  const retry = await check((await list()).ticket)
  assert.equal(retry.model, model)
})

test('Environment rotation fences old discovery tickets, pending binds and committed model IDs', async (t) => {
  const { s, calls } = fixture(t)
  const source = 'anthropic'
  const { ticket } = await s.list(session, { source })
  const attempt = { ticket, source, model: sonnet }
  const { model } = await s.test(session, attempt)
  assert.match(model, /^anthropic\+env\//)
  const publish = await s.prepare(session, bind(model))
  publish?.()
  assert.deepEqual(new Sources().credentials(company, model), { source, model: sonnet, key: anthropic })
  process.env.ANTHROPIC_API_KEY = 'sk-ant-synthetic-rotated'
  assert.throws(() => s.credentials(company, model))
  await assert.rejects(s.test(session, attempt))
  await assert.rejects(s.prepare(session, bind(model, true, other)))
  assert.equal(calls.length, 2)
  const fresh = await s.list(session, { source })
  const rotated = await s.test(session, { ...attempt, ticket: fresh.ticket })
  assert.notEqual(rotated.model, model)
  assert.equal(calls.at(-1)?.headers.get('x-api-key'), process.env.ANTHROPIC_API_KEY)
  delete process.env.ANTHROPIC_API_KEY
  assert.throws(() => s.credentials(company, rotated.model))
  await assert.rejects(s.list(session, { source }))
  assert.equal(calls.length, 4)
})

test('Native plan failures and untested IDs never fall back to a listed or bound API key', async (t) => {
  const { s, list, check, calls } = fixture(t)
  const { ticket } = await list()
  const cloud = await check(ticket)
  const publish = await s.prepare(session, bind(cloud.model))
  assert(publish)
  publish()
  for (const source of ['codex', 'claude']) {
    const id = `${source}+plan/default@${'a'.repeat(64)}`
    assert.equal(s.credentials(company, id), undefined)
    await assert.rejects(s.prepare(session, bind(id)))
    await assert.rejects(s.test(session, { source, model: 'default', ticket }))
    await assert.rejects(s.test(session, { source, model: 'default' }))
    await assert.rejects(s.test(session, { source: 'ollama', model: id }))
  }
  assert.equal(calls.length, 2)
  assert.equal(s.credentials(company, cloud.model)?.key, key)
})

test('A lost API key leaves the reply queued and unmetered until the same binding reconnects', async (t) => {
  const { calls, status } = fixture(t)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const root = mkdtempSync(join(os.tmpdir(), 'office-api-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const source = 'openai'
  const { ticket } = await sources.list(session, { source })
  const { model } = await sources.test(session, { source, ticket, model: first })
  const create: Envelope = {
    ...bind(model),
    expected: 0,
    command: {
      type: 'create',
      name: 'Depot',
      owner: 'Alice',
      zone: 'UTC',
      positions: 16,
      model,
      people: [{ ...analysts[0], model }],
    },
  }
  const publish = await sources.prepare(session, create)
  store.apply(create)
  publish?.()
  let scheduler = new Scheduler(store)
  async function ask(body: string) {
    store.apply({
      company,
      request: randomUUID(),
      expected: store.get(company).revision,
      command: { type: 'ask', recipient: 'E-101', body },
    })
    scheduler.visit(company)
    await scheduler.tick()
  }
  status.answer = 'Please send the stock file and target.'
  await ask('What do you need to get started?')
  delete process.env.OPENAI_API_KEY
  await ask('Which file format?')
  const c = store.get(company)
  assert.equal(c.memos[1].body, status.answer)
  assert.equal(c.memos[2].state, 'waiting')
  assert.equal(c.memos[2].failure, undefined)
  assert.deepEqual(c.planWaits, [{ models: [model], at: now, reason: 'apiKey' }])
  assert.match(c.events.at(-1)?.description ?? '', /Reconnect the same API key/)
  assert.deepEqual(
    c.turns.map((t) => [t.work, t.employee, t.model, t.status, t.input, t.output]),
    [[c.memos[0].id, 'E-101', model, 'verified', 40, 9]],
  )
  const state = budgetState(c, now)
  assert.equal(state.pending, 0)
  assert.equal(state.held, 0)
  assert.equal(state.spent, 49)
  assert.deepEqual(
    calls.map((req) => req.url),
    [
      'https://api.openai.com/v1/models',
      'https://api.openai.com/v1/responses',
      'https://api.openai.com/v1/responses',
    ],
  )
  assert.equal(calls[2].headers.get('authorization'), `Bearer ${key}`)
  const request = await calls[2].json()
  assert.equal(request.model, first)
  assert.match(request.input, /What do you need/)
  assert(!JSON.stringify([request, c]).includes(key))
  scheduler.shutdown()
  store.close()
  store = new Store(root)
  scheduler = new Scheduler(store)
  scheduler.visit(company)
  process.env.OPENAI_API_KEY = key
  await scheduler.tick()
  assert.equal(store.get(company).revision, c.revision)
  assert.equal(calls.length, 3)

  // A successful test does not itself release the queue. Commit the matching
  // company connection once, then let the original question proceed.
  status.answer = undefined
  const fresh = await sources.list(session, { source })
  const tested = await sources.test(session, { source, ticket: fresh.ticket, model: first })
  assert.equal(tested.model, model)
  await scheduler.tick()
  assert.equal(calls.length, 5)
  const reconnect = { ...bind(tested.model), expected: c.revision }
  const connected = await sources.prepare(session, reconnect)
  store.apply(reconnect)
  connected?.()
  status.answer = 'Use a CSV file.'
  await scheduler.tick()
  await scheduler.tick()
  const resumed = store.get(company)
  assert.equal(resumed.planWaits, undefined)
  assert.equal(resumed.memos[2].state, 'answered')
  assert.equal(resumed.memos[3].body, status.answer)
  assert.equal(resumed.turns.length, 2)
  assert.equal(resumed.turns[1].work, c.memos[2].id)
  assert.equal(resumed.turns[1].status, 'verified')
  assert.equal(budgetState(resumed, now).spent, 98)
  assert.equal(calls.length, 6)
  assert.match((await calls[5].json()).input, /Which file format/)
  scheduler.shutdown()
  store.close()
  assert(!readFileSync(join(root, `${company}.sqlite`)).includes(key))
})
