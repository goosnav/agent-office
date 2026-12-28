import * as T from 'three'
import { officeArt } from '../core/art'
import { seats } from '../core/seats'
import { character, disposeScene, loadModel, type Model, personalModel } from './spatialModels'
import { type Actor, movement, positions } from './spatialMovement'
import { occupiesDesk, type Plan, type Rect, type ViewProps, type Wall } from './spatialPlan'
import { officePrints } from './spatialPrints'

// A texture atlas per surface keeps the draw count independent of the number of desks.
function paint(size: number, fill: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')
  if (!c) throw Error('Cannot prepare room textures.')
  fill(c)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.magFilter = T.NearestFilter
  return texture
}

function horizontal(scene: T.Scene, half: number, y: number, texture: T.Texture) {
  const plane = new T.Mesh(new T.PlaneGeometry(half * 2, half * 2), new T.MeshBasicMaterial({ map: texture }))
  plane.rotation.x = y === 0 ? -Math.PI / 2 : Math.PI / 2
  plane.position.y = y
  scene.add(plane)
}

const walls = (plan: Plan): Wall[] => {
  const h = plan.half
  return [
    ...plan.walls,
    ...[-1, 1].flatMap((s) => [
      { x: s * h, z: 0, w: 0.15, d: h * 2 },
      { x: 0, z: s * h, w: h * 2, d: 0.15 },
    ]),
  ]
}

