import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { dialogue, nextQuestion, questionPrompt } from '../src/core/conversation'
import { validateSnapshot } from '../src/core/restore'
import { seats } from '../src/core/seats'
import { analysts } from '../src/core/team'
import { type Command, CommandSchema, type Company, type WorkerCommand } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'test', digest: 'a'.repeat(64), size: 11_000_000 }
const model = `${local.name}@${local.digest}`
const create = {
  type: 'create',
  positions: 16,
  owner: 'Lee',
  name: 'Desk',
  zone: 'UTC',
  model,
  people: analysts.map((e) => ({ ...e, model })),
} as const
const recipient = 'E-101'
const observer = 'E-102'
const mail: Extract<Command, { type: 'mail' }> = {
  type: 'mail',
  recipient,
  cc: [observer],
  subject: 'Monday count',
  body: 'Please count the north shelf.',
  reply: true,
}
const ask = { type: 'ask', recipient, body: 'Private chat' } as const
function apply(c: Company | undefined, x: Command | WorkerCommand) {
  return commit(c, 'office', x, 1000 + (c?.revision ?? 0), randomUUID())
}
function start(c: Company) {
  const next = nextQuestion(c)
  assert(next)
  return apply(c, { type: 'answer', id: next.id, lease: next.id })
}
function reply(c: Company, output: string) {
  return apply(c, {
    type: 'finish',
    lease: c.turns.at(-1)?.lease ?? '',
    inputTokens: 34,
    outputTokens: 16,
    output,
  })
}
const setup = () => apply(undefined, create)

test('Chat prioritizes the installed shell and email requires a real reply', () => {
  const chat = start(apply(setup(), ask))
  const render = (shell: boolean | 'conditional') => questionPrompt(chat, 'M-1', '', [], 5800, [], '', shell)
  assert.match(render(true), /directly with the shell/)
  assert.doesNotMatch(render(true), /@tools\/files find/)
  assert.match(render('conditional'), /Use Bash .*if available.*Otherwise .*@tools\/files/)
  assert.match(render(false), /@tools\/files find/)
  assert.doesNotMatch(render(false), /Use Bash/)
  const email = start(apply(setup(), mail))
  assert.match(questionPrompt(email, 'M-1'), /Keep tool commands out of the email/)
})

test('Everyone sends one internal announcement to the full roster without starting a turn', () => {
  const people = seats(64).map(({ id }) => ({ ...create.people[0], station: id, name: `Staff ${id}` }))
  const c = apply(undefined, { ...create, positions: 64, people })
  const cc = c.employees.slice(2).map((p) => p.id)
  const announcement = { ...mail, cc, reply: false, everyone: true } as const
  assert.equal(cc.length, 63)
  assert.throws(() => apply(c, { ...announcement, cc: cc.slice(1) }))
  assert.throws(() => apply(c, { ...announcement, reply: true }))
  const sent = apply(c, announcement)
  assert.equal(sent.memos.length, 1)
  assert.equal(sent.memos[0].recipient, recipient)
  assert.deepEqual(sent.memos[0].mail, { subject: mail.subject, cc, everyone: true })
  assert.equal(nextQuestion(sent), undefined)
  assert.throws(() => apply(sent, { ...announcement, parent: 'M-1' }))
  const smaller = apply(sent, { type: 'retire', id: observer })
  assert.throws(() => apply(smaller, announcement))
  const updated = apply(smaller, { ...announcement, cc: cc.slice(1) })
  assert.equal(updated.memos[0].mail?.cc.length, 63)
  assert.equal(updated.memos[1].mail?.cc.length, 62)
  validateSnapshot(updated)
})

