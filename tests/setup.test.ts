import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { sample } from '../src/core/inventory'
import { analysts, offline } from '../src/core/team'
import { type Command, EnvelopeSchema } from '../src/core/types'
import { validateModelSelection } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const create = { type: 'create', name: 'Depot', owner: 'Adam', zone: 'UTC', positions: 16 } as const
const local = { name: 'fixture:1b', digest: 'a'.repeat(64), size: 15_000_000 }
const model = `${local.name}@${local.digest}`
const people = analysts.map((p) => ({ ...p, model }))
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-setup-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  return {
    company,
    root,
    get store() {
      return store
    },
    current: () => store.get(company),
    send(command: Command) {
      const expected = command.type === 'create' ? 0 : store.get(company).revision
      return store.apply({ company, expected, command, request: randomUUID() }).snapshot
    },
    reopen() {
      store.close()
      store = new Store(root)
      return store.get(company)
    },
  }
}

test('invalid setup never commits a partial company, model, roster or folder', (t) => {
  const f = setup(t)
  for (const invalid of [
    { purpose: 'x'.repeat(801) },
    { purpose: 'bad\0context' },
    { model: local.name },
    { zone: 'invalid/zone' },
    { people: [analysts[0], people[1]] },
    { model, people: [people[0], { ...people[1], model: `other:1b@${local.digest}` }] },
    { people: [analysts[0], { ...analysts[1], roles: ['CEO'] }] },
    { people: Array.from({ length: 13 }, () => analysts[0]) },
  ])
    assert.throws(() => f.send({ ...create, ...invalid }))
  assert.deepEqual(f.store.list(), [])
  assert.deepEqual(readdirSync(f.root), [])
  const full = f.send({ ...create, people: Array.from({ length: 12 }, () => analysts[0]) })
  assert.equal(full.employees.length, 13)
  assert.deepEqual(full.models, [])
})

test('setup pins one installed local model, creates once and starts no work', async (t) => {
  const f = setup(t)
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url)
    return Response.json({ models: [local, { ...local, name: 'remote', remote_host: 'other' }] })
  })
  await validateModelSelection(create)
  assert.deepEqual(calls, [])
  await assert.rejects(validateModelSelection({ ...create, model: `remote@${local.digest}` }))
  await assert.rejects(validateModelSelection({ ...create, model: `${local.name}@${'b'.repeat(64)}` }))
  const input = EnvelopeSchema.parse({
    company: f.company,
    request: randomUUID(),
    expected: 0,
    command: { ...create, purpose: '  Serve local shops.  ', model, people: [people[0], analysts[1]] },
  })
  await validateModelSelection(input.command)
  const c = f.store.apply(input).snapshot
  assert.equal(c.revision, 1)
  assert.equal(c.purpose, 'Serve local shops.')
  assert.deepEqual(c.models, [model])
  assert.deepEqual(
    c.employees.map((e) => [e.id, e.model]),
    [
      ['E-01', offline],
      ['E-101', model],
      ['E-102', offline],
    ],
  )
  const scheduler = new Scheduler(f.store)
  scheduler.visit(f.company)
  await scheduler.tick()
  assert.equal(c.background, false)
  assert.equal(c.jobs.length, 0)
  assert.equal(f.current().turns.length, 0)
  assert.equal(calls.length, 3)
  assert(calls.every((url) => url === 'http://127.0.0.1:11434/api/tags'))
  assert.deepEqual(f.reopen(), c)
  assert.equal(f.store.apply(input).replay, true)
  assert.equal(f.current().revision, 1)
  const copy = f.store.apply({
    company: randomUUID(),
    request: randomUUID(),
    expected: 0,
    command: { type: 'restore', snapshot: c },
  }).snapshot
  assert(copy.reviewOnly)
  assert.equal(copy.purpose, c.purpose)
  assert.deepEqual(copy.models, [])
})

