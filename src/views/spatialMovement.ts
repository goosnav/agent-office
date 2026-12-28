import { isMeetingOpen } from '../core/meetings'
import type { Company } from '../core/types'
import { canJoinMeeting, hallPlaces, meetingDwell, meetingRooms, tablePlaces } from './meetingTravel'
import { approach, type Plan, type Point, route, visitFixture } from './spatialPlan'

// Movement is a projection of acknowledged changes. The runner never waits for a frame.
export type Participant = { id: string; station: string }
export type Stride = Point & { yaw: number; distance: number; short?: boolean }
type Track = { id: string; points: Stride[]; delay: number; seat?: Point & { yaw: number } }
type Trip = {
  id: string
  room: string
  tracks: Track[]
  start: number
  duration: number
  leave: number
  instant: boolean
}
export type Journey = {
  tracks: Track[]
  duration: number
  start: number
  mode: 'gather' | 'return' | 'move'
  trips?: Trip[]
}
export type Actor = Stride & { walking: boolean; seated?: boolean }
const step = 0.08
const secondsPerStep = 0.05
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const separate = 1.49
// A long stride can place the tip of a shoe 67cm ahead of the worker.
export function walkingPlan(plan: Plan): Plan {
  // Keep the grid origin. Reserve the outer shell too, including the 14 cm wall in the exported kit.
  const obstacles = [...plan.obstacles]
  for (const side of [-1, 1]) {
    obstacles.push({ x: side * plan.half, z: 0, w: 0.28, d: plan.half * 2 })
    obstacles.push({ x: 0, z: side * plan.half, w: plan.half * 2, d: 0.28 })
  }
  return { ...plan, obstacles: obstacles.map((r) => ({ ...r, w: r.w + 0.66, d: r.d + 0.66 })) }
}
export function exitDesk(s: Plan['stations'][number]) {
  const pt = approach(s)
  return { x: pt.x + Math.sin(s.yaw) * 0.12, z: pt.z + Math.cos(s.yaw) * 0.12 }
}

function steps(start: Point, path: Point[], interior: Point[] = []) {
  const points: Stride[] = []
  let prev = start
  let distance = 0
  for (const goal of [...path, ...interior]) {
    const short = interior.includes(goal)
    const x = goal.x - prev.x,
      z = goal.z - prev.z
    const length = Math.hypot(x, z)
    const count = Math.ceil(length / (short ? step * 0.7 : step))
    const yaw = Math.atan2(x, z)
    for (let i = 0; i < count; i++) {
      points.push({
        x: prev.x + (x * i) / count,
        z: prev.z + (z * i) / count,
        yaw,
        short,
        distance: distance + (length * i) / count,
      })
    }
    prev = goal
    distance += length
  }
  points.push({ ...prev, yaw: 0, distance })
  return points
}

export function hall(p: Plan, count: number) {
  if (!count) return []
  const rows = Math.ceil(count / (2 * Math.floor((p.inner - 2) / 1.22)))
  const perSide = Math.ceil(count / Math.max(1, rows * 2))
  return Array.from({ length: count }, (_, i) => ({
    x: (i % 2 ? 1 : -1) * (1.42 + (Math.floor(i / 2) % perSide) * 1.22),
    z: p.inner - 0.8 - Math.floor(i / (perSide * 2)) * 1.12,
  }))
}

// Each visitor avoids prior destinations. Delay a departure until every
// crossing is clear, including earlier walkers passing a later destination.
function crossing(points: Stride[], delay: number, prior: Track) {
  for (let t = Math.max(delay, prior.delay); t < prior.delay + prior.points.length; t++) {
    const a = points[Math.min(points.length - 1, t - delay)]
    const b = prior.points[t - prior.delay]
    if (Math.abs(a.x - b.x) < separate && Math.abs(a.z - b.z) < separate && dist(a, b) < separate) return true
  }
  return false
}

function reserve(tracks: Track[], id: string, points: Stride[], seat?: Track['seat']) {
  let delay = 0
  while (tracks.some((t) => crossing(points, delay, t))) delay += 5
  tracks.push({ id, points, delay, seat })
}

export function gather(p: Plan, people: Participant[], targets = hall(p, people.length)) {
  const tracks: Track[] = []
  const expanded = walkingPlan(p)
  const remaining = people.map((e) => {
    const seat = p.stations.find((s) => s.id === e.station)
    if (!seat) throw Error('Missing employee station.')
    return { id: e.id, from: exitDesk(seat) }
  })
  const audience: Point[] = []
  for (const goal of targets) {
    // Anyone coming from Reception needs the central doorway before the first row fills.
    remaining.sort(
      (a, b) =>
        Number(b.from.z > p.inner) - Number(a.from.z > p.inner) || dist(a.from, goal) - dist(b.from, goal),
    )
    const visitor = remaining.shift()
    if (!visitor) break
    const path = route(expanded, visitor.from, goal, audience)
    if (!path.length) continue
    reserve(tracks, visitor.id, steps(visitor.from, path))
    audience.push(goal)
  }
  return tracks
}

