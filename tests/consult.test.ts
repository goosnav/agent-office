import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { openZip, saveZip } from '../src/browser/backup'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'fixture:1b', digest: 'a'.repeat(64), size: 15_000_000 }
const model = `${local.name}@${local.digest}`
const brief = 'Draft one line for the river crew with the Orion code. See @desk/booking.txt.'
const code = 'BAY-840231'
const reply = `Orion is booked under ${code}.`
const answer = `River crew, use ${code} for Orion.`

function assignment(t: TestContext, question: string) {
  const root = mkdtempSync(join(tmpdir(), 'ao-consult-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const send = (command: Command) =>
    store.apply({ company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 })
  send({
    type: 'create',
    name: 'Exhibit Services',
    owner: 'Daniel',
    zone: 'UTC',
    positions: 16,
    model,
    people: analysts.map((profile) => ({ ...profile, model })),
  })
  const desks = join(root, 'company-001', 'desks')
  writeFileSync(join(desks, 'E-101/files/booking.txt'), 'Crew contact is Conrad.')
  writeFileSync(join(desks, 'E-102/context.md'), `Orion code is ${code}. Other bookings in @desk/routes.txt.`)
  writeFileSync(join(desks, 'E-102/files/routes.txt'), 'Maple crossing')
  writeFileSync(join(desks, 'E-102/files/secret.txt'), 'Willow landing')
  writeFileSync(join(desks, 'E-102/tools.txt'), 'read desk/routes.txt\n')
  send({ type: 'task', owner: 'E-101', brief })
  send({ type: 'play' })

  const responses = [`@tools/ask E-102 ${question}`, reply, answer]
  const prompts: string[] = []
  const during: (() => void)[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert(url.endsWith('/generate'))
    const { system, prompt } = JSON.parse(String(init.body))
    const i = prompts.length
    prompts.push([system, prompt].join('\n'))
    during[i]?.()
    return Response.json({
      done: true,
      response: responses[i],
      prompt_eval_count: 150 + i,
      eval_count: 12 + i,
    })
  })
  async function tick(outcome: 'verified' | 'failed' | 'unsent' = 'verified') {
    const before = prompts.length
    await new Scheduler(store).tick()
    store.close()
    store = new Store(root)
    const c = store.get(company)
    assert.equal(prompts.length, before + Number(outcome !== 'unsent'), c.jobs[0].reason)
    assert.equal(c.turns.length, before + 1, c.jobs[0].reason)
    assert.equal(c.turns[before].status, outcome === 'unsent' ? 'failed' : outcome, c.jobs[0].reason)
    return { c, input: prompts[before] }
  }
  async function transfer() {
    const current = store.get(company)
    const passphrase = randomUUID()
    const zip = await saveZip(current, passphrase, store.portable(company, current.revision))
    const bundle = await openZip(zip, passphrase)
    const copy = randomUUID()
    store.apply({
      company: copy,
      request: randomUUID(),
      expected: 0,
      command: { type: 'importCompany', ...bundle },
    })
    store.close()
    store = new Store(root)
    const restored = store.get(copy)
    assert(restored.paused && !restored.background && !restored.models.length)
    assert(!restored.jobs[0].consult)
    assert.equal(restored.turns.length, current.turns.length)
    return { restored, path: join(root, 'company-002', 'desks') }
  }
  return { desks, tick, responses, transfer, send, during }
}

test('A direct assignment asks a colleague once and resumes with the reply across restarts', async (t) => {
  const question = 'What is the Orion code?'
  const { tick, desks, responses } = assignment(t, question)
  const first = await tick()
  assert(first.input.includes(brief) && first.input.includes('Conrad'))
  assert(first.input.includes('@tools/ask') && !first.input.includes(code))
  assert(!first.c.jobs[0].report)
  const mailbox = (id: string, suffix = '') => join(desks, id, 'messages', `W-1-Q-1${suffix}.txt`)
  assert(!existsSync(mailbox('E-102')))

  const colleague = await tick()
  assert(colleague.input.includes(question) && colleague.input.includes(code))
  assert.doesNotMatch(colleague.input, /river crew|Conrad|booking\.txt|Maple crossing|@tools\//i)
  assert(!colleague.c.jobs[0].report)
  for (const id of ['E-101', 'E-102']) {
    const received = readFileSync(mailbox(id), 'utf8')
    assert(received.includes(question))
    assert.doesNotMatch(received, /Conrad|booking\.txt|river crew/)
    assert(readFileSync(mailbox(id, '-reply'), 'utf8').includes(reply))
  }
  assert(!existsSync(mailbox('E-01')))

  const { c, input } = await tick()
  assert(input.includes(brief) && input.includes(reply))
  assert.equal(c.jobs.length, 1)
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  const result = c.files.find((f) => f.id === job.report)
  assert(result && result.author === 'E-101' && result.body === answer)
  assert.equal(readFileSync(join(desks, 'E-101/files', `${result.id}-result.md`), 'utf8'), answer)
  assert.equal(new Set(c.turns.map((turn) => turn.lease)).size, 3)
  assert.deepEqual(
    c.turns.map((turn) => [turn.employee, turn.response, turn.input, turn.output]),
    [
      ['E-101', responses[0], 150, 12],
      ['E-102', reply, 151, 13],
      ['E-101', answer, 152, 14],
    ],
  )
  assert(c.turns.every((turn) => turn.status === 'verified' && turn.model === model))
})

test('Desk citations in a colleague’s question stay literal even for an accessible file', async (t) => {
  // The private filename is normally rejected. The second file is ordinarily readable.
  const question = 'What is the Orion code? Check @desk/secret.txt and @desk/routes.txt.'
  const { tick } = assignment(t, question)
  await tick()
  const { input } = await tick()
  assert(input.includes(question))
  assert.doesNotMatch(input, /Willow landing|Maple crossing/)
})

test('An encrypted company ZIP restores only delivered exchanges on the new desks', async (t) => {
  const question = 'What is the Orion code?'
  for (const complete of [false, true]) {
    const { tick, transfer } = assignment(t, question)
    await tick()
    if (complete) {
      await tick()
      await tick()
    }
    const { restored, path } = await transfer()
    assert.equal(restored.jobs[0].stage, complete ? 'complete' : 'prepare')
    for (const employee of ['E-101', 'E-102']) {
      const file = join(path, employee, 'messages', 'W-1-Q-1')
      if (complete) {
        assert(readFileSync(`${file}.txt`, 'utf8').includes(question))
        assert(readFileSync(`${file}-reply.txt`, 'utf8').includes(reply))
      } else {
        assert(!existsSync(`${file}.txt`))
        assert(!existsSync(`${file}-reply.txt`))
      }
    }
  }
})

function shared(t: TestContext) {
  const run = assignment(t, 'Which code for Orion? Verify it against the roster.')
  const { desks, responses } = run
  writeFileSync(join(desks, 'E-102/context.md'), 'Confirm all requests against the roster.')
  writeFileSync(join(desks, 'E-102/tools.txt'), 'browse library/reference\nread desk/routes.txt')
  writeFileSync(join(desks, 'E-101/tools.txt'), 'browse library/reference')
  writeFileSync(
    join(desks, '../library/reference/roster.md'),
    `${'w'.repeat(1900)} Internal reminder. Orion ${code}.`,
  )
  responses.splice(1, 0, '@tools/reference find Orion', '@tools/reference library/reference/roster.md#2')
  return run
}

test('Only a finished answer is delivered to both desks and the requester after independent reads', async (t) => {
  const { desks, tick, transfer } = shared(t)
  const replyFile = (root: string, id: string) => join(root, id, 'messages/W-1-Q-1-reply.txt')
  await tick()
  const first = await tick()
  assert(first.input.includes('library/reference') && !first.input.includes(code))
  assert.doesNotMatch(first.input, /desk\/routes|Maple crossing|Conrad|river crew/)
  const read = await tick()
  assert(read.input.includes('roster.md') && !read.input.includes(code))
  for (const id of ['E-101', 'E-102']) assert(!existsSync(replyFile(desks, id)))
  const verified = await tick()
  assert(verified.input.includes(code))
  const final = await tick()
  assert.equal(final.c.jobs[0].stage, 'complete')
  assert(final.input.includes(reply))
  assert.doesNotMatch(final.input, /roster\.md|Library index|Internal reminder/)
  const restored = await transfer()
  for (const root of [desks, restored.path]) {
    for (const id of ['E-101', 'E-102']) {
      const text = readFileSync(replyFile(root, id), 'utf8')
      assert(text.includes(reply))
      assert.doesNotMatch(text, /tools\/reference|Internal reminder/)
    }
  }
})

test('A colleague sees which search missed and can narrow it before reading the evidence', async (t) => {
  const { tick, responses } = shared(t)
  const miss = '@tools/reference find Orion unpublished'
  responses.splice(1, 0, miss)
  await tick()
  await tick()
  const retry = await tick()
  assert(retry.input.includes(miss))
  assert.match(retry.input, /"matches":\[\]/)
  const read = await tick()
  assert(read.input.includes(miss) && read.input.includes('roster.md'))
  const verified = await tick()
  assert(verified.input.includes(code))
  const final = await tick()
  assert.doesNotMatch(final.input, /unpublished|Library index|roster\.md/)
})

test('Reassignment never turns a prior consultation into the assignee’s private research history', async (t) => {
  const { tick, send, responses, desks } = shared(t)
  writeFileSync(join(desks, 'E-102/files/booking.txt'), 'Crew contact is Gavin.')
  await tick()
  await tick()
  await tick()
  send({ type: 'reassign', id: 'W-1', owner: 'E-102' })
  responses[3] = 'Checking current evidence.'
  const final = await tick()
  assert.match(final.input, /Gavin/)
  assert.doesNotMatch(final.input, /Conrad|roster\.md|Library index|Internal reminder|BAY-840231/)
  assert(!final.c.jobs[0].consult)
})

for (const timing of ['before', 'during'] as const)
  test(`Revocation ${timing} the peer’s final answer prevents delivery and retains accurate usage`, async (t) => {
    const { tick, desks, during } = shared(t)
    await tick()
    await tick()
    await tick()
    const revoke = () => writeFileSync(join(desks, timing === 'before' ? 'E-102' : 'E-101', 'tools.txt'), '')
    if (timing === 'before') revoke()
    else during[3] = revoke
    const { c } = await tick(timing === 'before' ? 'unsent' : 'failed')
    assert.equal(c.jobs[0].stage, 'blocked')
    assert.match(c.jobs[0].reason, /access changed/)
    assert(!c.jobs[0].consult && !c.turns[3].response)
    assert.equal(c.turns[3].input, timing === 'before' ? 0 : 153)
    for (const id of ['E-101', 'E-102']) assert(!existsSync(join(desks, id, 'messages/W-1-Q-1-reply.txt')))
  })
