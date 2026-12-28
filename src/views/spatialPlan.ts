import { type Decor, defaultDecor } from '../core/decor.ts'
import type { Company, Employee } from '../core/types'

export interface ViewProps {
  company: Company
  meetingVisit?: { room: string; key: number }
  selected: string
  select: (id: string) => void
  open: (section: string) => void
  onError: (message: string) => void
  move?: (employee: string, station: string) => void
  assign?: (ids: string[], copies: boolean) => void
  task?: (employee: string) => { title: string; status: string; blocked: boolean; report?: string }
  reassign?: (from: string, to: string) => void
}

// The owner walks the building in first person, even in older snapshots
// that still give them a desk. An AI promoted to CEO keeps its own desk.
export function occupiesDesk(employee: Employee) {
  return employee.kind === 'ai' && !employee.archived
}

export type Point = { x: number; z: number }
export type Rect = Point & { w: number; d: number }
// Which end of the long axis meets an opening. The plan keeps the full
// wall footprint, including the wood that finishes this end in 3D.
export type Wall = Rect & { doorEnd?: 'min' | 'max' }
export type Station = Point & { id: string; yaw: number; island?: string; partition?: 'open' | 'walled' }
type Kit = 'rack' | 'table' | 'board' | 'shelf' | 'plant' | 'planter'
export type Fixture = Rect & { kit: Kit; yaw: number; name: string; section: string }
export type Room = Rect & { name: string; section: string; yaw: number; doorway: number }

const turn = Math.PI / 2
export const conferenceRooms = ['Conference N', 'Conference S'] as const
const rect = (x: number, z: number, w: number, d: number) => ({ x, z, w, d })