function project(actors: Map<string, Actor>, tracks: Track[], tick: number, reverse: boolean, stay: boolean) {
  for (const track of tracks) {
    const progress = tick - track.delay
    if (progress < 0 || (reverse && progress === 0)) continue
    const index = Math.floor(progress)
    const last = track.points.length - 1
    if (index >= last) {
      if (stay)
        actors.set(track.id, { ...track.points[last], ...track.seat, seated: !!track.seat, walking: false })
      continue
    }
    const a = track.points[index],
      b = track.points[index + 1]
    const f = progress - index
    actors.set(track.id, {
      x: a.x + (b.x - a.x) * f,
      z: a.z + (b.z - a.z) * f,
      yaw: a.yaw + (reverse ? Math.PI : 0),
      distance: (reverse ? -1 : 1) * (a.distance + (b.distance - a.distance) * f),
      walking: true,
      short: a.short,
    })
  }
}

export const milliseconds = (duration: number) => 1000 * duration * secondsPerStep
const ticks = (ms: number) => ms / milliseconds(1)
const durationOf = (tracks: Track[]) => Math.max(0, ...tracks.map((t) => t.delay + t.points.length - 1))

export function positions(journey: Journey, time: number) {
  const tick = Math.max(0, Math.min(journey.duration, ticks(time - journey.start)))
  const reverse = journey.mode === 'return'
  const actors = new Map<string, Actor>()
  project(actors, journey.tracks, reverse ? journey.duration - tick : tick, reverse, journey.mode !== 'move')
  let active = tick < journey.duration
  let wake = Infinity
  for (const trip of journey.trips ?? []) {
    const leaving = time >= trip.leave
    const last = Math.min(trip.duration, ticks(Math.min(time, trip.leave) - trip.start))
    const progress = leaving ? last - ticks(time - trip.leave) : last
    if (leaving && (trip.instant || progress <= 0)) continue
    if (progress < 0) {
      wake = Math.min(wake, trip.start - time)
      continue
    }
    project(actors, trip.tracks, Math.max(0, progress), leaving, true)
    if (leaving || progress < trip.duration) active = true
    else wake = Math.min(wake, trip.leave - time)
  }
  return { actors, active, wake: Number.isFinite(wake) ? wake : undefined }
}

export function meetingRevision(c: Company) {
  // Worker turns alternate between running and waiting without changing their routes.
  return [c.meetings?.length, ...(c.meetings ?? []).filter(isMeetingOpen).map((m) => m.id)].join('/')
}

// Align simultaneous groups to the same clock. Preserve the relative spacing
// inside each group, both inbound and when retracing its route home.
function book(busy: Track[], tracks: Track[], at: number, fixed: boolean, reverse?: number) {
  const paths = tracks.map((t) => ({
    ...t,
    delay:
      Math.round(ticks(at)) + (reverse === undefined ? t.delay : reverse - t.delay - t.points.length + 1),
    points: reverse === undefined ? t.points : t.points.toReversed(),
  }))
  let delay = 0
  if (!fixed) while (paths.some((p) => busy.some((b) => crossing(p.points, p.delay + delay, b)))) delay += 5
  for (const path of paths) busy.push({ ...path, delay: path.delay + delay })
  return at + milliseconds(delay)
}