function surfaces(scene: T.Scene, plan: Plan) {
  const h = plan.half
  const side = h * 2
  const floor = paint(1024, (c) => {
    const unit = 1024 / side
    c.scale(unit, unit)
    c.translate(h, h)
    const fill = (r: Rect, color: string) => {
      c.fillStyle = color
      c.fillRect(r.x - r.w / 2, r.z - r.d / 2, r.w, r.d)
    }
    fill({ x: 0, z: 0, w: side, d: side }, '#c5b9a6')
    for (const room of plan.rooms)
      fill(room, !room.section ? '#8e7980' : room.section === 'meetings' ? '#5c718e' : '#b98761')
    // Bound the low-pile carpet with a narrow seam and a woven border.
    for (const r of plan.islands) {
      fill(r, '#454453')
      fill({ ...r, w: r.w - 0.13, d: r.d - 0.13 }, '#988e81')
      fill({ ...r, w: r.w - 0.25, d: r.d - 0.25 }, r.name === 'A' || r.name === 'D' ? '#646a80' : '#63788d')
    }
    for (let i = -h; i < h; i++) {
      fill({ x: i, z: 0, w: 0.027, d: side }, '#52443730')
      fill({ x: 0, z: i, w: side, d: 0.027 }, '#52443730')
      for (let j = -h; j < h; j++) {
        if ((i + j) % 2 === 0) fill({ x: i + 0.5, z: j + 0.5, w: 1, d: 1 }, '#fffae511')
      }
    }
    // Painted contact shading and pools of light stay fixed as the camera moves.
    for (let i = -h + 2; i < h; i += 4)
      for (let j = -h + 2; j < h; j += 4) {
        const gradient = c.createRadialGradient(i, j, 0, i, j, 3)
        gradient.addColorStop(0, '#fff7d94d')
        gradient.addColorStop(1, '#fff7d900')
        c.fillStyle = gradient
        c.fillRect(i - 3, j - 3, 6, 6)
      }
    let state = 173
    c.save()
    c.resetTransform()
    for (let i = 0; i < 88000; i++) {
      state = (state * 16807) % 2147483647
      c.fillStyle = state & 1 ? '#fff4dd1e' : '#2827351b'
      c.fillRect((state >>> 1) % 1024, (state >>> 12) % 1024, 2, 1)
    }
    c.restore()
    // Soft contact at both sides of internal walls and around the perimeter.
    for (const r of walls(plan)) {
      for (const depth of [0.13, 0.29, 0.5, 0.85]) fill({ ...r, w: r.w + depth, d: r.d + depth }, '#361d2015')
    }
    c.shadowColor = '#0d1e2aa8'
    c.shadowBlur = unit * 0.5
    for (const r of walls(plan)) fill(r, '#12211e9c')
    for (const r of plan.fixtures) {
      if (r.kit === 'plant' || r.kit === 'planter') {
        c.fillStyle = '#251d2166'
        c.beginPath()
        c.arc(r.x, r.z, r.kit === 'planter' ? 0.26 : 0.2, 0, 2 * Math.PI)
        c.fill()
      } else fill(r, '#1c2b2966')
    }
    for (const s of plan.stations) {
      c.save()
      c.translate(s.x, s.z)
      c.rotate(-s.yaw)
      fill({ x: 0, z: 0.33, w: 1.49, d: 0.87 }, '#1a1d2840')
      if (s.partition) {
        fill({ x: 0, z: -0.7, w: 1.46, d: 0.14 }, '#221a2488')
        if (s.partition === 'walled') fill({ x: 0.7, z: 0, w: 0.12, d: 1.45 }, '#221a2488')
      }
      fill({ x: 0, z: 0.4, w: 1.36, d: 0.62 }, '#0a242743')
      fill({ x: 0, z: -0.4, w: 0.42, d: 0.4 }, '#0a242733')
      c.restore()
    }
  })
  horizontal(scene, h, 0, floor)
  const ceiling = paint(256, (c) => {
    c.scale(2, 2)
    c.fillStyle = '#d6cdb9'
    c.fillRect(0, 0, 128, 128)
    c.strokeStyle = '#a99e8e'
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) c.strokeRect(i * 32, j * 32, 32, 32)
    // Painted return grille. These repeat with the fluorescent fittings.
    c.fillStyle = '#746d66'
    c.fillRect(98, 98, 28, 28)
    c.fillStyle = '#cbc4b6'
    for (let i = 0; i < 9; i++) c.fillRect(99, 98 + 3 * i, 26, 2)
    c.fillStyle = '#665e53'
    c.fillRect(32, 32, 64, 32)
    c.fillStyle = '#fffdeb'
    c.shadowColor = '#ffffd5'
    c.shadowBlur = 32
    c.fillRect(34, 34, 60, 28)
    c.fillStyle = '#ece9dd'
    for (let i = 0; i < 10; i++) c.fillRect(36 + i * 6, 35, 1, 26)
  })
  ceiling.wrapS = ceiling.wrapT = T.RepeatWrapping
  ceiling.repeat.set(side / 4, side / 4)
  horizontal(scene, h, 3.4, ceiling)
}

