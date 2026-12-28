import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatRejection } from '../src/core/adaptivePlan'
import type { Company } from '../src/core/types'
import {
  milliseconds,
  movement,
  movementRevision,
  positions,
  walkingPlan,
} from '../src/views/spatialMovement'
import { canStand, plan, visitFixture } from '../src/views/spatialPlan'
import { recentVisits, visitSection } from '../src/views/workTravel'

const now = 200_000
type Turn = Company['turns'][number]
function office(id: string, size: 16 | 32 | 64 = 16) {
  const p = plan(size)
  const employees = p.stations.slice(0, 4).map((s, i) => ({
    id: `E-${i + 101}`,
    station: s.id,
    kind: 'ai',
    ...(i === 0 ? { avatar: 'imported' } : {}),
  }))
  const c = { id, employees, positions: size, turns: [], meetings: [] } as unknown as Company
  const add = (row: Partial<Turn> = {}) => {
    const t: Turn = {
      status: 'verified',
      employee: 'E-101',
      lease: `turn-${c.turns.length}`,
      started: now - 1000,
      ended: now,
      response: '@tools/reference library/stock.csv',
      observation: 'Quoted source',
      model: 'test',
      work: 'W-1',
      ...row,
    }
    c.turns.push(t)
    return t
  }
  return { c, p, add }
}

for (const size of [16, 32, 64] as const) {
  test(`${size} desks · real library, supply and server visits animate and return without another update`, () => {
    const { c, p, add } = office(`visits-${size}`, size)
    const empty = movementRevision(c)
    movement(p, c, 0, false, now)
    add()
    add({ employee: 'E-102', response: '@tools/plugin list', observation: 'Style guide' })
    add({
      employee: 'E-103',
      response: '@tools/shopify counts',
      observation: 'Shopify · counts · quoted data only\n{}',
    })
    assert.notEqual(movementRevision(c), empty)
    const copy = structuredClone(c)
    const trip = movement(p, c, 10, false, now)
    const groups = trip.trips ?? []
    assert.equal(groups.length, 3)
    const collision = walkingPlan(p)
    for (const [i, group] of groups.entries()) {
      const fixture = p.fixtures.find((f) => f.section === ['library', 'tools', 'connections'][i])
      assert(fixture)
      assert.equal(group.room, fixture.name)
      const id = c.employees[i].id
      assert(positions(trip, group.start + 250).actors.get(id)?.walking)
      const wait = positions(trip, group.leave - 100).actors.get(id)
      assert(wait && !wait.walking && !wait.seated)
      assert.equal(wait.room, fixture.name)
      assert.deepEqual({ x: wait.x, z: wait.z }, visitFixture(fixture, 0.85))
      assert(positions(trip, group.leave + 250).actors.get(id)?.walking)
      for (const a of group.tracks[0].points) assert(canStand(collision, a.x, a.z))
    }
    assert.equal(movement(plan(size), structuredClone(c), 300, false, now + 290), trip)
    const finished = Math.max(...groups.map((t) => t.leave + milliseconds(t.duration)))
    const rest = positions(trip, finished + 10)
    assert(!rest.active && rest.wake === undefined && !rest.actors.size)
    assert.deepEqual(c, copy)
  })
}

test('Only acknowledged service use moves a worker, including across rapid desk updates', () => {
  const { c, p, add } = office('receipts')
  for (const observation of [
    'Unavailable. Check the link.',
    formatRejection,
    'File not saved. Invalid name.',
  ])
    assert.equal(visitSection(c, add({ observation })), undefined)
  for (const status of ['unknown', 'running', 'failed'] as const)
    assert.equal(visitSection(c, add({ status })), undefined)
  for (const response of [
    'I could run @tools/files list.',
    '@tools/plan Next stage',
    '@tools/desk list',
    '@tools/reference desk/file.md',
  ])
    assert.equal(visitSection(c, add({ response })), undefined)
  assert.equal(recentVisits(c, now).length, 0)
  const t = add({ response: '@tools/files list library' })
  const first = movement(p, c, 0, false, now)
  const at = positions(first, 500).actors.get(t.employee)
  assert(at?.walking)
  add({ response: '@tools/files list library', ended: now + 500 })
  const repeated = movement(p, c, 500, false, now + 500)
  assert.equal(repeated.trips?.length, 1)
  assert.deepEqual(positions(repeated, 500).actors.get(t.employee), at)
  add({ response: '@tools/save result.md\nReport', observation: '{"saved":"result.md"}', ended: now + 1000 })
  const supplied = movement(p, c, 1000, false, now + 1000)
  assert.equal(supplied.trips?.length, 2)
  assert.deepEqual(positions(supplied, 1000).actors, positions(first, 1000).actors)
  assert.equal(recentVisits(c, now + 30_000).length, 0)
})