function trips(p: Plan, c: Company, time: number, now: number, instant: boolean, last?: Journey) {
  if (!c.meetings?.length || c.reviewOnly || c.allHands) return []
  const result: Trip[] = []
  const rooms = meetingRooms(c)
  const employees = new Map(
    c.employees.filter((e) => e.kind === 'ai' && !e.paused && !e.archived).map((e) => [e.id, e]),
  )
  const captures = c.meetings.flatMap((m) => {
    const prior = last?.trips?.find((t) => t.id === m.id)
    const room = rooms.get(m.id)
    if (!room || (!prior && !canJoinMeeting(c, m, now))) return []
    if (prior && time >= prior.leave + milliseconds(prior.duration)) return []
    const people = [m.chair, ...m.guests].flatMap((id) => employees.get(id) ?? [])
    return [{ m, prior, room, people }]
  })
  const assigned = new Set<string>()
  for (const capture of [...captures].reverse()) {
    capture.people = capture.people.filter((e) => !assigned.has(e.id))
    for (const e of capture.people) assigned.add(e.id)
  }
  const hallPeople = captures.flatMap((v) => (v.room === 'Lobby' ? v.people : []))
  const hallTracks = captures.some((v) => v.room === 'Lobby' && !v.prior)
    ? gather(p, hallPeople, hallPlaces(p, hallPeople.length))
    : undefined
  const expanded = walkingPlan(p)
  const busy: Track[] = []
  for (const { m, room, prior, people } of captures) {
    if (!people.length) continue
    let tracks = prior?.tracks.filter((track) => people.some((e) => e.id === track.id)) ?? []
    if (room === 'Lobby' && hallTracks) {
      tracks = hallTracks.filter((track) => people.some((e) => e.id === track.id))
      for (const track of tracks) {
        const last = track.points.at(-1)
        if (last) last.yaw = Math.atan2(-last.x, p.inner + 1.02 - last.z)
      }
    } else if (!prior) {
      const table = p.fixtures.find((f) => f.name === room)
      if (!table) continue
      const places = tablePlaces(p, table, people.length)
      for (const [i, employee] of people.entries()) {
        const desk = p.stations.find((s) => s.id === employee.station)
        if (!desk) continue
        const start = exitDesk(desk)
        const path = route(expanded, start, visitFixture(table, 0.74))
        if (path.length) reserve(tracks, employee.id, steps(start, path, places[i].approach), places[i].seat)
      }
    }
    if (!tracks.length) continue
    const duration = durationOf(tracks)
    const origin = prior?.start ?? time - (instant ? milliseconds(duration) : Math.max(0, now - m.created))
    const start = book(busy, tracks, origin, instant || !!prior)
    const ended = time - Math.max(0, now - m.updated)
    let leave = isMeetingOpen(m)
      ? Infinity
      : prior && Number.isFinite(prior.leave)
        ? prior.leave
        : m.state === 'complete'
          ? Math.max(ended + meetingDwell, start + milliseconds(duration) + 15_000)
          : ended
    if (m.state === 'complete' && !instant && captures.length > 1)
      leave = book(busy, tracks, leave, !!prior && Number.isFinite(prior.leave), duration)
    result.push({ id: m.id, room, tracks, start, duration, leave, instant })
  }
  return result
}

const history = new Map<
  string,
  {
    plants: Plan['decor']['plants']
    seats: Map<string, string>
    gathered: boolean
    motion: Journey
    meetings: string
  }
>()

export function movement(p: Plan, c: Company, time: number, instant = false, now = Date.now()): Journey {
  const key = `${c.id}/${c.positions}`
  const previous = history.get(key)
  const last = previous?.plants === p.decor.plants ? previous : undefined
  const meetings = meetingRevision(c)
  const staff = c.employees.filter((e) => !e.archived && !e.avatar && e.kind === 'ai' && !e.paused)
  const seats = new Map(staff.map((e) => [e.id, e.station]))
  if (
    last &&
    last.meetings === meetings &&
    last.gathered === !!c.allHands &&
    last.seats.size === seats.size &&
    staff.every((e) => last.seats.get(e.id) === e.station)
  )
    return last.motion
  let tracks: Track[] = []
  let mode: Journey['mode'] = 'move'
  if (c.allHands) {
    mode = 'gather'
    tracks = gather(p, staff)
  } else if (last?.gathered) {
    mode = 'return'
    tracks = last.motion.tracks.filter((t) => seats.has(t.id))
  } else if (last) {
    for (const e of staff) {
      const old = last.seats.get(e.id)
      if (!old || old === e.station) continue
      const start = p.stations.find((s) => s.id === old),
        dest = p.stations.find((s) => s.id === e.station)
      if (start && dest) {
        const from = exitDesk(start),
          path = route(walkingPlan(p), from, exitDesk(dest))
        if (path.length) reserve(tracks, e.id, steps(from, path))
      }
    }
  }
  const duration = durationOf(tracks)
  const start = instant
    ? time - milliseconds(duration)
    : mode === 'return' && last
      ? time - Math.max(0, milliseconds(duration) - (time - last.motion.start))
      : time
  const motion = { tracks, mode, duration, start, trips: trips(p, c, time, now, instant, last?.motion) }
  // Only geometry is retained between views. Bound cached routes across company switches.
  if (history.size >= 8 && !history.has(key)) {
    const oldest = history.keys().next().value
    if (oldest !== undefined) history.delete(oldest)
  }
  history.set(key, { plants: p.decor.plants, seats, gathered: !!c.allHands, motion, meetings })
  return motion
}