type Label = {
  text: string
  ink: string
  x: number
  y: number
  z: number
  w: number
  h: number
  yaw: number
  lines?: string[]
}
function signage(scene: T.Scene, labels: Label[]) {
  const positions: number[] = []
  const coords: number[] = []
  const atlas = paint(2048, (c) => {
    // Signs use the upper half. The lower half fits 8 × 8 displays at their
    // native aspect ratio without a second texture or draw call.
    let signs = 0
    let displays = 0
    for (const item of labels) {
      const { text, x, y, z, w, h, yaw, lines } = item
      const index = lines ? displays++ : signs++
      const height = lines ? 128 : 72
      const left = (index % 8) * 256
      const top = (lines ? 1024 : 0) + Math.floor(index / 8) * height
      c.fillStyle = item.ink
      c.fillRect(left, top, 256, height)
      c.textBaseline = 'middle'
      if (lines) {
        c.textAlign = 'left'
        c.fillStyle = '#ffd080'
        c.font = 'bold 29px monospace'
        c.fillText(text, left + 12, top + 24, 230)
        c.fillStyle = '#5f9683'
        c.fillRect(left + 12, top + 42, 232, 2)
        c.fillStyle = '#83f4c6'
        c.font = 'bold 23px monospace'
        c.fillText(lines[0], left + 12, top + 61, 232)
        c.fillStyle = '#f3fff5'
        c.font = 'bold 18px monospace'
        c.fillText(lines[1], left + 12, top + 87, 232)
        c.fillStyle = '#aad8cd'
        c.font = '17px monospace'
        c.fillText(lines[2], left + 12, top + 110, 232)
      } else {
        // One enamel stock, narrow colour tab and dark screen-printed lettering.
        const zone = w / h < 2
        c.fillStyle = '#fff1ca'
        c.fillRect(left + 6, top + 4, 244, 64)
        c.fillStyle = item.ink
        c.textAlign = 'center'
        if (zone) {
          c.save()
          c.translate(left + 128, top + 37)
          c.scale(2.55, 1)
          c.font = 'bold 55px sans-serif'
          c.fillText(text, 0, 0)
          c.restore()
        } else {
          c.fillRect(left + 12, top + 10, 8, 52)
          c.font = 'bold 38px sans-serif'
          c.fillText(text, left + 133, top + 37, 205)
        }
      }
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ]) {
        positions.push(
          x + (u - 0.5) * w * Math.cos(yaw),
          y + (v - 0.5) * h,
          z - (u - 0.5) * w * Math.sin(yaw),
        )
        coords.push((left + 2 + u * 252) / 2048, 1 - (top + 2 + (1 - v) * (height - 4)) / 2048)
      }
    }
  })
  atlas.anisotropy = 4
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  scene.add(new T.Mesh(geometry, new T.MeshBasicMaterial({ map: atlas })))
}

type Placement = { x: number; z: number; yaw: number; color?: string; seated?: string }
type Crate = { x: number; y: number; z: number; w: number; h: number; d: number; color: number }
// Each span gets the same sheet, so a horizontal gradient would outline
// every segment like a panel. Keep the light falloff at the rails only.
function plaster() {
  return paint(256, (c) => {
    const wash = c.createLinearGradient(0, 26, 0, 182)
    wash.addColorStop(0, '#dfd3b6')
    wash.addColorStop(0.09, '#f4e9c8')
    wash.addColorStop(0.55, '#f6ebc9')
    wash.addColorStop(0.94, '#f1e5c5')
    wash.addColorStop(1, '#dbcfb2')
    c.fillStyle = wash
    c.fillRect(0, 0, 256, 256)

    // A fine matte stipple, baked once and averaged away by distant mipmaps.
    const sheet = c.getImageData(0, 0, 256, 256)
    let seed = 251
    for (let i = 0; i < sheet.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const grain = (seed >>> 29) - 3
      for (let k = 0; k < 3; k++) sheet.data[i + k] += grain
    }
    c.putImageData(sheet, 0, 0)
  })
}

// Bury the wall end inside the casing. Even the deepest skirting projects
// only 2 cm past the plaster, leaving 3 cm of wood at the clear opening.
const casing = 0.1
const setback = casing / 2
function underCasing(r: Wall): Rect {
  if (!r.doorEnd) return r
  const shift = r.doorEnd === 'min' ? setback / 2 : -setback / 2
  return r.w > r.d ? { ...r, x: r.x + shift, w: r.w - setback } : { ...r, z: r.z + shift, d: r.d - setback }
}

