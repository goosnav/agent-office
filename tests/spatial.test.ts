import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { seats } from '../src/core/seats'
import {
  plan,
  canStand,
  contains,
  visitDesk,
  entrance,
  visitFixture,
  route,
  type Point,
  type Rect,
} from '../src/views/spatialPlan'

for (const positions of [16, 32, 64] as const) {
  test(`The ${positions}-position plan uses the same IDs in every view, without overlaps`, () => {
    const p = plan(positions)
    assert.deepEqual(
      p.stations.map((d) => d.id).sort(),
      seats(positions)
        .map((s) => s.id)
        .sort(),
    )
    assert.equal(p.rooms.filter((r) => r.section === 'meetings').length, 4)
    const banks = p.stations.filter((d) => d.island)
    assert.ok(banks.every((d) => p.inner - Math.abs(d.z) - 0.75 - 0.07 >= 3.65))
    for (const a of banks) {
      for (const b of banks) {
        if (a === b) continue
        assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) >= 2.49)
      }
    }
    for (const item of p.fixtures.filter((f) => f.section && f.section !== 'meetings')) {
      assert.ok(item.z - item.d / 2 >= p.inner, `${item.name} protrudes into the main aisle`)
    }
    const contents = [...p.fixtures, ...p.stations.map((s) => ({ ...s, w: 1.5, d: 1.5 }))]
    for (const a of contents) {
      for (const b of [...contents, ...p.walls]) {
        if (a === b) continue
        assert.ok(
          Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2,
          `${JSON.stringify(a)} overlaps ${JSON.stringify(b)}`,
        )
      }
    }
  })

  test(`A visitor can walk to all ${positions} positions and every service with collision enabled`, () => {
    const p = plan(positions)
    function follow(goal: Point, description: string) {
      let at = entrance(p)
      const steps = route(p, at, goal)
      assert.ok(steps.length, `No path to ${description}`)
      for (const step of steps) {
        const count = Math.ceil(Math.hypot(step.x - at.x, step.z - at.z) * 80)
        for (let k = 1; k <= count; k++) {
          if (!canStand(p, at.x + ((step.x - at.x) * k) / count, at.z + ((step.z - at.z) * k) / count))
            assert.fail(`Collision going to ${description}`)
        }
        at = step
      }
      assert.deepEqual(at, goal)
    }
    for (const desk of p.stations) follow(visitDesk(p, desk), desk.id)
    for (const item of p.fixtures.filter((f) => f.section)) follow(visitFixture(item), item.name)
    assert.deepEqual(route(p, entrance(p), p.stations[0]), [])
    assert.deepEqual(route(p, entrance(p), p.walls[0]), [])
  })
}

// Exact kit from goosnav/goosnav-3D-assets@b4b7f28, docs/agent-office.json.
test('The shipped kit uses self-contained Goosnav GLBs with independently tintable clothing', () => {
  const hashes = {
    employee: '94724c752c60be664cc408176c1d3791ee407570ee431181cd7589fd38041529',
    glasses: '3543dca4e141dfd520bd75d13e67b3d602ac71b529b9d2ddc1128d9ccc444163',
    beady: 'f1fd0beaf55d12d5c2d4462d1694d6efb7c0c40cdd05408289d500cbadf17196',
    desk: '0fcbd99667ce402b012aa983f2c75918236e1091544cc550d1ad826fe7787cc0',
    plant: '5ecf381dcfb62f4ec31a38c5dceff32beb7146065cf2c532010f37fd037f1125',
    rack: '93e70d7824b32c0cfc98595a03c00ef8496f0886658889d725fedb1b94aa9bb1',
    shelf: '08920dce16724d85052135b775f2f50814f8cd9f082818b03471b44278b0bd86',
    board: '9ae3858c4711190713616d9a89828c84ed27ce55e9ce4ebe49535348f1577cf8',
    table: 'fbf577f27c58c744d6ec3f57a45ebf17a1488d9c2d94494cbcd897070ae0fb1e',
    walk: '625cb26e4c2850be0463f945e6d7d80ae790f31ff39202994efd80963be0928c',
    standing: '505aa4f0ff16e7a6823a8c0e652b9178bfa488c5a1ef1a4eeeb406830387fb9a',
  }
  for (const [key, digest] of Object.entries(hashes)) {
    const glb = readFileSync(new URL(`../public/models/ao-${key}.glb`, import.meta.url))
    assert.equal(createHash('sha256').update(glb).digest('hex'), digest)
    assert.equal(glb.toString('ascii', 0, 4), 'glTF')
    assert.equal(glb.readUint32LE(8), glb.length)
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUint32LE(12)))
    assert.ok(![...json.buffers, ...(json.images ?? [])].some((item) => item.uri))
    if (key === 'walk') {
      for (let i = 0; i <= 12; i++)
        for (const part of ['Body', 'Pullover', 'Head'])
          assert.ok(json.nodes.some((n: { name: string }) => n.name === part + String(i).padStart(2, '0')))
    }
    if (['employee', 'glasses', 'beady', 'walk'].includes(key)) {
      assert.equal(json.materials.filter((m: { name: string }) => m.name === 'Shirt').length, 1)
    }
  }
})