/** One metre grid. +Z points south. Yaw zero faces south, positive turns east. */
export function plan(capacity: 16 | 32 | 64, decor: Decor = defaultDecor) {
  const half = capacity === 16 ? 14 : capacity === 32 ? 16 : 20
  const inner = half - 4
  const walls: Wall[] = []
  const fixtures: Fixture[] = []
  const stations: Station[] = []
  const rooms: Room[] = []
  const islands: (Rect & { name: string })[] = []
  function fixture(kit: Kit, name: string, section: string, x: number, z: number, yaw = 0) {
    if (kit === 'plant' && decor.plants === 'off') return
    const [w, d] = {
      rack: [1, 0.6],
      table: [2.6, 1.8],
      shelf: [1.5, 0.45],
      board: [1.5, 0.3],
      plant: [0.6, 0.6],
      planter: [0.7, 0.7],
    }[kit]
    fixtures.push({
      ...(Math.abs(yaw) === turn ? rect(x, z, d, w) : rect(x, z, w, d)),
      kit,
      name,
      section,
      yaw,
    })
  }
  const offices = capacity === 16 ? [1, 1, 1] : capacity === 32 ? [3, 2, 2] : [5, 5, 5]
  // Keep every office at its original coordinates. The two side suites
  // open directly onto the outer aisles, facing the desks they serve.
  const services = [
    [conferenceRooms[0], 'meetings', 'table'],
    ['Server Rack', 'connections', 'rack'],
    ['Supplies', 'tools', 'shelf'],
  ] as const
  const southPassage = 2.2
  let n = 0
  for (const [side, count] of offices.entries()) {
    const north = side === 0
    const extent = north ? half : inner
    let edge = -extent
    const sign = side === 2 ? 1 : -1
    const yaw = north ? 0 : -sign * turn
    const span = (u: number, v: number, width: number, depth: number) =>
      north ? rect(u, -v, width, depth) : rect(v * sign, u, depth, width)
    for (let i = 0; i <= count; i++) {
      // Corner suites span past the side wings, keeping doors clear of the return walls.
      const length =
        north && count > 1
          ? i === 0 || i === count
            ? 10
            : (extent * 2 - 20) / (count - 1)
          : (extent * 2 - (north ? 0 : southPassage)) / (count + 1)
      const u = edge + length / 2
      edge += length
      // Clear door centred on every suite. Both views and collision use these same spans.
      for (const end of [-1, 1]) {
        walls.push({
          ...span(u + end * (length / 4 + 0.4), inner, length / 2 - 0.8, 0.14),
          doorEnd: end < 0 ? 'max' : 'min',
        })
      }
      if (i) walls.push(span(u - length / 2, half - 2, 0.14, 4))
      const room = span(u, half - 2, length, 4)
      if (i === Math.ceil(count / 2)) {
        const [name, section, kit] = services[side]
        rooms.push({ ...room, name, section, yaw, doorway: 1.6 })
        const item = north ? room : span(u, half - 0.85, 0, 0)
        fixture(kit, name, section, item.x, item.z, yaw)
      } else {
        const id = `O${String(++n).padStart(2, '0')}`
        const { x, z } = span(u, half - 1.45, 0, 0)
        stations.push({ id, x, z, yaw })
        rooms.push({ ...room, name: id, section: '', yaw, doorway: 1.6 })
      }
      const plant = span(u - length / 2 + 0.65, half - 0.65, 0, 0)
      fixture('plant', '', '', plant.x, plant.z)
    }
    // End each side wing with its own wall. Leave a clear cross passage to the south doors.
    if (!north) walls.push(span(edge, half - 2, 0.14, 4))
  }

  // Southern service wing. The centre passage is clear between Reception and dispatch.
  const lobby = 3.8
  const wing = half - lobby
  const breakWidth = wing * 0.46
  const libraryWidth = wing * 0.54
  for (const [left, width, name, section] of [
    [-half, breakWidth, 'Break room', 'board'],
    [-half + breakWidth, wing - breakWidth, 'File Room', 'files'],
    [-lobby, lobby * 2, 'Lobby', 'cases'],
    [lobby, libraryWidth, 'Library', 'library'],
    [lobby + libraryWidth, wing - libraryWidth, conferenceRooms[1], 'meetings'],
  ] as const) {
    const x = left + width / 2
    const doorway = name === 'Lobby' ? 3.2 : 2.2
    rooms.push({ ...rect(x, half - 2, width, 4), name, section, yaw: Math.PI, doorway })
    if (left > -half) walls.push(rect(left, half - 2, 0.14, 4))
    for (const sign of [-1, 1])
      walls.push({
        ...rect(x + (sign * (width + doorway)) / 4, inner, (width - doorway) / 2, 0.14),
        doorEnd: sign < 0 ? 'max' : 'min',
      })
    if (name === 'Break room') fixture('board', name, section, x, half - 0.85, Math.PI)
    if (name === 'File Room') {
      fixture('shelf', name, section, x, half - 0.85, Math.PI)
      fixture('plant', '', '', left + 0.65, half - 0.65)
    }
    if (name === 'Lobby') {
      stations.push({ id: 'R01', x: -2.38, z: half - 2.5, yaw: 0 })
      fixture('shelf', 'Outbox', 'outbox', 3.14, half - 2, -turn)
    }
    if (name === 'Library') {
      fixture('shelf', name, section, x - width / 4, half - 0.85, Math.PI)
      fixture('board', 'Principles', 'principles', x + width / 4, half - 0.85, Math.PI)
    }
    if (name === conferenceRooms[1]) {
      fixture('table', name, section, x, half - 2, Math.PI)
      fixture('plant', '', '', half - 0.65, half - 0.65)
    }
  }

  const rows = capacity / 16
  const pitch = capacity === 16 ? 2.5 : capacity === 32 ? 2.75 : 2.8
  const offset = capacity === 16 ? 2.4 : capacity === 32 ? 2.8 : 3.0
  // Pots sit beside desks, outside the cross aisles and the meeting approaches.
  if (decor.plants === 'lush') {
    fixture('planter', '', '', -1.21, half - 2.3)
    for (const side of [-1, 1])
      for (const end of [-1, 1])
        for (const depth of new Set([2.5, 2.5 + 3 * (rows - 1)]))
          fixture('planter', '', '', side * (offset - 1.17), end * depth + 0.2, side * turn)
  }
  for (const [index, name] of [...'ABCD'].entries()) {
    const eastward = index % 2 ? 1 : -1
    const center = eastward * (offset + pitch)
    const z = (index < 2 ? -1 : 1) * (2.5 + 1.5 * (rows - 1))
    islands.push({ ...rect(center, z, 3 * pitch, rows * 3), name })
    for (let i = 0; i < rows * 3; i++) {
      stations.push({
        x: center + ((i % 3) - 1) * pitch,
        z: z + (Math.floor(i / 3) - (rows - 1) / 2) * 3,
        yaw: 0,
        island: name,
        partition:
          decor.cubicles === 'mixed' ? (name === 'A' || name === 'D' ? 'walled' : 'open') : decor.cubicles,
        id: `C${String(1 + index * rows * 3 + i).padStart(2, '0')}`,
      })
    }
  }
  const obstacles: Rect[] = [...walls, ...fixtures, ...stations.map(({ x, z }) => rect(x, z, 1.5, 1.5))]
  return { half, inner, walls, rooms, stations, fixtures, islands, obstacles, decor }
}
export type Plan = ReturnType<typeof plan>

export function contains(r: Rect, x: number, z: number, padding = 0) {
  return Math.abs(x - r.x) < r.w / 2 + padding && Math.abs(z - r.z) < r.d / 2 + padding
}

const radius = 0.36
export function canStand(p: Plan, x: number, z: number) {
  return (
    Math.max(Math.abs(x), Math.abs(z)) < p.half - radius &&
    !p.obstacles.some((r) => contains(r, x, z, radius))
  )
}

export function approach(desk: Station, distance = 1.38) {
  return { x: desk.x + Math.sin(desk.yaw) * distance, z: desk.z + Math.cos(desk.yaw) * distance }
}

