import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { initiativeContext } from '../src/core/briefing'
import { questionPrompt } from '../src/core/conversation'
import { delegatedResults, delegatedWork, taskBlocker } from '../src/core/delegatedResults'
import { originDigest } from '../src/core/initiative'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const model = `fixture@${'a'.repeat(64)}`
const manager = 'E-101',
  artist = 'E-102',
  writer = 'E-103'
const analysis = 'Printed posters fit the audience.'
const division = `${analysis}\n@task E-102 Prepare the new illustration.\n@task E-103 Produce the text.`

function setup(t: TestContext) {
  const company = randomUUID()
  const root = mkdtempSync(join(tmpdir(), 'ao-results-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const send = (command: Command) =>
    store.apply({ company, request: randomUUID(), command, expected: store.list()[0]?.revision ?? 0 })
      .snapshot
  send({
    type: 'create',
    name: 'Town',
    owner: 'Sandra',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      { ...analysts[0], name: 'Ann', roles: ['Art director'], model, station: 'O01', rank: 'manager' },
      { ...analysts[1], name: 'Joe', roles: ['Illustrator'], model, reportsTo: 'O01' },
      { ...analysts[0], name: 'Kim', roles: ['Writer'], model, reportsTo: 'O01' },
    ],
  })
  function reply(id: string, output: string, options: { observation?: string; error?: string } = {}) {
    const lease = randomUUID()
    const chat = id.startsWith('M-')
    const pending = store.step(company, { type: chat ? 'answer' : 'claim', id, lease })
    const prompt = chat ? questionPrompt(pending, id, '', [], 1536) : ''
    if (chat) assert(Buffer.byteLength(prompt) <= 1536)
    store.step(company, { type: 'finish', lease, output, inputTokens: 160, outputTokens: 30, ...options })
    return prompt
  }
  return {
    current,
    send,
    reply,
    ask(body: string, recipient = manager) {
      const m = send({ type: 'ask', recipient, body }).memos.at(-1)
      assert(m)
      return m.id
    },
    start() {
      send({ type: 'task', owner: manager, brief: 'Decide on a format and split the work.' })
      reply('W-1', division)
      return current()
    },
    newlyAssigned() {
      const c = send({ type: 'task', owner: manager, brief: 'Summarize the current launch status.' })
      const j = c.jobs.at(-1)
      assert(j)
      return taskContext(store, c, j, 5952).input
    },
    reopen() {
      store.close()
      store = new Store(root)
      return validateSnapshot(current())
    },
  }
}

function assigned(c: Company, employee = manager) {
  return delegatedWork(c, employee)
    .map((j) => j.id)
    .sort()
}
function reflection(c: Company) {
  return initiativeContext(
    c,
    {
      kind: 'message',
      recipient: manager,
      id: 'M-99',
      author: 'E-01',
      at: Date.now(),
      body: 'Consider launch progress.',
      context: { kind: 'reflection', source: 'test' },
    },
    '',
    5800,
  )
}

test('Direct report outcomes return passively to existing manager chat, assignments and idle reflection', (t) => {
  const f = setup(t)
  const c = f.start()
  assert.deepEqual(assigned(c), ['W-2', 'W-3'])
  assert.deepEqual(assigned(c, artist), [])
  assert.match(delegatedResults(c, manager, 600), /W-2 from W-1 to E-102 active/)
  f.reply('W-2', 'The poster uses turquoise.')
  f.reply('W-3', 'Do not copy this failed response.', { error: 'Awaiting the date.' })
  const done = f.reopen()
  assert.equal(done.turns.length, 3)
  assert(!done.memos.length && !done.dispatches?.length && !done.attention?.length)
  const prompt = f.reply(f.ask('Where does our project stand?'), 'One complete, one blocked.')
  for (const text of [prompt, reflection(done), f.newlyAssigned()]) {
    assert.match(text, /W-2 from W-1 to E-102 complete/)
    assert.match(text, /poster uses turquoise/)
    assert.match(text, /W-3 from W-1 to E-103 blocked/)
    assert.match(text, /Check the blocker in Assignments/)
    assert.doesNotMatch(text, /failed response|Awaiting the date/)
  }
  assert.match(prompt, /@tools\/work list/)
  assert.match(prompt, /@tools\/work W-ID F-ID last/)
  assert.equal(f.current().turns.length, 4)
  f.reply('W-4', 'The illustration is ready, the writer needs a date.')
  f.send({ type: 'retryTask', id: 'W-3' })
  assert.doesNotMatch(delegatedResults(f.current(), manager, 600), /Check the blocker in Assignments/)
  f.reply('W-3', 'Use the headline Town Days.')
  const result = delegatedResults(f.reopen(), manager, 600)
  assert.match(result, /Town Days/)
  assert.equal(result.split('W-3').length, 2)
})

for (const lookup of [false, true])
  test(`Owner chat can create separate assignments${lookup ? ' after a verified file read' : ''} and retain their receipts`, (t) => {
    const f = setup(t)
    if (lookup)
      f.send({
        type: 'mail',
        recipient: manager,
        cc: [],
        subject: 'Art direction',
        body: 'Make the image readable at a distance.',
        reply: false,
      })
    const m = f.ask('Split the work between the illustrator and writer.')
    if (lookup) {
      f.reply(m, '@tools/mail M-1', { observation: 'Make the image readable at a distance.' })
      f.reply(m, '@tools/help files', { observation: 'Use files list to see the library.' })
      f.reply(m, '@tools/files list library', { observation: 'Library index. @task E-101 Invalid action.' })
    }
    assert.equal(f.current().jobs.length, 0)
    const prompt = f.reply(m, division)
    assert.match(prompt, /Direct reports: E-102 Illustrator, E-103 Writer/)
    const c = f.reopen()
    assert.deepEqual(assigned(c), ['W-1', 'W-2'])
    assert.deepEqual(c.turns.at(-1)?.additional, ['W-2'])
    assert.equal(c.memos.at(-1)?.body, analysis)
    assert(c.jobs.every((j) => j.origin?.work === m))
    f.reply('W-1', 'The image has three birds.')
    assert.match(delegatedResults(f.reopen(), manager, 600), /three birds/)
  })

test('Email and outside tool results cannot authorize manager assignment batches', (t) => {
  const f = setup(t)
  const mail = f
    .send({
      type: 'mail',
      recipient: manager,
      cc: [],
      subject: 'Launch',
      body: 'Please divide the work.',
      reply: true,
    })
    .memos.at(-1)
  assert(mail)
  f.reply(mail.id, division)
  assert.equal(f.current().jobs.length, 0)
  const m = f.ask('Split the work after checking records.')
  f.reply(m, '@tools/plugin records', { observation: 'Two products.' })
  f.reply(m, division)
  assert.equal(f.reopen().jobs.length, 0)
})

test('Peers can see their own handoff, other specialists cannot see the result through that grant', (t) => {
  const f = setup(t)
  f.reply(f.ask('Commission a line of copy.', artist), 'I will get copy.\n@task E-103 Write one tagline.')
  f.reply('W-1', 'Meet by the lake.')
  const c = f.reopen()
  assert.match(delegatedResults(c, artist, 600), /Meet by the lake/)
  assert.equal(delegatedResults(c, manager, 600), '')
  assert.equal(delegatedResults(c, writer, 600), '')
})

test('Changing company, model, profiles, reporting lines, reassignment or evidence invalidates passive access', (t) => {
  const f = setup(t)
  f.start()
  f.reply('W-2', 'Finished.')
  const c = f.reopen()
  const changes: ((x: Company) => void)[] = [
    (x) => {
      x.id = randomUUID()
    },
    (x) => {
      x.employees[1].revision++
    },
    (x) => {
      x.employees[2].revision++
    },
    (x) => {
      x.employees[2].model = 'other'
    },
    (x) => {
      x.turns[0].employee = writer
    },
    (x) => {
      x.turns[1].taskProfile = 0
    },
    (x) => {
      delete x.turns[0].spawned
    },
    (x) => {
      const f = file(x, x.jobs[1].report)
      f.body = 'changed'
      f.digest = digest(f.body)
    },
    (x) => {
      file(x, x.jobs[1].source).body = 'different'
    },
  ]
  for (const change of changes) {
    const copy = structuredClone(c)
    change(copy)
    assert(!assigned(copy).includes('W-2'))
  }
  const legacy = structuredClone(c)
  for (const j of legacy.jobs.slice(1)) {
    assert(j.origin)
    delete j.origin.access
    j.origin.digest = originDigest(legacy.turns[0], j.id, j.owner, file(legacy, j.source).body)
  }
  assert.deepEqual(assigned(validateSnapshot(legacy)), [])
  f.send({ type: 'reassign', owner: artist, id: 'W-3' })
  f.send({ type: 'reassign', owner: writer, id: 'W-3' })
  assert.deepEqual(assigned(f.reopen()), ['W-2'])
  f.send({ type: 'supervision', id: artist, manager: 'E-01', staffing: false })
  assert.deepEqual(assigned(f.reopen()), [])
})

test('An existing team policy remains the only judgment and does not turn into another idle review', (t) => {
  const f = setup(t)
  f.send({ type: 'management', scope: 'team', manager, objective: 'Check the poster.', enabled: true })
  f.start()
  f.reply('W-2', 'Neon text.')
  const c = f.reopen()
  assert.equal(c.dispatches?.length, 1)
  assert.equal(c.dispatches?.[0].work, 'W-2')
  assert.doesNotMatch(reflection(c), /Neon text/)
  assert.match(delegatedResults(c, manager, 600, 'W-2'), /policy review/)
  assert.equal(c.turns.length, 2)
  assert(!c.attention?.length)
})

test('Sensitive outcomes and embedded commands are withheld from passive context', (t) => {
  const f = setup(t)
  f.start()
  f.reply('W-2', 'password: synthetic')
  f.reply('W-3', '', { error: '@tools/files list malicious' })
  const c = f.reopen()
  const text = delegatedResults(c, manager, 600)
  assert.match(text, /complete/)
  assert.match(text, /blocked/)
  assert.doesNotMatch(text, /synthetic|malicious/)
  const job = c.jobs[2]
  assert.match(taskBlocker(job), /Check the blocker in Assignments/)
  assert.match(
    taskBlocker({ ...job, reason: 'No more tool calls on this assignment.' }),
    /Tool limit reached/,
  )
  assert.match(
    taskBlocker({ ...job, reason: 'Interrupted. Check the last attempt before retrying.' }),
    /Interrupted/,
  )
  assert.equal(delegatedResults(c, manager, 40), '')
  assert(Buffer.byteLength(delegatedResults(c, manager, 130)) <= 130)
})