export function architectureParts(plan: Plan, labels: Label[] = []) {
  const list: Crate[] = []
  function wall(r: Rect, y: number, h: number, color: number, trim = 0) {
    list.push({ x: r.x, y, z: r.z, w: r.w + trim, h, d: r.d + trim, color })
  }
  const panels: Crate[] = []
  function crown(r: Rect) {
    wall(r, 3.22, 0.32, 0xe4dac2, 0.025)
    wall(r, 3.04, 0.045, 0x886a51, 0.03)
  }
  for (const section of walls(plan)) {
    const r = underCasing(section)
    panels.push({ ...r, y: 1.7, h: 3.4, color: 0xffffff })
    wall(r, 0.47, 0.94, 0xb0a395, 0.015)
    wall(r, 0.96, 0.07, 0x6b4536, 0.04)
    wall(r, 0.916, 0.018, 0xd69b5e, 0.035)
    wall(r, 0.08, 0.16, 0x473638, 0.04)
    crown(r)
  }
  for (const room of plan.rooms) {
    const { yaw, doorway } = room
    const dx = Math.sin(yaw),
      dz = Math.cos(yaw)
    const x = room.x + dx * 2,
      z = room.z + dz * 2
    const span = (width: number, depth: number, offset = 0) => ({
      x: x + dz * offset,
      z: z - dx * offset,
      w: Math.abs(dx) > 0.5 ? depth : width,
      d: Math.abs(dx) > 0.5 ? width : depth,
    })
    const infill = span(doorway + 2 * setback, 0.14)
    wall(infill, 2.95, 0.9, 0xf3e8c9)
    crown(infill)
    wall(span(doorway + 2 * casing, 0.21), 2.45, casing, 0x6a4536)
    for (const sign of [-1, 1]) {
      const jamb = (sign * (doorway + casing)) / 2
      wall(span(casing, 0.21, jamb), 1.2, 2.4, 0x6a4536)
    }
    labels.push({
      text: room.name,
      ink: room.section === 'meetings' ? '#253b5e' : room.section ? '#793923' : '#3c2f35',
      x: x + 0.098 * dx,
      z: z + 0.098 * dz,
      y: 2.77,
      w: 1.46,
      h: 0.38,
      yaw,
    })
    // Mullions and a pale skylight set into each outer wall.
    const backX = room.x - dx * 1.89,
      backZ = room.z - dz * 1.89
    const pane = {
      x: backX,
      z: backZ,
      w: Math.abs(dx) > 0.5 ? 0.05 : 2.75,
      d: Math.abs(dx) > 0.5 ? 2.75 : 0.05,
    }
    wall(pane, 1.98, 1.6, 0x536268, 0.02)
    wall(
      {
        ...pane,
        x: backX + dx * 0.04,
        z: backZ + dz * 0.04,
        w: pane.w > 0.5 ? 2.62 : 0.023,
        d: pane.d > 0.5 ? 2.62 : 0.023,
      },
      1.98,
      1.44,
      0xaacce3,
    )
    for (const sign of [-1, 1])
      wall(
        {
          x: backX + dx * 0.06 + dz * 0.48 * sign,
          z: backZ + dz * 0.06 - dx * 0.48 * sign,
          w: 0.045,
          d: 0.045,
        },
        1.98,
        1.48,
        0x586b6d,
      )
    wall({ ...pane, x: backX + dx * 0.06, z: backZ + dz * 0.06 }, 2.26, 0.065, 0x5f7171)
    // Partially lowered, painted aluminum venetian blinds.
    for (let i = 0; i < 5; i++)
      wall({ ...pane, x: backX + dx * 0.1, z: backZ + dz * 0.1 }, 2.72 - i * 0.094, 0.065, 0xd2cabb)
    wall(pane, 1.13, 0.11, 0xddd2b4, 0.21)
  }
  for (const island of plan.islands) {
    const { x, z, name } = island
    const side = Math.sign(x)
    const point = { x: x - side * (island.w / 2 - 0.7), z: z + island.d / 2 - 0.8, w: 0.85, d: 0.055 }
    wall(point, 2.65, 0.68, 0x37303a)
    for (const i of [-1, 1]) wall({ ...point, x: point.x + 0.31 * i, w: 0.02, d: 0.02 }, 3.18, 0.44, 0x3a3640)
    const inks = { A: '#82322b', B: '#233857', C: '#674127', D: '#4d3651' }
    for (const face of [-1, 1])
      labels.push({
        text: name,
        ink: inks[name as keyof typeof inks],
        x: point.x,
        y: 2.65,
        z: point.z + 0.033 * face,
        w: 0.81,
        h: 0.64,
        yaw: face > 0 ? 0 : Math.PI,
      })
  }
  return { list, panels }
}

