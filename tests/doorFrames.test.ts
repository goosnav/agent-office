import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plan } from '../src/views/spatialPlan'
import { architectureParts } from '../src/views/spatialWorld'

for (const size of [16, 32, 64] as const) {
  test(`Every ${size}-seat doorway has uninterrupted jambs and full walking clearance`, () => {
    const office = plan(size)
    const { list, panels } = architectureParts(office)
    const tolerance = 1e-6
    for (const room of office.rooms) {
      // Project the actual instanced boxes onto a cross-section through
      // the wall. Check both faces of each jamb, including the narrow corners.
      const side = Math.abs(Math.sin(room.yaw)) > 0.5
      const axis = side ? 'z' : 'x'
      const normal = side ? 'x' : 'z'
      const center = Math.sign(room[normal]) * office.inner
      const half = room.doorway / 2
      const pieces = [...list, ...panels].flatMap((r) => {
        const depth = side ? r.w : r.d
        if (Math.abs(r[normal] - center) >= depth / 2) return []
        const width = side ? r.d : r.w
        const offset = r[axis] - room[axis]
        return [{ offset, width, depth, bottom: r.y - r.h / 2, top: r.y + r.h / 2, color: r.color }]
      })
      const header = pieces.find((p) => Math.abs(p.offset) < tolerance && p.bottom > 2 && p.bottom < 2.5)
      assert(header && header.width > room.doorway, room.name)
      for (const sign of [-1, 1]) {
        const posts: Array<(typeof pieces)[number] & { edge: number }> = pieces
          .filter((p) => p.bottom < header.bottom - tolerance && p.top > 0 && p.offset * sign >= 0)
          .map((p) => ({ ...p, edge: sign * p.offset - p.width / 2 }))
          .sort((a, b) => a.edge - b.edge)
        const [post, ...backing] = posts
        assert(Math.abs(post.edge - half) < tolerance, room.name)
        assert(Math.abs(post.edge + post.width - header.width / 2) < tolerance, room.name)
        assert(Math.abs(post.bottom) < tolerance && Math.abs(post.top - header.bottom) < tolerance, room.name)
        assert.equal(post.depth, header.depth)
        assert.equal(post.color, header.color)
        const layers = backing.filter((p) => p.edge < post.edge + post.width)
        assert(layers.length > 0, room.name)
        for (const layer of layers) {
          assert(
            layer.edge > post.edge + tolerance && layer.depth < post.depth - tolerance,
            `${room.name} has a wall finish exposed through its frame`,
          )
        }
      }
    }
  })
}