test('Thread context is limited to earlier mail visible to the responder, separate from chat', () => {
  let c = reply(start(apply(setup(), ask)), 'Private IM response')
  c = apply(c, { ...mail, reply: false, body: 'Unrelated same subject.' })
  c = reply(start(apply(c, mail)), 'Confidential reply to Lee.')
  const [original, response] = c.memos.slice(-2)
  assert.deepEqual(response.mail, { cc: [], subject: mail.subject, parent: original.id })
  assert.equal(response.replyTo, original.id)
  assert.equal(response.recipient, 'E-01')
  assert.equal(nextQuestion(c), undefined)
  assert.equal(dialogue(c, recipient).length, 2)
  assert.equal(dialogue(c, observer).length, 0)
  const follow = start(apply(c, { ...mail, parent: response.id, body: 'What else do you need?' }))
  const text = questionPrompt(follow, follow.memos.at(-1)?.id ?? '', 'Desk instructions', ['forbidden-tool'])
  assert.match(text, /Monday count/)
  assert.match(text, /north shelf/)
  assert.match(text, /Confidential reply/)
  assert.match(text, /Desk instructions/)
  assert.doesNotMatch(text, /Unrelated|Private IM|Private chat|forbidden-tool/)
  const toCC = start(
    apply(c, { ...mail, cc: [], recipient: observer, parent: original.id, body: 'Second opinion?' }),
  )
  const scoped = questionPrompt(toCC, toCC.memos.at(-1)?.id ?? '')
  assert.match(scoped, /north shelf/)
  assert.doesNotMatch(scoped, /Confidential reply|Unrelated/)
  const chat = start(apply(c, ask))
  assert.doesNotMatch(questionPrompt(chat, chat.memos.at(-1)?.id ?? ''), /Confidential reply|north shelf/)
})

test('Only one active answer per employee across chat and email, no extra wake-up for CC', () => {
  const waiting = apply(setup(), mail)
  assert.throws(() => apply(waiting, ask))
  assert.throws(() => apply(start(waiting), mail))
  assert.throws(() => apply(apply(setup(), ask), mail))
  const closed = reply(start(waiting), 'Confirmed')
  assert.equal(closed.turns.length, 1)
  assert.equal(closed.turns[0].employee, recipient)
  assert.equal(closed.memos.length, 2)
  assert.equal(closed.jobs.length, 0)
  assert.throws(() => reply(closed, 'Again'))
  assert.equal(nextQuestion(apply(waiting, { ...mail, reply: false }))?.id, 'M-1')
  assert.equal(nextQuestion(apply(closed, { ...ask, recipient: observer }))?.recipient, observer)
  const stopped = apply(start(waiting), { type: 'cancelQuestion', id: 'M-1' })
  const late = reply(stopped, 'Never deliver')
  assert.equal(late.memos[0].state, 'canceled')
  assert.equal(late.memos.length, 1)
  assert.equal(late.turns[0].output, 16)
  validateSnapshot(late)
})

test('Mail validates the actual roster, parent, content and owner identity', () => {
  const c = apply(setup(), { type: 'memo', kind: 'message', recipient, body: 'Not mail' })
  for (const change of [
    { recipient: 'E-01' },
    { recipient: 'E-999' },
    { cc: ['E-01'] },
    { cc: [recipient] },
    { cc: [observer, observer] },
    { cc: ['E-999'] },
    { cc: ['outside@example.com'] },
    { subject: ' ' },
    { subject: 'first\nCc: E-123' },
    { body: 'x'.repeat(1201) },
    { reply: false, body: 'x'.repeat(4001) },
    { parent: 'M-1' },
    { parent: 'M-99' },
    { author: 'E-102' },
  ])
    assert.throws(() => apply(c, { ...mail, ...change }))
  assert(!CommandSchema.safeParse({ ...mail, body: 'x'.repeat(1201) }).success)
  assert.throws(() =>
    apply(apply(c, { ...mail, cc: [], reply: false }), {
      ...mail,
      recipient: observer,
      cc: [],
      parent: 'M-2',
    }),
  )
  const example = apply(undefined, { type: 'example' })
  const note = { ...mail, recipient: 'E-17', cc: ['E-02'], body: 'x'.repeat(4000), reply: false }
  assert.equal(apply(example, note).memos[0].body.length, 4000)
  assert.throws(() => apply(example, { ...note, reply: true, body: 'Hello' }))
  const restored = apply(undefined, { type: 'restore', snapshot: c })
  assert.throws(() => apply(restored, { ...mail, reply: false }))
})