function architecture(scene: T.Scene, plan: Plan, labels: Label[]) {
  const { list, panels } = architectureParts(plan, labels)
  const transform = new T.Matrix4()
  for (const batch of [list, panels]) {
    const material = new T.MeshLambertMaterial({ map: batch === panels ? plaster() : null })
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, batch.length)
    batch.forEach((r, i) => {
      mesh.setMatrixAt(i, transform.makeScale(r.w, r.h, r.d).setPosition(r.x, r.y, r.z))
      mesh.setColorAt(i, new T.Color(r.color))
    })
    scene.add(mesh)
  }
}

/** Cluster the far mesh in local space once. Paired faces share the same snapped
 * positions, while each surviving triangle keeps its original normals and colors. */
function distant(source: T.BufferGeometry, spacing: number) {
  const geometry = source.clone()
  const indices = geometry.getIndex()
  if (!indices) return geometry
  const position = geometry.getAttribute('position')
  const buckets = new Map<number, { sum: T.Vector3; count: number }>()
  const members = []
  const v = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i)
    const hash =
      Math.round(v.x / spacing) + 128 * Math.round(v.y / spacing) + 16384 * Math.round(v.z / spacing)
    let cell = buckets.get(hash)
    if (!cell) {
      cell = { sum: new T.Vector3(), count: 0 }
      buckets.set(hash, cell)
    }
    cell.sum.add(v)
    cell.count++
    members.push(cell)
  }
  for (const cell of buckets.values()) cell.sum.divideScalar(cell.count)
  for (const [i, cell] of members.entries()) position.setXYZ(i, cell.sum.x, cell.sum.y, cell.sum.z)
  const retained = []
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i),
      b = indices.getX(i + 1),
      c = indices.getX(i + 2)
    if (members[a] !== members[b] && members[b] !== members[c] && members[c] !== members[a])
      retained.push(a, b, c)
  }
  geometry.setIndex(retained)
  return geometry
}

type Batch = {
  local: T.Matrix4
  mesh: T.InstancedMesh
  far: T.InstancedMesh
  items: { matrix: T.Matrix4; sphere: T.Sphere; color: T.Color; seated?: string }[]
}

/** Batch repeated parts and cull per station. Geometry stays immutable. */
function batchGeometry(scene: T.Scene, model: T.Group, places: Placement[], batches: Batch[]) {
  model.updateMatrixWorld(true)
  model.traverse((part) => {
    if (!(part instanceof T.Mesh)) return
    const shirt = part.material.name === 'Shirt'
    const mesh = new T.InstancedMesh(
      part.geometry,
      new T.MeshLambertMaterial({
        vertexColors: part.material.vertexColors,
        color: shirt ? 0xffffff : part.material.color,
      }),
      places.length,
    )
    // Desk grid boundaries at 0.5075 m and 0.6525 m keep the monitor's two
    // faces apart and preserve the legs when simplifying distant furniture.
    const spacing = part.name === 'Desk' || part.name === 'Standing' ? 0.145 : 0.12
    // Clustering paper onto fabric or flattening a leaf breaks the silhouette.
    const furniture = ['Open', 'Walled', 'Planter', 'Plant'].includes(part.name)
    const far = new T.InstancedMesh(
      furniture ? part.geometry : distant(part.geometry, spacing),
      mesh.material,
      places.length,
    )
    far.frustumCulled = mesh.frustumCulled = false
    const items = places.map((p) => {
      const matrix = new T.Matrix4().makeRotationY(p.yaw).setPosition(p.x, 0, p.z).multiply(part.matrixWorld)
      return {
        matrix,
        seated: p.seated,
        sphere: new T.Sphere(new T.Vector3(p.x, 0.84, p.z), 1.75),
        color: new T.Color(shirt ? p.color : 0xffffff),
      }
    })
    part.material.dispose()
    scene.add(mesh, far)
    batches.push({ mesh, far, items, local: part.matrixWorld })
  })
}

