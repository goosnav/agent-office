import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { commit } from '../src/core/company'
import { nextQuestion, questionPrompt } from '../src/core/conversation'
import { renderProfile } from '../src/core/profile'
import { validateSnapshot } from '../src/core/restore'
import { analysts, offline } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'test:1b', digest: 'c'.repeat(64), size: 20_000_000 }
const model = `${local.name}@${local.digest}`
const people = analysts.map((p) => ({ ...p, model }))
const start = {
  type: 'create',
  owner: 'Adam',
  name: 'Depot',
  purpose: 'Keep parts available.',
  zone: 'UTC',
  positions: 16,
  model,
  people,
  develop: true,
} as const
const recipient = 'E-101'
const ask = { type: 'ask', recipient, body: 'Which parts are missing?' } as const
const draft = {
  Role: 'Check inventory',
  Objective: 'Keep parts in stock.',
  Boundaries: 'Do not order.',
  Relationships: 'Refer gaps to Julian.',
}
const answer = { type: 'answer', id: 'M-1', lease: 'profile' } as const
const finish = {
  type: 'finish',
  lease: 'profile',
  inputTokens: 201,
  outputTokens: 50,
  output: JSON.stringify(draft),
} as const

function run(c: Company | undefined, x: Command | WorkerCommand) {
  return commit(c, c?.id ?? randomUUID(), x, Date.now(), randomUUID())
}

test('one brief per opted-in AI hire, with a separate lane for direct questions', () => {
  let c = run(undefined, { ...start, people: [{ ...people[0], model: offline }] })
  assert.equal(c.memos.length, 0)
  c = run(c, { type: 'hire', people, develop: true })
  assert.deepEqual(
    c.memos.map((m) => m.recipient),
    ['E-102', 'E-103'],
  )
  c = run(c, { ...ask, recipient: 'E-102' })
  assert.equal(nextQuestion(c)?.id, 'M-3')
  assert.throws(() => run(c, { ...ask, recipient: 'E-102' }))
  validateSnapshot(c)
  c = run(c, { type: 'cancelQuestion', id: 'M-3' })
  assert.equal(nextQuestion(c)?.id, 'M-1')
  c = run(c, answer)
  const prompt = questionPrompt(c, 'M-1')
  assert.match(prompt, /Julian/)
  assert.match(prompt, /Adam/)
  assert(prompt.includes(people[0].charter))
  assert(!prompt.includes(people[1].charter))
  c = run(c, finish)
  assert.equal(c.memos.at(-1)?.body, renderProfile(finish.output))
  assert.equal(c.employees[2].charter, people[0].charter)
  assert.equal(c.employees[2].revision, 1)
  assert.equal(c.turns[0].status, 'verified')
  validateSnapshot(c)
})

test('bad output, cancellation and late usage preserve the original profile and create no powers', () => {
  const running = run(run(undefined, start), answer)
  for (const output of [
    'oops',
    JSON.stringify({ ...draft, Boundaries: ' ' }),
    JSON.stringify({ ...draft, permission: 'shell' }),
    JSON.stringify({ ...draft, Role: 'x'.repeat(500) }),
  ]) {
    const c = run(running, { ...finish, output })
    assert.equal(c.memos[0].state, 'failed')
    assert.equal(c.turns[0].status, 'failed')
    assert.equal(c.turns[0].input, 201)
    assert.deepEqual(c.employees, running.employees)
    assert.equal(c.memos.length, 2)
    validateSnapshot(c)
  }
  const edited = run(running, { ...people[0], type: 'edit', id: recipient, charter: 'New duties.' })
  const late = run(edited, finish)
  assert.equal(late.memos[0].state, 'canceled')
  assert.equal(late.employees[1].charter, 'New duties.')
  assert.equal(late.turns[0].output, 50)
  assert.equal(late.memos.length, 2)
  validateSnapshot(late)
})

test('a brief is editable, scoped and low priority, with no automatic reference or tool expansion', async (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), 'ao-role-'))
  const company = randomUUID()
  let store = new Store(dir)
  t.after(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function send(command: Command) {
    store.apply({
      company,
      command,
      expected: command.type === 'create' ? 0 : store.get(company).revision,
      request: randomUUID(),
    })
  }
  send({ ...start, people: [people[0]] })
  const root = store.workspace(company).path
  assert(root)
  writeFileSync(join(root, 'prompts', 'profile.md'), 'Focus on bearings.')
  const path = join(root, 'desks', recipient, 'role.md')
  const inputs: string[] = []
  const draftWithRefs = { ...draft, Objective: 'Read @library/missing.md and @tool/foo.' }
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    const { prompt, format } = JSON.parse(String(init.body))
    if (!inputs.length) assert.deepEqual(format.required, Object.keys(draft))
    inputs.push(prompt)
    return Response.json({
      done: true,
      prompt_eval_count: 170,
      eval_count: 45,
      response: inputs.length === 1 ? JSON.stringify(draftWithRefs) : 'Check the approved report.',
    })
  })
  async function tick() {
    const scheduler = new Scheduler(store)
    scheduler.visit(company)
    await scheduler.tick()
  }
  await tick()
  assert.match(inputs[0], /Keep parts available/)
  assert.match(inputs[0], /Focus on bearings/)
  assert.match(readFileSync(path, 'utf8'), /missing.md/)
  send(ask)
  await tick()
  assert.equal(inputs[1].match(/missing.md/g)?.length, 1)
  writeFileSync(path, 'A new specialization in bearings.')
  store.close()
  store = new Store(dir)
  await tick()
  assert.equal(inputs.length, 2)
  send(ask)
  await tick()
  assert.match(inputs[2], /A new specialization/)
  assert.doesNotMatch(inputs[2], /missing.md|Focus on bearings/)
  for (const content of ['', 'x'.repeat(2100)]) {
    writeFileSync(path, content)
    send(ask)
    await tick()
    assert.doesNotMatch(inputs.at(-1) ?? '', /Role brief|missing.md/)
  }
  assert.equal(inputs.length, 5)
  assert(store.get(company).turns.every((t) => t.status === 'verified'))
  validateSnapshot(store.get(company))
})
