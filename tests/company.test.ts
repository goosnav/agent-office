import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/runner/store'
import { commit } from '../src/core/company'
import { inventory, file, sample } from '../src/core/inventory'
import { available, seats } from '../src/core/seats'
import { analysts, ceo, directory, refreshExampleNames } from '../src/core/team'
import { dueDate, ready } from '../src/core/work'
import { CommandSchema, type Company, type Command, type WorkerCommand } from '../src/core/types'

const create = {
  type: 'create',
  name: 'North',
  positions: 16,
  owner: 'Lee',
  zone: 'America/Los_Angeles',
} as const
const hire = { type: 'hire', people: analysts } as const
const duty = { owner: 'E-101', reviewer: 'E-102', title: 'Tape', csv: sample }
const at = Date.parse('2026-12-28T17:00:00Z')
function run(c: Company | undefined, command: Command | WorkerCommand) {
  return commit(c, 'c', command, at, randomUUID())
}
const team = () => run(run(undefined, create), hire)
test('only untouched Northstar profiles pick up the current example names', () => {
  const c = run(undefined, { type: 'example' })
  const names = (co: Company) => co.employees.map((e) => e.name)
  const cast = ['Adam', 'Miles', 'Julian']
  const original = ['Alex', 'Mina', 'Jules']
  assert.deepEqual(names(c), cast)
  c.employees.forEach((e, i) => {
    e.name = original[i]
  })
  for (const protectedCopy of [
    { ...c, reviewOnly: true },
    { ...c, example: false },
  ]) {
    refreshExampleNames(protectedCopy)
    assert.deepEqual(names(protectedCopy), original)
  }
  const edited = structuredClone(c)
  edited.employees[1].revision++
  edited.employees[2].name = 'David'
  refreshExampleNames(edited)
  assert.deepEqual(names(edited), ['Adam', 'Mina', 'David'])
  refreshExampleNames(c)
  assert.deepEqual(names(c), cast)
  assert.equal(c.jobs[0].owner, 'E-17')
  assert.equal(c.revision, 1)
})
test('capacity, reservation and one human across all plans', () => {
  for (const positions of [16, 32, 64] as const) {
    const c = run(undefined, { ...create, positions })
    assert.equal(c.employees.length, 1)
    assert.equal(available(c, ['Analyst']).length, (positions * 3) / 4)
    assert.equal(seats(positions).length, positions)
    assert.equal(c.employees[0].station, 'visitor')
  }
  assert(!CommandSchema.safeParse({ ...create, positions: 24 }).success)
  const c = team()
  assert.throws(() => run(c, { type: 'hire', people: Array(11).fill(analysts[0]) }), /Needs space/)
  assert.equal(c.employees.length, 3)
  assert.equal(directory(c, 'analyst')[0].id, 'E-101')
  assert.equal(directory(c, 'A2')[0].name, 'Julian')
  assert.throws(() => run(c, { type: 'move', id: 'E-102', station: 'R01' }))
  const moved = run(run(c, { type: 'release', station: 'R01' }), {
    type: 'move',
    id: 'E-102',
    station: 'R01',
  })
  const transfer = run(moved, { type: 'transfer', id: 'E-102', swap: true })
  assert.equal(ceo(transfer).id, 'E-102')
  assert.equal(transfer.employees[0].station, 'visitor')
  assert.equal(transfer.employees[2].station, 'R01')
  assert.equal(transfer.employees[2].personality, analysts[1].personality)
})
test('incoming orders deduplicated, no guesses on missing or conflicting values', () => {
  assert.equal(inventory(sample, 12).shortage, 4)
  const input = `${sample.replace(',,0', ',PO-3,4')}CARTON-1,West,8,PO-3,4\n`
  assert.equal(inventory(input, 12).shortage, 0)
  for (const bad of [
    sample.replace(',8,', ',,'),
    sample.replace(',,0', ',,2'),
    `${input}CARTON-1,West,8,PO-3,1`,
    sample.split('\n')[0],
  ])
    assert.throws(() => inventory(bad, 12))
})
test('offline example cannot connect, one simulated decision, receipt is not delivery', () => {
  let c = run(undefined, { type: 'example' })
  assert.equal(c.spent, 0)
  assert.throws(() => run(c, { type: 'bind', model: 'fake', enabled: true }))
  assert.equal(file(c, c.jobs[0].report).body.split('\n')[1], 'CARTON-1,West,8,0,12,4')
  const cmd = { type: 'decide', id: 'W-42', decision: 'approve' } as const
  c = run(c, cmd)
  assert.throws(() => run(c, cmd))
  c = run(c, { type: 'run', revision: 5 })
  c = run(c, { type: 'claim', id: 'W-2', lease: 'b' })
  c = run(c, { type: 'finish', lease: 'b' })
  assert.match(file(c, c.jobs[1].report).body, /West,8,4,12,0/)
})
test('admission, independent reads, stale results and one weekday occurrence', () => {
  let c = run(team(), { type: 'publish', ...duty, target: 12, weekdays: true, time: '09:00' })
  assert.equal(dueDate(c, at), '2026-12-28')
  c = run(c, { type: 'due', date: '2026-12-28' })
  assert.equal(dueDate(c, at), undefined)
  c = run(c, { type: 'claim', id: 'W-1', lease: 'a' })
  c = run(c, { type: 'pause', value: true })
  assert.throws(() => run(c, { type: 'finish', lease: 'a' }))
  assert.equal(ready(c), undefined)
  c = run(c, { type: 'pause', value: false })
  c = run(c, { type: 'claim', id: 'W-1', lease: 'b' })
  c = run(c, { type: 'finish', lease: 'b' })
  c.files[1].body = 'done'
  c = run(c, { type: 'claim', id: 'W-1', lease: 'c' })
  assert.equal(c.jobs[0].stage, 'blocked')
  assert.equal(c.jobs[0].result, undefined)
})
test('SQLite replay, conflicts, checkpoints and tenant isolation survive restart', () => {
  const root = mkdtempSync(join(tmpdir(), 'office-'))
  let s = new Store(root)
  const company = randomUUID(),
    other = randomUUID()
  function cmd(command: Command, expected: number, id = company) {
    return { command, company: id, expected, request: randomUUID() }
  }
  try {
    s.apply(cmd(create, 0))
    s.apply(cmd(create, 0, other))
    s.apply(cmd(hire, 1))
    s.apply(cmd({ type: 'assign', ...duty }, 2))
    assert.equal(ready(s.get(company)), undefined)
    const reply = cmd({ type: 'reply', id: 'W-1', target: 12 }, 3)
    s.apply(reply)
    s.step(company, { type: 'claim', id: 'W-1', lease: 'a' })
    s.step(company, { type: 'finish', lease: 'a' })
    s.close()
    s = new Store(root)
    assert(s.apply(reply).replay)
    assert.throws(() => s.apply({ ...reply, command: { ...reply.command, type: 'rename', name: 'Fake' } }))
    assert.throws(() => s.apply(cmd({ type: 'rename', name: 'Lost' }, 2)))
    assert.equal(s.get(other).files.length, 0)
    assert.equal(s.get(company).jobs[0].stage, 'review')
    s.step(company, { type: 'claim', id: 'W-1', lease: 'b' })
    s.step(company, { type: 'finish', lease: 'b' })
    const c = s.get(company)
    assert.equal(c.jobs[0].stage, 'complete')
    assert.deepEqual(
      c.turns.map((t) => t.employee),
      ['E-101', 'E-102'],
    )
    assert.match(file(c, c.jobs[0].result).body, /4 units short/)
  } finally {
    s.close()
    rmSync(root, { recursive: true })
  }
})
