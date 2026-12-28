import * as T from 'three'
import type { Plan } from './spatialPlan'

// Print centres sit over the join between neighbouring rooms, clear of both
// lintels. A single atlas and one mesh serve all four wings of the building.
export function wallPrints(plan: Plan, atlas: T.Texture) {
  const vertices: number[] = []
  const uv: number[] = []
  const triangles: number[] = []
  const palette = [0, 3, 1, 2]
  for (const [wing, yaw] of [0, Math.PI / 2, -Math.PI / 2, Math.PI].entries()) {
    const rooms = plan.rooms.filter((room) => room.yaw === yaw)
    const dx = Math.sin(yaw)
    const dz = Math.cos(yaw)
    for (let i = 1; i < rooms.length; i += 2) {
      const room = rooms[i]
      const a = rooms[i - 1]
      const alongX = Math.abs(dz) > 0.5
      const width = Math.min(
        1.7,
        (alongX ? room.w : room.d) - room.doorway - 0.7,
        (alongX ? a.w : a.d) - a.doorway - 0.7,
      )
      if (width < 0.83) continue
      const x = alongX ? room.x - room.w / 2 : room.x + dx * 2.086
      const z = alongX ? room.z + dz * 2.086 : room.z - room.d / 2
      const index = palette[(wing + (i - 1) / 2) % 4]
      const first = vertices.length / 3
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        vertices.push(x + dz * width * (u - 0.5), 1.86 + (v - 0.5) * width * 0.75, z - dx * width * (u - 0.5))
        // Inset by two texels on each edge to keep the neighbouring mat out.
        uv.push((index % 2) * 0.5 + (2 + u * 508) / 1024, (index < 2 ? 0.5 : 0) + (2 + v * 380) / 768)
      }
      triangles.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles)
  atlas.colorSpace = T.SRGBColorSpace
  return new T.Mesh(geometry, new T.MeshBasicMaterial({ map: atlas }))
}