test('Meetings take precedence over errands and pausing or unstaffing never invents a trip', () => {
  const { c, p, add } = office('precedence')
  add()
  c.meetings = [
    {
      id: 'R-1',
      state: 'waiting',
      chair: 'E-101',
      guests: ['E-102'],
      created: now,
      updated: now,
    } as NonNullable<Company['meetings']>[number],
  ]
  const trip = movement(p, c, 0, false, now)
  assert.deepEqual(
    trip.trips?.map((t) => t.room),
    ['Conference N'],
  )
  c.meetings = []
  c.employees[0].paused = true
  for (const extra of [{}, { paused: true }, { reviewOnly: true }]) {
    const test = { ...c, id: JSON.stringify(extra), ...extra }
    assert.equal(movement(p, test, 0, false, now).trips?.length, 0)
  }
  c.employees[0].paused = false
  const still = movement(p, { ...c, id: 'reduced' }, 0, true, now)
  const arrived = positions(still, 0)
  assert.equal(arrived.actors.size, 1)
  assert(!arrived.active && arrived.wake)
  assert(!positions(still, arrived.wake + 1).actors.size)
})

test('A short Library lookup and a tool use received together remain distinct', () => {
  const { c, p, add } = office('two-stops')
  add()
  add({ response: '@tools/help code', observation: 'Code instructions' })
  const trip = movement(p, c, 5, false, now)
  const [library, tools] = trip.trips ?? []
  assert.equal(library.room, 'Library')
  assert.equal(tools.room, 'Supplies')
  assert(tools.start >= library.leave + milliseconds(library.duration))
  const pause = { ...c, paused: true }
  assert.equal(movement(p, pause, 50, false, now + 45).trips?.length, 0)
  assert.equal(movement(p, c, 200, false, now + 195).trips?.length, 0)
})

test('A shared service point never starts a delayed walk with reduced motion', () => {
  const { c, p, add } = office('reduced-visits')
  for (const { id } of c.employees) add({ employee: id })
  const instant = movement(p, c, 0, true, now)
  for (let time = 0; time <= 30_000; time += 500) {
    const frame = positions(instant, time)
    assert(!frame.active && frame.actors.size <= 1)
    for (const person of frame.actors.values()) assert(!person.walking)
  }
})

test('Moving a desk is not interrupted by another employee receiving a report', () => {
  const { c, p, add } = office('relocation')
  movement(p, c, 0, false, now)
  c.employees[1].station = p.stations[8].id
  const walk = movement(p, c, 20, false, now + 20)
  const at = positions(walk, 250).actors.get('E-102')
  assert(at?.walking)
  add({ ended: now + 200 })
  const next = movement(p, c, 200, false, now + 200)
  assert.deepEqual(positions(next, 250).actors.get('E-102'), at)
})

test('A verified private task citation counts only for its recipient', () => {
  const { c, add } = office('citation')
  c.jobs = [{ kind: 'task', id: 'W-1', source: 'F-1' } as Company['jobs'][number]]
  c.files = [{ id: 'F-1', body: 'Review @"library/Spring report.md"' } as Company['files'][number]]
  const report = add({ response: 'Reviewed.', observation: undefined, contextDigest: '1'.repeat(64) })
  assert.equal(visitSection(c, report), 'library')
  assert.equal(visitSection(c, { ...report, replyTo: 'lease' }), undefined)
  assert.equal(visitSection(c, { ...report, contextDigest: undefined }), undefined)
  c.files[0].body = 'Check @guide/brand.md'
  assert.equal(visitSection(c, report), 'tools')
  c.files[0].body = 'Discuss the Library guide.'
  assert.equal(visitSection(c, report), undefined)
})