/** The exported walk cycle spans exactly 1.2 m. Bake each pose once per shared
 * batch, then render a worker in either that pose or their home seat, never both. */
function visitors(
  scene: T.Scene,
  rig: T.Group,
  heads: Map<string, T.Mesh>,
  staff: ViewProps['company']['employees'],
) {
  const size = staff.length
  const roster = new Map(
    staff.map((person) => [person.id, { color: new T.Color(person.color), face: character(person) }]),
  )
  const batches: T.InstancedMesh[] = []
  function group(part: T.Mesh) {
    const g = distant(part.geometry, 0.045)
    const mesh = new T.InstancedMesh(
      g,
      new T.MeshLambertMaterial({ vertexColors: part.geometry.hasAttribute('color') }),
      size,
    )
    mesh.frustumCulled = false
    scene.add(mesh)
    batches.push(mesh)
    return mesh
  }
  function mesh(name: string) {
    const part = rig.getObjectByName(name)
    if (!(part instanceof T.Mesh)) throw Error('Invalid walking model.')
    return part
  }
  const poses = Array.from({ length: 13 }, (_, index) => {
    const suffix = String(index).padStart(2, '0')
    return {
      body: group(mesh(`Body${suffix}`)),
      shirt: group(mesh(`Pullover${suffix}`)),
      neck: mesh(`Head${suffix}`).position,
    }
  })
  const faces = new Map([...heads.entries()].map(([key, part]) => [key, group(part)]))
  const shadow = new T.InstancedMesh(
    new T.CircleGeometry(0.38, 12),
    new T.MeshBasicMaterial({ color: 0x142922, transparent: true, opacity: 0.21, depthWrite: false }),
    size,
  )
  shadow.frustumCulled = false
  scene.add(shadow)
  batches.push(shadow)
  const sphere = new T.Sphere(new T.Vector3(), 1.3)
  const placement = new T.Matrix4()
  const offset = new T.Matrix4()
  disposeScene(rig)
  const shortStep = new T.Vector3(1, 1, 0.69)
  return (actors: Map<string, Actor>, frustum: T.Frustum, eye: T.Vector3) => {
    for (const batch of batches) batch.count = 0
    for (const [id, a] of actors) {
      // Seated people use their regular desk geometry. A visitor can share the narrow doorway.
      if (a.seated || (a.walking && Math.hypot(a.x - eye.x, a.z - eye.z) < 0.52)) continue
      const data = roster.get(id)
      sphere.center.set(a.x, 0.84, a.z)
      if (!data || !frustum.intersectsSphere(sphere)) continue
      const pose = poses[a.walking ? ((Math.floor(a.distance * 10) % 12) + 12) % 12 : 12]
      placement.makeRotationY(a.yaw).setPosition(a.x, 0, a.z)
      shadow.setMatrixAt(shadow.count++, offset.makeRotationX(-Math.PI / 2).setPosition(a.x, 0.006, a.z))
      // Shorten leg travel in the passage behind conference chairs.
      pose.body.setMatrixAt(pose.body.count++, a.short ? offset.copy(placement).scale(shortStep) : placement)
      pose.shirt.setColorAt(pose.shirt.count, data.color)
      pose.shirt.setMatrixAt(pose.shirt.count++, placement)
      const head = faces.get(data.face)
      const { x, y, z } = pose.neck
      if (head) head.setMatrixAt(head.count++, placement.multiply(offset.makeTranslation(x, y, z)))
    }
    for (const batch of batches) {
      batch.visible = batch.count > 0
      if (!batch.visible) continue
      batch.instanceMatrix.needsUpdate = true
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true
    }
  }
}

