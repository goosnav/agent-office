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
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert(url.endsWith('/generate'))
    const { system, prompt } = JSON.parse(String(init.body))
    const i = prompts.length
    prompts.push([system, prompt].join('\n'))
    return Response.json({
      done: true,
      response: responses[i],
      prompt_eval_count: 150 + i,
      eval_count: 12 + i,
    })
  })
  async function tick() {
    const before = prompts.length
    await new Scheduler(store).tick()
    store.close()
    store = new Store(root)
    const c = store.get(company)
    assert.equal(prompts.length, before + 1, c.jobs[0].reason)
    assert.equal(c.turns.length, prompts.length, c.jobs[0].reason)
    assert.equal(c.turns[before].status, 'verified', c.jobs[0].reason)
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
  return { desks, tick, responses, transfer }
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
