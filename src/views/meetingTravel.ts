import { isMeetingOpen } from '../core/meetings'
import type { Meeting } from '../core/meetingTypes'
import type { Company } from '../core/types'
import { canStand, type Fixture, type Plan, type Point } from './spatialPlan'

export const meetingDwell = 20_000
const rooms = ['Conference N', 'Conference W', 'Conference E', 'Conference S']

// Use the room available at booking time. Finishing another meeting must not move a live one.
export function meetingRooms(c: Company) {
  const freeAt = new Map<string, number>()
  const result = new Map<string, string>()
  for (const m of c.meetings ?? []) {
    const room = m.guests.length < 5 && rooms.find((name) => (freeAt.get(name) ?? 0) <= m.created)
    if (room) freeAt.set(room, isMeetingOpen(m) ? Infinity : m.updated + meetingDwell)
    result.set(m.id, room || 'Lobby')
  }
  return result
}

export function meetingRoom(c: Company, m: Meeting) {
  return meetingRooms(c).get(m.id) ?? 'Lobby'
}

export function canJoinMeeting(c: Company, m: Meeting, now = Date.now()) {
  if (c.allHands || c.reviewOnly) return false
  if (isMeetingOpen(m)) return true
  if (m.state !== 'complete' || now - m.updated >= meetingDwell) return false
  const participants = new Set([m.chair, ...m.guests])
  return !c.meetings?.some(
    (next) =>
      next.id !== m.id &&
      next.created >= m.updated &&
      [next.chair, ...next.guests].some((id) => participants.has(id)),
  )
}

// The shipped table has six places. Keep the front centre free for the owner.
// Arrive through the clear side of the table, avoiding the corner planter even in small suites.
export function tablePlaces(p: Plan, f: Fixture, count: number) {
  const dx = Math.sin(f.yaw),
    dz = Math.cos(f.yaw)
  const point = (across: number, along: number): Point => ({
    x: f.x + dz * across + dx * along,
    z: f.z - dx * across + dz * along,
  })
  const corner = point(1.79, -1.415)
  const end = canStand(p, corner.x, corner.z) ? 1.79 : -1.79
  const places = count === 2 ? [-0.71, 0.71] : [0, -0.71, 0.71, -0.71, 0.71]
  return places.slice(0, count).map((across, index) => {
    const back = index < 3
    const approach = [point(0, 1.415)]
    if (back) approach.push(point(end, 1.415), point(end, -1.415))
    approach.push(point(across, back ? -1.415 : 1.415))
    return {
      approach,
      seat: { ...point(across, back ? -0.629 : 0.629), yaw: f.yaw + (back ? 0 : Math.PI) },
    }
  })
}

// Put the first rows in a shallow fan, within the view from the lobby doorway.
// Keep the front-to-back pitch of the large all-hands formation for overflow.
export function hallPlaces(p: Plan, count: number) {
  const goals: Point[] = []
  const row = (x: number, depth: number) => {
    for (const side of [-1, 1]) goals.push({ x: side * x, z: p.inner - depth })
  }
  row(0.59, 0.79)
  row(1.81, 1.91)
  row(3.03, 3.03)
  row(0.59, 3.03)
  row(1.81, 3.03)
  row(1.81, 0.79)
  row(0.59, 1.91)
  row(3.03, 0.79)
  row(3.03, 1.91)
  for (let x = 4.25; x < p.inner - 1; x += 1.22) {
    for (const depth of [0.79, 1.91, 3.03]) row(x, depth)
  }
  return goals.slice(0, count).sort((a, b) => b.z - a.z || Math.abs(a.x) - Math.abs(b.x))
}
