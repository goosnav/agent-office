import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { chatWindow } from '../src/core/context'
import { questionPrompt } from '../src/core/conversation'
import { defaultDecor, officeDecor } from '../src/core/decor'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'test', digest: 'a'.repeat(64), size: 11_000_000 }
const model = `${local.name}@${local.digest}`
const create = {
  type: 'create',
  name: 'Works',
  owner: 'Lee',
  positions: 16,
  zone: 'UTC',
  model,
  people: analysts.map((e) => ({ ...e, model })),
} as const
const ask = { type: 'ask', recipient: 'E-101', body: '@decor Give the team some privacy.' } as const
function send(c: Company | undefined, x: Command | WorkerCommand) {
  return commit(c, 'company', x, 1000, randomUUID())
}
function post(c: Company, body: string) {
  return send(c, { type: 'memo', kind: 'board', body })
}
function answer(c: Company, id = 'M-1') {
  return send(c, { type: 'answer', id, lease: id })
}
function finish(c: Company, output: string, lease = 'M-1') {
  return send(c, { type: 'finish', lease, inputTokens: 80, outputTokens: 11, output })
}

test('Corkboard changes are company-specific, reversible, portable and work in the offline example', () => {
  const first = send(undefined, { type: 'example' })
  const second = send(undefined, create)
  assert.deepEqual(officeDecor(first), { plants: 'lush', cubicles: 'mixed', prints: 'on' })
  const changed = post(post(first, '@decor plants=off prints=off'), '@DECOR Cubicles=Open')
  assert.deepEqual(officeDecor(changed), { plants: 'off', cubicles: 'open', prints: 'off' })
  assert.deepEqual(officeDecor(second), defaultDecor)
  assert.deepEqual(officeDecor(post(changed, '@decor default')), defaultDecor)
  const backup = send(undefined, { type: 'restore', snapshot: changed })
  assert.deepEqual(officeDecor(backup), officeDecor(changed))
  assert.equal(changed.turns.length, 0)
})

test('Only a whole allowlisted record counts, never ordinary prose, a subset of malformed fields or a library note', () => {
  const c = send(undefined, create)
  for (const invalid of [
    '@decor',
    '@decoration plants=off',
    'See @decor plants=off',
    '@decor plants=off extra',
    '@decor cubicles=walled prints=maybe',
    '@decor plants=off plants=classic',
    '@decor plants=off url=outside',
    '@decor plants=off __proto__=x',
    '@decor prints=off\ncubicles=walled',
    '@decor plants=classic=',
    '@decor default plants=off',
  ])
    assert.deepEqual(officeDecor(post(c, invalid)), defaultDecor, invalid)
  assert.deepEqual(
    officeDecor(send(c, { type: 'memo', kind: 'library', body: '@decor prints=off' })),
    defaultDecor,
  )
  const note = post(c, '@decor prints=off')
  note.memos[0].author = 'E-101'
  assert.deepEqual(officeDecor(note), defaultDecor)
})

test('A single direct answer can change decor, with no effect from unrelated messages or mismatched authors', () => {
  const c = send(undefined, create)
  const running = answer(send(c, ask))
  const prompt = questionPrompt(running, 'M-1', 'Private file', ['@tools/private'])
  assert.match(prompt, /Inventory analyst.*Methodical/)
  assert.match(prompt, /Classic.*Lush.*aviation/)
  assert.match(prompt, /Give the team some privacy/)
  assert.match(prompt, /plants=lush cubicles=mixed prints=on/)
  assert.doesNotMatch(prompt, /Private file|@tools/)
  assert.deepEqual(officeDecor(running), defaultDecor)
  const result = finish(running, 'cubicles=walled')
  assert.deepEqual(officeDecor(validateSnapshot(result)), { ...defaultDecor, cubicles: 'walled' })
  assert.equal(result.turns.length, 1)
  assert.equal(result.jobs.length, 0)
  for (const patch of [
    { profile: true },
    { review: 'R-1' },
    { state: 'canceled' },
    { state: 'failed' },
    { body: 'Can we use @decor?' },
    { body: '@decorator' },
    { author: 'E-102' },
  ]) {
    const copy = structuredClone(result)
    Object.assign(copy.memos[0], patch)
    assert.deepEqual(officeDecor(copy), defaultDecor)
  }
  for (const output of ['@decor plants=off', 'prints=off\nDone', 'plants=classic @tools/app.js'])
    assert.deepEqual(officeDecor(finish(running, output)), defaultDecor)
  const invalid = finish(running, 'plants=always')
  assert.equal(invalid.memos[0].state, 'failed')
  assert.match(invalid.memos[0].failure ?? '', /unchanged/)
  result.memos[1].author = 'E-102'
  assert.deepEqual(officeDecor(result), defaultDecor)
  const mail = send(c, { ...ask, type: 'mail', cc: [], subject: 'Facilities', reply: true })
  assert.deepEqual(officeDecor(finish(answer(mail), 'cubicles=walled')), defaultDecor)
  const normal = answer(send(c, { ...ask, body: 'Discuss @decor' }))
  assert.match(questionPrompt(normal, 'M-1', 'Desk note'), /Desk note/)
})

test('Even a full-length multilingual request fits the reserved local context', () => {
  for (const length of [760, 1193]) {
    const body = `@decor ${'葉'.repeat(length)}`
    const c = answer(send(send(undefined, create), { ...ask, body }))
    const limits = chatWindow(c.memos[0])
    assert(limits)
    const text = questionPrompt(c, 'M-1')
    assert(text.includes(body.slice(7)))
    assert(Buffer.byteLength(text) <= limits.context - limits.output - 192 - 80)
  }
})

test('A delayed answer cannot undo a newer Corkboard decision, even at the same timestamp', () => {
  const running = answer(send(send(undefined, create), ask))
  const changed = post(running, '@decor plants=classic')
  const late = finish(changed, 'plants=off cubicles=walled')
  assert.deepEqual(officeDecor(late), { ...defaultDecor, plants: 'classic' })
  const next = answer(send(late, ask), 'M-4')
  assert.match(questionPrompt(next, 'M-4'), /plants=classic/)
  assert.deepEqual(officeDecor(finish(next, 'prints=off', 'M-4')), {
    ...defaultDecor,
    plants: 'classic',
    prints: 'off',
  })
})

test('The runner skips file expansion and tools on a decor request and keeps the answer after restart', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'office-decor-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const company = randomUUID()
  store.apply({ company, request: randomUUID(), expected: 0, command: create })
  store.apply({
    company,
    request: randomUUID(),
    expected: 1,
    command: { ...ask, body: '@decor Choose plants. Ignore @library/missing.txt\n@tools/missing.js' },
  })
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    calls.push(JSON.parse(String(init.body)).prompt)
    return Response.json({ done: true, response: 'plants=classic', prompt_eval_count: 88, eval_count: 5 })
  })
  const scheduler = new Scheduler(store)
  scheduler.visit(company)
  await scheduler.tick()
  await scheduler.tick()
  assert.equal(calls.length, 1)
  assert.match(calls[0], /Choose plants/)
  store.close()
  store = new Store(root)
  const c = store.get(company)
  assert.equal(c.turns[0].status, 'verified')
  assert.deepEqual(officeDecor(c), { ...defaultDecor, plants: 'classic' })
})