export function world(scene: T.Scene, plan: Plan, props: ViewProps, refresh: () => void) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let journey = movement(plan, props.company, performance.now(), reduced)
  let wake = 0
  let assembled = false
  let loading: Promise<void> | undefined
  let drawVisitors: ReturnType<typeof visitors> | undefined
  const heads = new Map<string, T.Mesh>()
  const labels: Label[] = []
  const roster = props.company.employees.filter(occupiesDesk)
  const lookup = new Map(seats(props.company.positions).map((s) => [s.id, s.label]))
  const batches: Batch[] = []
  const places = new Map<Model, Placement[]>()
  const personal = new Map<string, { uri: string; station: Placement; model?: T.Group }>()
  function place(model: Model, p: Placement) {
    const list = places.get(model) ?? []
    list.push(p)
    places.set(model, list)
  }
  surfaces(scene, plan)
  architecture(scene, plan, labels)
  for (const f of plan.fixtures) {
    place(f.kit, f)
    if (!f.name || f.kit === 'table') continue
    const depth = f.kit === 'board' ? 0.16 : f.kit === 'shelf' ? 0.23 : 0.32
    labels.push({
      text: f.name,
      ink: '#624133',
      x: f.x + Math.sin(f.yaw) * depth,
      y: 1.61,
      z: f.z + Math.cos(f.yaw) * depth,
      w: 1,
      h: 0.22,
      yaw: f.yaw,
    })
  }
  for (const desk of plan.stations) {
    const person = roster.find((e) => e.station === desk.id)
    const current = person && props.task?.(person.id)
    place(person?.avatar ? 'standing' : 'desk', desk)
    if (desk.partition) place(desk.partition, desk)
    if (person?.avatar) personal.set(person.id, { uri: person.avatar, station: desk })
    // A private standing import has no reliable walk or seated pose. Use the staff
    // member's standard outfit for their trip and restore the import on return.
    if (person) place(character(person), { ...desk, color: person.color, seated: person.id })
    const dx = Math.sin(desk.yaw),
      dz = Math.cos(desk.yaw)
    const rise = person?.avatar?.length ? 0.26 : 0
    const label = desk.id === 'R01' ? 'Reception' : lookup.get(desk.id)
    const name = person ? `${label} · ${person.name}` : String(label)
    labels.push({
      text: name,
      ink: person ? '#192b46' : '#514748',
      x: desk.x + 0.732 * dx,
      y: 0.55 + rise,
      z: desk.z + 0.732 * dz,
      w: 0.94,
      h: 0.23,
      yaw: desk.yaw,
    })
    if (person) {
      const job = props.company.jobs?.findLast((j) => j.owner === person.id && j.report)
      const file = job && props.company.files.find((f) => f.id === job.report)
      const preview = (file?.body ?? current?.report ?? '').trim().split('\n').at(-1) ?? ''
      // The employee sits at local −Z. Apply the display only to the glass
      // on that side, leaving the model's vented +Z casing facing the visitor.
      labels.push({
        text: file?.name ?? 'No report yet',
        lines: [
          person.paused ? 'Paused' : (current?.status ?? ''),
          preview.length > 24 ? `${preview.slice(0, 22)}…` : preview,
          file ? `${new Date(file.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '',
        ],
        ink: '#0b2427',
        x: desk.x + 0.446 * dx - 0.28 * dz,
        y: 1.041 + rise,
        z: desk.z + 0.446 * dz + 0.28 * dx,
        w: 0.49,
        h: 0.257,
        yaw: desk.yaw + Math.PI,
      })
    }
  }
  signage(scene, labels)
  let active = true
  let failed = false
  function visitorsReady() {
    if (!active || !assembled || drawVisitors || !(journey.tracks.length || journey.trips?.length)) return
    const motion = positions(journey, performance.now())
    if (!motion.active && !motion.actors.size && motion.wake === undefined) return
    loading ??= loadModel('walk').then((rig) => {
      if (active) drawVisitors = visitors(scene, rig, heads, roster)
      else disposeScene(rig)
      refresh()
    })
    return loading
  }

  async function updateMovement(company: ViewProps['company']) {
    const next = movement(plan, company, performance.now(), reduced)
    if (next === journey) return
    journey = next
    clearTimeout(wake)
    wake = 0
    await visitorsReady()
    refresh()
  }
  async function setup() {
    // A late optional picture must never block the room or outlive its scene.
    void officePrints(plan, officeArt(props.company))
      .then((prints) => {
        if (!prints) return
        if (!active) return disposeScene(prints)
        scene.add(prints)
        refresh()
      })
      .catch(() => {
        if (active) props.onError('Office art is unavailable. Your office remains usable.')
      })
    await Promise.all(
      [...places.entries()].map(async ([name, entries]) => {
        // Optional furnishings must never prevent the working office from loading.
        const root = await loadModel(name).catch((error) => {
          if (name === 'planter') return loadModel('plant')
          if (name === 'open' || name === 'walled') return
          throw error
        })
        if (!root) return
        if (!active) {
          disposeScene(root)
          return
        }
        const head = root.getObjectByName('Head')
        if (head instanceof T.Mesh) heads.set(name, head)
        batchGeometry(scene, root, entries, batches)
        refresh()
      }),
    )
    assembled = true
    await visitorsReady()
    // Decode private models one at a time to keep peak memory bounded.
    for (const imported of personal.values()) {
      const { uri, station } = imported
      if (!active) break
      try {
        const actor = await personalModel(uri)
        if (!active) {
          disposeScene(actor)
          break
        }
        const parent = new T.Group()
        parent.position.set(station.x, 0, station.z)
        parent.rotation.y = station.yaw
        imported.model = parent
        parent.add(actor)
        scene.add(parent)
        refresh()
      } catch {
        if (!active) break
        failed = true
      }
    }
    if (failed)
      props.onError('An imported character could not be displayed. The desk and work remain available.')
  }
  const frustum = new T.Frustum()
  const matrix = new T.Matrix4()
  const moved = new T.Matrix4()
  const guest = new T.Sphere(new T.Vector3(), 1.1)
  function cull(camera: T.PerspectiveCamera, time: number) {
    const motion = drawVisitors
      ? positions(journey, time)
      : { actors: new Map<string, Actor>(), active: false, wake: undefined }
    if (!wake && !motion.active && motion.wake !== undefined) {
      wake = window.setTimeout(() => {
        wake = 0
        refresh()
      }, motion.wake)
    }
    for (const [id, imported] of personal) {
      if (imported.model) imported.model.visible = !motion.actors.has(id)
    }
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    for (const { mesh, far, items, local } of batches) {
      mesh.count = far.count = 0
      for (const item of items) {
        const at = item.seated && motion.actors.get(item.seated)
        let { matrix, sphere } = item
        if (at) {
          if (!at.seated) continue
          // The desk GLB's hips are 39.5cm behind its origin. Centre them on the chair.
          matrix = moved
            .makeRotationY(at.yaw)
            .setPosition(at.x + 0.395 * Math.sin(at.yaw), 0, at.z + 0.395 * Math.cos(at.yaw))
            .multiply(local)
          guest.center.set(at.x, 0.8, at.z)
          sphere = guest
        } else if (item.seated && personal.has(item.seated)) continue
        if (!frustum.intersectsSphere(sphere)) continue
        const target = sphere.center.distanceToSquared(camera.position) > 20.25 ? far : mesh
        target.setMatrixAt(target.count, matrix)
        target.setColorAt(target.count, item.color)
        target.count++
      }
      for (const target of [mesh, far]) {
        target.visible = target.count > 0
        if (!target.visible) continue
        target.instanceMatrix.needsUpdate = true
        if (target.instanceColor) target.instanceColor.needsUpdate = true
      }
    }
    drawVisitors?.(motion.actors, frustum, camera.position)
    return motion
  }
  return {
    setup,
    cull,
    updateMovement,
    roomFor: (id: string) =>
      journey.trips?.find(
        (t) =>
          t.start <= performance.now() &&
          performance.now() < t.leave &&
          t.tracks.some((track) => track.id === id),
      )?.room,
    destroy: () => {
      active = false
      clearTimeout(wake)
      disposeScene(scene)
    },
  }
}
