// Opt-in local integration. Only the calendar and the incoming CSV exports are
// controlled. Inference, persisted receipts, scheduler and file reads are real.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { file } from '../src/core/inventory'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const model = (await models()).find((m) => m.model.startsWith('llama3.2:1b@'))?.model
assert(model, 'Install llama3.2:1b in Ollama.')
const root = mkdtempSync(join(tmpdir(), 'office-export-'))
const id = randomUUID()
const folder = join(root, 'company-001')
const csv = join(folder, 'library', 'reference', 'counts.csv')
const clock = Date.now
let offset = Date.parse('2026-12-28T09:05:00Z') - clock()
Date.now = () => clock() + offset
let store = new Store(root)
let loop = new Scheduler(store)
const state = () => store.get(id)
function send(command: Command) {
  store.apply({
    company: id,
    request: randomUUID(),
    expected: command.type === 'create' ? 0 : state().revision,
    command,
  })
}
function exportCount(onHand: string, incoming: number) {
  const row = `FILTER-87,East,${onHand},PO22,${incoming}\n`
  const body = 'sku,location,available,order_id,incoming\n' + row + row
  writeFileSync(csv, body)
  const t = new Date(Date.now() - 1000)
  utimesSync(csv, t, t)
  return body
}
function restart() {
  store.close()
  store = new Store(root)
  loop = new Scheduler(store)
  validateSnapshot(state())
}
async function finish(shortage: number, reopen = false) {
  const j = state().jobs.at(-1)!
  if (j.stage === 'prepare') await loop.tick()
  const started = state().jobs.at(-1)!
  assert.equal(started.stage, 'review', started.reason)
  if (reopen) restart()
  await loop.tick()
  const done = state().jobs.at(-1)!
  assert.equal(done.stage, 'complete', done.reason)
  assert.equal(done.id, j.id)
  const result = file(state(), done.result)
  const report = readFileSync(join(folder, 'desks', done.owner, 'files', done.report + '-stock.csv'), 'utf8')
  assert.equal(report, file(state(), done.report).body)
  assert.equal(Number(report.trim().split(',').at(-1)), shortage)
  assert(result.body.includes(file(state(), done.source).digest))
  console.log(
    done.id,
    report.split('\n')[1],
    state()
      .turns.slice(-2)
      .map((t) => [t.employee, t.input, t.output]),
  )
}
try {
  console.log(id, model)
  send({
    type: 'create',
    positions: 16,
    zone: 'UTC',
    owner: 'Adam',
    name: 'Filter depot',
    model,
    people: analysts.map((e) => ({ ...e, model })),
  })
  send({ type: 'background', value: true })
  send({
    type: 'publish',
    title: 'Filter count',
    owner: 'E-101',
    reviewer: 'E-102',
    csv: exportCount('8', 0),
    library: 'reference/counts.csv',
    weekdays: true,
    time: '09:00',
  })
  await loop.tick()
  assert.equal(state().jobs[0].stage, 'target')
  send({ type: 'reply', id: state().jobs[0].id, target: 12, remember: true })
  await finish(4)
  offset += 86400000
  exportCount('8', 0)
  await loop.tick()
  assert.equal(state().turns.length, 2)
  assert.equal(state().events.at(-1)?.unchanged?.work, 'W-1')
  console.log('Fresh unchanged export', state().events.at(-1)?.description)
  restart()
  await loop.tick()
  assert.equal(state().jobs.length, 1)
  offset += 86400000
  exportCount('8', 4)
  await loop.tick()
  await finish(0)
  offset += 86400000
  exportCount('', 4)
  await loop.tick()
  assert(state().jobs.at(-1)?.awaitingSource)
  console.log('Single blocker', state().jobs.at(-1)?.reason)
  restart()
  const before = state().revision
  await loop.tick()
  assert.equal(state().revision, before)
  offset += 60000
  exportCount('6', 4)
  await loop.tick()
  await finish(2)
  offset += 86400000
  exportCount('10', 0)
  await loop.tick()
  await finish(2, true)
  restart()
  const c = state()
  assert.equal(c.spent, 0)
  assert.equal(c.jobs.length, 4)
  assert.equal(c.turns.length, 8)
  assert(c.turns.every((t) => t.status === 'verified' && t.model === model && t.input && t.output))
  assert.equal(c.targets?.length, 1)
  console.log(
    'PASS 5 weekday checks, 1 saved target, 1 unchanged read, 1 automatic repair, 8 live turns, 0 purchases',
  )
} finally {
  store.close()
  Date.now = clock
  rmSync(root, { recursive: true, force: true })
}
