// Two real local generations, or three for the handback case. No CLI login,
// API key, model install or external service.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { file } from '../src/core/records'
import { latestTaskFiles } from '../src/core/taskFiles'
import { validateSnapshot } from '../src/core/restore'
import type { Command } from '../src/core/types'
import { workRead } from '../src/core/workReader'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const installed = await models()
function select(name: string) {
  const m = installed.find(({ model }) => model.split('@')[0] === name)
  assert(m, `Missing local model ${name}`)
  return m.model
}
const handback = process.argv[2] === '--handback'
const first = select(process.argv[handback ? 3 : 2] ?? 'llama3.2:1b')
const second = handback ? first : select(process.argv[3] ?? 'qwen2.5:0.5b')
if (!handback) assert.notEqual(first, second)
const home = mkdtempSync(join(tmpdir(), 'office-two-models-'))
const company = randomUUID(),
  session = randomUUID()
const employee = 'E-101'
const code = `BAY-${randomInt(10000, 100000)}`
const notes = join(home, 'company-001', 'desks', employee, 'context.md')
let store = new Store(home)
async function send(command: Command) {
  const input = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, input)
  store.apply(input)
  grant?.()
}
function reopen() {
  store.close()
  store = new Store(home)
  return validateSnapshot(store.get(company))
}
async function run(model: string) {
  const scheduler = new Scheduler(store)
  const before = store.get(company).turns.length
  try {
    await scheduler.tick()
  } finally {
    scheduler.shutdown()
  }
  const c = reopen()
  assert.equal(c.turns.length, before + 1)
  const t = c.turns.at(-1)
  assert(t?.employee === employee && t.model === model)
  console.log(
    model.split('@')[0],
    t.input,
    'in',
    t.output,
    'out',
    c.jobs[0].reason,
    t.response?.slice(0, 200),
  )
  assert(t.input && t.output && t.status === 'verified')
  return c
}
try {
  await send({
    type: 'create',
    name: 'River Archive',
    positions: 16,
    owner: 'John',
    zone: 'UTC',
    model: first,
    people: [
      {
        name: 'Louis',
        roles: ['Archivist'],
        charter: 'Keep accurate dispatch records.',
        personality: 'Brief and precise.',
        color: '#815985',
        model: first,
      },
    ],
  })
  if (handback) await send({ type: 'transfer', id: employee, swap: false })
  else await send({ type: 'bind', model: second, enabled: true })
  writeFileSync(notes, `Dispatch code: ${code}`)
  await send({
    type: 'task',
    owner: employee,
    brief:
      'Save the dispatch code from your notes in dispatch.txt. After the file has been saved, reply with just the dispatch code.',
  })
  await send({ type: 'play' })
  const started = await run(first)
  const saved = started.files.find((f) => f.taskFile === 'dispatch.txt')
  assert(saved, 'The first model did not create dispatch.txt')
  assert(saved.body.includes(code) && started.jobs[0].stage === 'prepare')
  if (handback) {
    await send({ type: 'transfer', id: 'E-01', swap: false })
    assert.equal(reopen().jobs[0].stage, 'blocked')
    const scheduler = new Scheduler(store)
    try {
      await scheduler.tick()
      assert.equal(store.get(company).turns.length, 1)
    } finally {
      scheduler.shutdown()
    }
    const replacement = `BAY-${randomInt(100000, 999999)}`
    writeFileSync(notes, `Dispatch code: ${replacement}`)
    await send({ type: 'retryTask', id: 'W-1' })
    const updated = reopen()
    const { input } = taskContext(store, updated, updated.jobs[0], 5952)
    assert(input.includes(replacement) && !input.includes(code))
    const current = await run(first)
    const files = latestTaskFiles(current, current.jobs[0])
    assert.equal(files.length, 1)
    assert(files[0].body.includes(replacement) && !files[0].body.includes(code))
    const done = await run(first)
    assert.equal(done.jobs[0].stage, 'complete')
    const answer = file(done, done.jobs[0].report).body
    assert(answer.includes(replacement) && !answer.includes(code))
    assert.equal(file(done, saved.id).body, saved.body)
    assert.match(workRead(done, employee, `@tools/work W-1 ${saved.id}`), /^Unavailable/)
    console.log('PASS · CEO handback, pause for review, new draft, prior draft retained in owner history.')
  } else {
    // Neither the desk notes nor a writable copy can supply the answer.
    writeFileSync(notes, 'The intake log is closed.')
    writeFileSync(
      join(home, 'company-001', 'desks', employee, 'files', `${saved.id}-${saved.name}`),
      'Working copy changed.',
    )
    await send({ type: 'supervision', id: employee, manager: 'E-01', staffing: false, model: second })
    const resumed = reopen()
    assert.deepEqual(resumed.jobs[0].localResume?.leases, [started.turns[0].lease])
    const done = await run(second)
    assert.equal(done.jobs.length, 1)
    const job = done.jobs[0]
    assert.equal(job.stage, 'complete')
    assert(file(done, job.report).body.includes(code))
    assert.equal(done.files.filter((f) => f.taskFile).length, 1)
    assert(workRead(done, employee, `@tools/work ${job.id} ${saved.id}`).includes(code))
    console.log(
      'PASS · One employee, two installed models, cold restart, exact dispatch code, one saved file.',
    )
  }
} finally {
  store.close()
  rmSync(home, { recursive: true, force: true })
}