import type { Company } from '../src/core/types'
import {
  exitDesk,
  gather,
  positions,
  milliseconds,
  movement,
  walkingPlan,
  type Journey,
} from '../src/views/spatialMovement'

for (const size of [16, 32, 64] as const) {
  test(`The ${size}-seat office has continuous cross aisles and distinct service rooms`, () => {
    const p = plan(size)
    const expanded = walkingPlan(p)
    const desks = p.stations.filter((s) => s.island)
    const outerEdge = Math.max(...desks.map((s) => Math.abs(s.z))) + 0.75
    const wallEdge = p.inner - 0.07
    assert.ok(wallEdge - outerEdge >= 3.68 - 1e-6)
    // Full-width rectangles catch an aisle blocked by decor even if a detour exists.
    for (const sign of [-1, 1]) {
      const z = (sign * (wallEdge + outerEdge)) / 2
      for (const r of p.obstacles) {
        if (Math.abs(r.x) >= wallEdge + r.w / 2 - 1e-6) continue
        assert.ok(
          Math.abs(z - r.z) >= (wallEdge - outerEdge + r.d) / 2 - 1e-6,
          `Cross aisle blocked by ${JSON.stringify(r)}`,
        )
      }
    }
    for (let x = -p.half + 1; x <= p.half - 1; x += 0.05) {
      assert.ok(canStand(expanded, x, p.inner - 1.1), `South passage blocked at ${x}`)
    }
    for (let z = -p.inner + 1; z <= p.half - 1; z += 0.05) {
      assert.ok(canStand(expanded, 0, z), `Central aisle blocked at ${z}`)
    }
    const expected: Record<string, string[]> = {
      'Break room': ['Break room'],
      Equipment: ['Server Rack', 'Supplies'],
      Lobby: ['R01', 'File Room', 'Outbox'],
      Library: ['Library', 'Principles'],
      'Conference S': ['Conference S'],
    }
    const items = new Map<string, Rect>(p.fixtures.map((f) => [f.name, f]))
    const reception = p.stations.find((s) => s.id === 'R01')
    assert.ok(reception)
    items.set('R01', { ...reception, w: 1.5, d: 1.5 })
    const wall = (x: number, z: number) => p.walls.some((w) => contains(w, x, z))
    for (const [title, names] of Object.entries(expected)) {
      const room = p.rooms.find((r) => r.name === title)
      assert.ok(room)
      assert.ok(canStand(expanded, room.x, p.inner), `No entrance to ${title}`)
      for (const side of [-1, 1]) {
        const edge = room.x + (side * room.w) / 2
        assert.ok(wall(edge - side * 0.2, p.inner), `Missing front wall for ${title}`)
        assert.ok(Math.abs(edge) >= p.half - 1e-6 || wall(edge, room.z), `Open seam at ${title}`)
      }
      for (const name of names) {
        const item = items.get(name)
        assert.ok(item)
        assert.ok(Math.abs(item.x - room.x) + item.w / 2 < room.w / 2 - 0.07, name)
        assert.ok(Math.abs(item.z - room.z) + item.d / 2 < room.d / 2 - 0.07, name)
      }
    }
  })

  test(`Every worker in the ${size}-seat office can walk to every service at full stride`, () => {
    const p = walkingPlan(plan(size))
    const services = p.fixtures
      .filter((f) => f.section)
      .map((f) => ({
        name: f.name,
        goal: visitFixture(f, 0.74),
      }))
    const reception = p.stations.find((s) => s.id === 'R01')
    assert.ok(reception)
    services.push({ name: 'Reception', goal: exitDesk(reception) })
    for (const desk of p.stations) {
      for (const { name, goal } of services) {
        const from = exitDesk(desk)
        const path = route(p, from, goal)
        assert.deepEqual(path.at(-1), goal, `No full-stride path ${desk.id} → ${name}`)
        let prev = from
        for (const next of path) {
          const count = Math.ceil(Math.hypot(next.x - prev.x, next.z - prev.z) / 0.08)
          for (let i = 0; i < count; i++) {
            const x = prev.x + ((next.x - prev.x) * i) / count
            const z = prev.z + ((next.z - prev.z) * i) / count
            if (!canStand(p, x, z)) assert.fail(`Blocked ${desk.id} → ${name} at ${x}, ${z}`)
          }
          prev = next
        }
      }
    }
  })

  test(`All hands gathers ${size} actors without wall, furniture or pair collisions and returns them`, () => {
    const p = plan(size)
    const expanded = walkingPlan(p)
    const tracks = gather(
      p,
      p.stations.map((s) => ({ id: s.id, station: s.id })),
    )
    assert.equal(tracks.length, size)
    const duration = Math.max(...tracks.map((t) => t.points.length + t.delay - 1))
    const journey: Journey = { tracks, mode: 'gather', start: 0, duration }
    let minGap = Infinity
    for (let tick = 0; tick <= duration; tick += 0.5) {
      const people = [...positions(journey, milliseconds(tick)).actors.values()]
      for (let i = 0; i < people.length; i++) {
        const a = people[i]
        if (!canStand(expanded, a.x, a.z)) assert.fail(`Blocked actor at ${JSON.stringify(a)}`)
        for (let j = 0; j < i; j++) {
          const b = people[j]
          minGap = Math.min(minGap, (a.x - b.x) ** 2 + (a.z - b.z) ** 2)
        }
      }
    }
    assert.ok(minGap >= 1.05 ** 2, `Bodies too close, ${Math.sqrt(minGap)}m`)
    const full = positions(journey, milliseconds(duration) + 1)
    assert.equal(full.active, false)
    assert.equal(full.actors.size, size)
    assert.equal(
      [...full.actors.values()].every((a) => !a.walking),
      true,
    )
    assert.equal(positions({ ...journey, mode: 'return' }, milliseconds(duration) + 1).actors.size, 0)
  })
}

test('A move, mode change and mid-journey adjournment preserve identity without business writes', () => {
  const p = plan(16)
  const c = {
    id: 'motion-test',
    positions: 16,
    employees: [{ id: 'Miles', station: 'C04', kind: 'ai' }],
    allHands: false,
  } as Company
  assert.equal(movement(p, c, 0).tracks.length, 0)
  c.employees[0].station = 'C09'
  const next = movement(p, c, 100)
  assert.equal(next.mode, 'move')
  assert.deepEqual([...positions(next, 200).actors.keys()], ['Miles'])
  assert.equal(positions(next, 100 + milliseconds(next.duration) + 1).actors.size, 0)
  c.allHands = true
  const joined = movement(p, c, 12000)
  const before = positions(joined, 13000).actors.get('Miles')
  assert.ok(before?.walking)
  assert.equal(movement(plan(16), structuredClone(c), 13000), joined)
  c.allHands = false
  const original = structuredClone(c)
  const leaving = movement(p, c, 13000)
  const after = positions(leaving, 13000).actors.get('Miles')
  assert.equal(after?.x, before.x)
  assert.equal(after?.z, before.z)
  assert.equal(positions(leaving, 14001).actors.size, 0)
  assert.deepEqual(c, original)
})