test('Restore checks message identity, original audience, thread and the verified reply', () => {
  const c = reply(start(apply(setup(), mail)), 'The north shelf is clear.')
  validateSnapshot(c)
  for (const change of [
    (s: Company) => {
      s.memos[0].mail = { cc: [recipient], subject: 'Monday count' }
    },
    (s: Company) => {
      s.memos[1].mail = { cc: [observer], subject: 'Monday count', parent: 'M-1' }
    },
    (s: Company) => {
      s.memos[1].mail = { cc: [], subject: 'Wrong', parent: 'M-1' }
    },
    (s: Company) => {
      s.memos[1].mail = { cc: [], subject: 'Monday count', parent: 'M-2' }
    },
    (s: Company) => {
      s.memos[1].mail = undefined
    },
    (s: Company) => {
      s.memos[0].author = recipient
    },
    (s: Company) => {
      s.memos[1].body = 'Forged reply'
    },
    (s: Company) => {
      s.memos[0].profile = true
    },
  ]) {
    const copy = structuredClone(c)
    change(copy)
    assert.throws(() => validateSnapshot(copy))
  }
})

test('One durable delivery per participant, one plain-text reply, no tool or file expansion from the original email', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'office-mail-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const company = randomUUID()
  store.apply({ company, request: randomUUID(), expected: 0, command: create })
  const folder = store.workspace(company).path
  assert(folder)
  writeFileSync(join(folder, 'library/data.txt'), 'Never expand this file.')
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    calls.push(JSON.parse(String(init.body)).prompt)
    return Response.json({
      done: true,
      response: '@tools/copy.js inert text',
      prompt_eval_count: 100,
      eval_count: 7,
    })
  })
  const envelope = {
    company,
    request: randomUUID(),
    expected: 1,
    command: { ...mail, body: '@tools/copy.js mail\n@library/data.txt' },
  }
  store.apply(envelope)
  assert(store.apply(envelope).replay)
  const scheduler = new Scheduler(store)
  scheduler.visit(company)
  await scheduler.tick()
  await scheduler.tick()
  const c = store.get(company)
  assert.equal(calls.length, 1)
  assert.doesNotMatch(calls[0], /Never expand/)
  assert.equal(c.memos[1].body, '@tools/copy.js inert text')
  assert.equal(c.turns[0].status, 'verified')
  const path = (employee: string, id: string) => join(folder, 'desks', employee, 'messages', `${id}.txt`)
  const original = readFileSync(path('E-01', 'M-1'), 'utf8')
  assert.match(original, /Cc E-102 .*Subject: Monday count/)
  for (const who of [recipient, observer]) assert.equal(readFileSync(path(who, 'M-1'), 'utf8'), original)
  assert(!existsSync(path(observer, 'M-2')))
  const response = readFileSync(path(recipient, 'M-2'), 'utf8')
  assert.equal(readFileSync(path('E-01', 'M-2'), 'utf8'), response)
  rmSync(path(observer, 'M-1'))
  store.close()
  store = new Store(root)
  assert(store.apply(envelope).replay)
  assert.equal(readFileSync(path(observer, 'M-1'), 'utf8'), original)
  assert(!existsSync(path(observer, 'M-2')))
  const announcement = {
    company,
    request: randomUUID(),
    expected: store.get(company).revision,
    command: { ...mail, reply: false, everyone: true } as const,
  }
  store.apply(announcement)
  store.close()
  store = new Store(root)
  assert(store.apply(announcement).replay)
  const notice = readFileSync(path('E-01', 'M-3'), 'utf8')
  assert.match(notice, /To Everyone · E-101, E-102/)
  for (const who of [recipient, observer]) assert.equal(readFileSync(path(who, 'M-3'), 'utf8'), notice)
  assert.equal(store.get(company).turns.length, 1)
})
