import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Meeting } from '../src/core/meetingTypes'
import type { Company } from '../src/core/types'
import { canJoinMeeting, meetingDwell, meetingRoom } from '../src/views/meetingTravel'
import { milliseconds, movement, positions, walkingPlan } from '../src/views/spatialMovement'
import { canStand, type Plan, plan } from '../src/views/spatialPlan'

const now = 100_000
function company(p: Plan, id: string, groups: number[]) {
  const employees = p.stations.map((station) => ({ id: station.id, station: station.id, kind: 'ai' }))
  let index = 0
  const meetings = groups.map((count, i) => {
    const people = employees.slice(index, index + count)
    index += count
    return {
      id: `R-${i + 1}`,
      chair: people[0].id,
      guests: people.slice(1).map((e) => e.id),
      created: now,
      updated: now,
      state: 'waiting',
    } as Meeting
  })
  return { id, positions: employees.length, employees, meetings } as Company
}

for (const capacity of [16, 32, 64] as const) {
  test(`${capacity} desks · concurrent meetings use separate rooms, clear paths and reserved chairs`, () => {
    const p = plan(capacity)
    const expanded = walkingPlan(p)
    const c = company(p, `rooms-${capacity}`, [3, 3])
    const copy = structuredClone(c)
    const j = movement(p, c, 0, false, now)
    const rooms = c.meetings?.map((m) => meetingRoom(c, m))
    assert.deepEqual(rooms, ['Conference N', 'Conference S'])
    const groups = j.trips ?? []
    assert.deepEqual(
      groups.map((t) => t.room),
      rooms,
    )
    const arrival = Math.max(...groups.map((t) => t.start + milliseconds(t.duration)))
    for (let t = 0; t < arrival; t += 25) {
      const actors = [...positions(j, t).actors.values()]
      for (const [i, a] of actors.entries()) {
        if (a.walking) assert.ok(canStand(a.short ? p : expanded, a.x, a.z))
        for (const b of actors.slice(0, i)) {
          const minimum = a.seated || b.seated ? 0.7 : 1.05
          assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= minimum, `Overlapping attendees at ${t}`)
        }
      }
    }
    const at = positions(j, arrival + 1)
    assert.equal(at.active, false)
    assert.equal(at.wake, undefined)
    assert.equal(at.actors.size, 6)
    for (const group of groups) {
      const f = p.fixtures.find((f) => f.name === group.room)
      assert.ok(f)
      for (const { id } of group.tracks) {
        const chair = at.actors.get(id)
        assert.ok(chair?.seated)
        assert.ok(Math.abs(chair.x - f.x) < f.w / 2 && Math.abs(chair.z - f.z) < f.d / 2)
        assert.ok(Math.cos(chair.yaw - f.yaw) > 0.99)
      }
    }
    assert.deepEqual(c, copy)
  })

  test(`${capacity} desks · overflow meetings gather in the lobby when both tables are booked`, () => {
    const p = plan(capacity)
    const c = company(p, `overflow-${capacity}`, [3, 3, 3, 3])
    const j = movement(p, c, 0, false, now)
    const rooms = j.trips?.map((t) => t.room)
    assert.deepEqual(rooms, ['Conference N', 'Conference S', 'Lobby', 'Lobby'])
    const at = positions(j, 300_000)
    assert.equal(at.actors.size, 12)
    assert.equal([...at.actors.values()].filter((a) => a.seated).length, 6)
  })

  test(`${capacity} desks · larger meetings include all invitees and exclude other staff`, () => {
    const p = plan(capacity)
    const c = company(p, `large-${capacity}`, [capacity - 1])
    const j = movement(p, c, 0, false, now)
    const trip = j.trips?.[0]
    assert.ok(trip)
    assert.equal(trip.room, 'Lobby')
    const at = positions(j, milliseconds(trip.duration) + 1)
    assert.equal(at.actors.size, capacity - 1)
    assert.equal(at.actors.has(c.employees[capacity - 1].id), false)
    for (const a of at.actors.values()) {
      assert.equal(a.walking, false)
      assert.ok(Math.cos(a.yaw) > 0 && canStand(p, a.x, a.z))
    }
  })
}

test('A short meeting survives view switches, sleeps while seated and returns without runner updates', () => {
  const p = plan(16),
    c = company(p, 'short', [5])
  c.employees[0].avatar = 'user import'
  const m = c.meetings?.[0]
  assert.ok(m)
  const j = movement(p, c, 0, false, now)
  m.state = 'running'
  assert.equal(movement(plan(16), structuredClone(c), 1000, false, now + 1000), j)
  assert.ok(positions(j, 1000).actors.get(m.chair)?.walking)
  m.state = 'complete'
  m.updated = now + 1000
  const after = movement(p, c, 1000, false, now + 1000)
  assert.deepEqual(positions(after, 1000), positions(j, 1000))
  const trip = after.trips?.[0]
  assert.ok(trip)
  const settled = positions(after, trip.leave - 1000)
  assert.equal(settled.actors.size, 5)
  assert.equal(settled.active, false)
  assert.equal(settled.wake, 1000)
  assert.equal(canJoinMeeting(c, m, m.updated + meetingDwell - 1), true)
  assert.equal(canJoinMeeting(c, m, m.updated + meetingDwell), false)
  assert.equal(positions(after, trip.leave + 500).active, true)
  const done = positions(after, trip.leave + milliseconds(trip.duration) + 1)
  assert.equal(done.actors.size, 0)
  assert.equal(done.active, false)
  assert.equal(done.wake, undefined)
})

test('Cancel turns walkers back from their current positions and reduced motion skips walking', () => {
  const p = plan(16),
    c = company(p, 'cancel', [2])
  const m = c.meetings?.[0]
  assert.ok(m)
  const instant = movement(p, { ...c, id: 'still' }, 0, true, now)
  assert.equal(positions(instant, 0).actors.size, 2)
  assert.equal(positions(instant, 0).active, false)
  const j = movement(p, c, 0, false, now)
  const before = positions(j, 1500).actors.get(m.chair)
  assert.ok(before?.walking)
  m.state = 'canceled'
  m.updated = now + 1500
  const after = movement(p, c, 1500, false, now + 1500)
  const next = positions(after, 1500).actors.get(m.chair)
  assert.equal(next?.x, before.x)
  assert.equal(next?.z, before.z)
  assert.equal(positions(after, 3100).actors.size, 0)
})
