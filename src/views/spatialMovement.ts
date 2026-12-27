import type { Company } from '../core/types'
import { approach, route, type Plan, type Point } from './spatialPlan'

// Movement is a projection of acknowledged changes. The runner never waits for a frame.
export type Participant = { id: string; station: string }
export type Stride = Point & { yaw: number; distance: number }
type Track = { id: string; points: Stride[]; delay: number }
export type Journey = { tracks: Track[]; duration: number; start: number; mode: 'gather' | 'return' | 'move' }
export type Actor = Stride & { walking: boolean }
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

function steps(start: Point, path: Point[]) {
  const points: Stride[] = []
  let prev = start
  let distance = 0
  for (const goal of path) {
    const x = goal.x - prev.x,
      z = goal.z - prev.z
    const length = Math.hypot(x, z)
    const count = Math.ceil(length / step)
    const yaw = Math.atan2(x, z)
    for (let i = 0; i < count; i++) {
      points.push({
        x: prev.x + (x * i) / count,
        z: prev.z + (z * i) / count,
        yaw,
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
function reserve(tracks: Track[], id: string, points: Stride[]) {
  let delay = 0
  for (;;) {
    let conflict = false
    for (const prior of tracks) {
      const n = prior.delay + prior.points.length
      for (let t = Math.max(delay, prior.delay); t < n; t++) {
        const a = points[Math.min(points.length - 1, t - delay)]
        const b = prior.points[t - prior.delay]
        if (Math.abs(a.x - b.x) < separate && Math.abs(a.z - b.z) < separate && dist(a, b) < separate) {
          conflict = true
          break
        }
      }
      if (conflict) break
    }
    if (!conflict) break
    delay += 5
  }
  tracks.push({ id, points, delay })
}

export function gather(p: Plan, people: Participant[]) {
  const tracks: Track[] = []
  const expanded = walkingPlan(p)
  const targets = hall(p, people.length)
  const remaining = people.map((e) => {
    const seat = p.stations.find((s) => s.id === e.station)
    if (!seat) throw Error('Missing employee station.')
    return { id: e.id, from: exitDesk(seat) }
  })
  const audience: Point[] = []
  for (const goal of targets) {
    remaining.sort((a, b) => dist(a.from, goal) - dist(b.from, goal))
    const visitor = remaining.shift()
    if (!visitor) break
    const path = route(expanded, visitor.from, goal, audience)
    if (!path.length) continue
    reserve(tracks, visitor.id, steps(visitor.from, path))
    audience.push(goal)
  }
  return tracks
}

export function positions(journey: Journey, time: number) {
  const tick = Math.max(0, Math.min(journey.duration, (time - journey.start) / 1000 / secondsPerStep))
  const reverse = journey.mode === 'return'
  const actors = new Map<string, Actor>()
  for (const track of journey.tracks) {
    const progress = (reverse ? journey.duration - tick : tick) - track.delay
    if (progress < 0 || (reverse && progress === 0)) continue
    const index = Math.floor(progress)
    const last = track.points.length - 1
    if (index >= last) {
      if (journey.mode !== 'move') actors.set(track.id, { ...track.points[last], walking: false })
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
    })
  }
  return { actors, active: tick < journey.duration }
}

export const milliseconds = (duration: number) => 1000 * duration * secondsPerStep
const history = new Map<string, { seats: Map<string, string>; gathered: boolean; motion: Journey }>()

export function movement(p: Plan, c: Company, time: number, instant = false): Journey {
  const key = `${c.id}/${c.positions}`
  const last = history.get(key)
  const staff = c.employees.filter((e) => !e.archived && !e.avatar && e.kind === 'ai' && !e.paused)
  const seats = new Map(staff.map((e) => [e.id, e.station]))
  if (
    last &&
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
  const duration = Math.max(0, ...tracks.map((t) => t.delay + t.points.length - 1))
  const start = instant
    ? time - milliseconds(duration)
    : mode === 'return' && last
      ? time - Math.max(0, milliseconds(duration) - (time - last.motion.start))
      : time
  const motion = { tracks, mode, duration, start }
  // Only geometry is retained between views. Bound cached routes across company switches.
  if (history.size >= 8 && !history.has(key)) {
    const oldest = history.keys().next().value
    if (oldest !== undefined) history.delete(oldest)
  }
  history.set(key, { seats, gathered: !!c.allHands, motion })
  return motion
}