test('legacy companies preserve optional purpose on rename, can edit it and clear it', (t) => {
  const f = setup(t)
  const old = f.send(create)
  assert(!('purpose' in old))
  const copy = f.store.apply({
    company: randomUUID(),
    request: randomUUID(),
    expected: 0,
    command: { type: 'restore', snapshot: old },
  }).snapshot
  assert.equal(copy.purpose, undefined)
  f.send({ type: 'rename', name: 'Depot', purpose: '  Checked stock.  ' })
  assert.throws(() => f.send({ type: 'rename', name: 'Invalid', purpose: 'x'.repeat(801) }))
  assert.equal(f.current().name, 'Depot')
  f.send({ type: 'rename', name: 'Shelf' })
  assert.equal(f.reopen().purpose, 'Checked stock.')
  f.send({ type: 'rename', name: 'Shelf', purpose: '   ' })
  assert(!('purpose' in f.reopen()))
})

test('the current bounded company purpose follows every model turn, alongside desk context', async (t) => {
  const f = setup(t)
  const purpose = 'Support the warehouse team.'
  f.send({
    ...create,
    model,
    purpose,
    people: [...people, { ...people[1], name: 'Thomas', roles: ['Manager'] }],
  })
  const folder = f.store.workspace(f.company).path
  assert(folder)
  writeFileSync(join(folder, 'prompts', 'company.md'), 'Keep answers short.')
  const inputs: string[] = []
  const stock = { available: 8, incoming: 0, target: 12, shortfall: 4, note: 'Check incoming orders.' }
  const replies = [
    'Ready to help.',
    stock,
    stock,
    { action: 'delegate', recipient: 'E-101', body: 'Check the handoff.' },
    'The next shift can verify the order.',
    'Join us for tea in the library.',
    { decision: 'accept', reason: 'Mentions tea in the library.' },
    { action: 'interview', recipient: 'E-102', body: 'How was the review?' },
    { body: 'The brief was clear.' },
  ]
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    const reply = replies[inputs.length]
    inputs.push(JSON.parse(String(init.body)).prompt)
    return Response.json({
      done: true,
      response: typeof reply === 'string' ? reply : JSON.stringify(reply),
      prompt_eval_count: 100,
      eval_count: 34,
    })
  })
  const scheduler = new Scheduler(f.store)
  const tick = () => {
    scheduler.visit(f.company)
    return scheduler.tick()
  }
  f.send({ type: 'ask', recipient: 'E-101', body: 'Are you ready?' })
  await tick()
  assert(inputs[0].includes(purpose))
  const updated = `Warehouse operations. ${'冊'.repeat(778)}`
  f.send({ type: 'rename', name: 'Depot', purpose: updated })
  f.send({ type: 'management', manager: 'E-103', objective: 'Review handoffs.', enabled: true })
  const pair = { owner: 'E-101', reviewer: 'E-102' }
  f.send({ type: 'assign', ...pair, title: 'Count', csv: sample, target: 12 })
  for (let i = 0; i < 4; i++) await tick()
  f.send({ type: 'write', ...pair, title: 'Tea', brief: 'Invite staff to tea in the library.' })
  for (let i = 0; i < 4; i++) await tick()
  assert.equal(inputs.length, replies.length)
  assert(inputs.every((p) => p.includes('Keep answers short.')))
  // Two judgments and the delegated analysis, never the interview or routine work.
  assert.deepEqual(
    inputs.map((p) => /people .*planet .*profit/.test(p)),
    [false, false, false, true, true, false, false, true, false],
  )
  assert(inputs.slice(1).every((p) => p.includes('Warehouse operations.') && !p.includes(purpose)))
  assert(inputs.slice(1, 3).every((p) => Buffer.byteLength(p) <= 1688 && p.includes('…')))
  assert(f.current().turns.every((t) => t.status === 'verified' && t.contextDigest))
  assert.deepEqual(
    f.current().dispatches?.map((d) => d.kind),
    ['judgment', 'analysis', 'judgment', 'interview'],
  )
  assert.equal(f.reopen().purpose, updated)
})