/** Stand slightly back from the desk so the face and nameplate fit together. */
export function visitDesk(p: Plan, desk: Station) {
  const base = approach(desk, 1.58)
  const offset = 0.39
  const x = base.x + Math.cos(desk.yaw) * offset
  const z = base.z - Math.sin(desk.yaw) * offset
  const free = canStand(p, x, z)
  return { ...(free ? { x, z } : base), yaw: desk.yaw + (free ? 0.2 : 0), pitch: -0.46 }
}

export function readCamera<T extends Record<string, number>>(key: string, defaults: T): T {
  try {
    const values = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (Object.keys(defaults).every((k) => Number.isFinite(values[k]))) return values
  } catch {
    /* Browser storage is optional. */
  }
  return defaults
}

export function saveCamera(key: string, value: Record<string, number>) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* The workspace remains usable. */
  }
}

export function entrance(p: Plan): Point {
  return { x: 0, z: p.half - 0.65 }
}

export function visitFixture(f: Fixture, clearance = 0.58): Point {
  const reach = (Math.abs(Math.sin(f.yaw)) > 0.5 ? f.w : f.d) / 2 + clearance
  return { x: f.x + Math.sin(f.yaw) * reach, z: f.z + Math.cos(f.yaw) * reach }
}

/** Grid search is shared by Walk to and reachability tests. Reuse occupancy across visits. */
const cells = new WeakMap<Plan, Uint8Array>()
export function route(p: Plan, from: Point, to: Point, audience: Point[] = []): Point[] {
  if (!canStand(p, from.x, from.z) || !canStand(p, to.x, to.z)) return []
  const unit = 5
  const width = p.half * 2 * unit
  const total = width * width
  const point = (n: number) => ({ x: (n % width) / unit - p.half, z: Math.floor(n / width) / unit - p.half })
  let grid = cells.get(p)
  if (!grid) {
    grid = new Uint8Array(total)
    for (let i = 0; i < total; i++) {
      const { x, z } = point(i)
      grid[i] = Number(canStand(p, x, z))
    }
    cells.set(p, grid)
  }
  const reserved = audience.map((pt) => ({ ...pt, w: 1.4, d: 1.4 }))
  if (reserved.length) {
    grid = grid.slice()
    for (const r of reserved) {
      const mx = Math.round((r.x + p.half) * unit),
        mz = Math.round((r.z + p.half) * unit)
      for (let x = mx - 6; x <= mx + 6; x++)
        for (let z = mz - 6; z <= mz + 6; z++) {
          const i = z * width + x
          const cell = point(i)
          if (contains(r, cell.x, cell.z, radius)) grid[i] = 0
        }
    }
  }
  const geometry = reserved.length ? [...p.obstacles, ...reserved] : p.obstacles
  function clear(a: Point, b: Point) {
    // Slab intersection on expanded footprints catches corners even on a short diagonal.
    for (const obstacle of geometry) {
      let lo = 0,
        hi = 1
      for (const axis of ['x', 'z'] as const) {
        const delta = b[axis] - a[axis]
        const reach = (axis === 'x' ? obstacle.w : obstacle.d) / 2 + radius
        const offset = obstacle[axis] - a[axis]
        if (delta === 0) {
          if (Math.abs(offset) >= reach) {
            lo = 1
            hi = 0
          }
          continue
        }
        const x = (offset - reach) / delta,
          y = (offset + reach) / delta
        lo = Math.max(lo, Math.min(x, y))
        hi = Math.min(hi, Math.max(x, y))
      }
      if (lo < hi) return false
    }
    return true
  }
  if (clear(from, to)) return [to]
  function nearest(a: Point) {
    const index = Math.round((a.x + p.half) * unit) + Math.round((a.z + p.half) * unit) * width
    for (const d of [0, -1, 1, -width, width, width + 1, width - 1, -width + 1, -width - 1]) {
      if (grid?.[index + d] && clear(a, point(index + d))) return index + d
    }
    return -1
  }
  const start = nearest(from),
    end = nearest(to)
  if (start < 0 || end < 0) return []
  const parent = new Int32Array(total).fill(-1)
  const queue = new Int32Array(total)
  queue[0] = start
  parent[start] = start
  const steps = [1, -1, width, -width]
  let n = 1
  for (let i = 0; i < n && parent[end] === -1; i++) {
    for (const delta of steps) {
      const next = queue[i] + delta
      if (!grid[next] || parent[next] !== -1) continue
      queue[n++] = next
      parent[next] = queue[i]
    }
  }
  if (parent[end] === -1) return []
  const path: Point[] = [to]
  for (let i = end; i !== start; i = parent[i]) {
    path.push(point(i))
  }
  path.push(point(start))
  const smooth: Point[] = []
  let last = from
  for (let i = path.length - 1; i >= 0; ) {
    while (i > 0 && clear(last, path[i - 1])) i--
    last = path[i--]
    smooth.push(last)
  }
  return smooth
}
