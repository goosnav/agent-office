import * as T from 'three'
import type { Art, ArtCollection } from '../core/art'
import { paintArt } from './artCanvas'
import type { Plan } from './spatialPlan'

type Frame = { x: number; y: number; z: number; yaw: number; width: number; print?: number; art?: Art }
type Cell = { left: number; top: number; width: number; height: number }

// Wall frames straddle the join between neighbouring rooms, clear of the lintels.
function sharedFrames(plan: Plan, art: Art[]) {
  const frames: Frame[] = []
  if (plan.decor.prints === 'off') return frames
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
      const print = palette[(wing + (i - 1) / 2) % 4]
      frames.push({ x, y: 1.86, z, yaw, width, print })
    }
  }
  if (art.length) {
    // The 32-seat plan has two flanking prints. Move the first to the unused
    // central join while a contribution is up. The other plans already have one.
    const centre = frames.findIndex((f) => f.yaw === 0 && Math.abs(f.x) < 0.01)
    if (centre > 0) frames.unshift(...frames.splice(centre, 1))
    if (centre < 0 && frames[0]?.yaw === 0) frames[0].x = 0
    for (const [i, frame] of frames.entries()) frame.art = art[i]
  }
  return frames
}

function framesFor(plan: Plan, collection: ArtCollection) {
  const frames = sharedFrames(plan, collection.walls)
  for (const desk of plan.stations) {
    const art = collection.desks.get(desk.id)
    if (!art) continue
    const dx = Math.sin(desk.yaw)
    const dz = Math.cos(desk.yaw)
    const mount = (along: number, y: number, depth: number, width: number, yaw = desk.yaw) => {
      const x = desk.x + dz * along + dx * depth
      const z = desk.z - dx * along + dz * depth
      frames.push({ x, y, z, yaw, width, art })
    }
    // Clear the employee's shoulder and the metal channels. The low divider
    // presents the same drawing to the rear aisle without a second texture.
    if (desk.partition === 'walled') mount(0.455, 1.245, -0.706, 0.43)
    else if (desk.partition === 'open') {
      mount(0.5, 0.815, -0.706, 0.37)
      mount(0, 0.638, -0.752, 0.46, desk.yaw + Math.PI)
    } else if (desk.id === 'R01') {
      mount(-0.2, 1.85, plan.inner + 0.086 - desk.z, 0.88)
    } else {
      // A private office has a window behind its chair. Use the strip beside it.
      mount(1.89, 1.85, -1.36, 0.86)
    }
  }
  return frames
}

async function stockPrints(ctx: CanvasRenderingContext2D) {
  try {
    const sheets = new Image()
    sheets.src = `${import.meta.env.BASE_URL}models/ao-prints.svg`
    await sheets.decode()
    ctx.drawImage(sheets, 0, 0, 1024, 768)
    return true
  } catch {
    return false
  }
}

// Four original prints occupy 1024 × 768. Up to 64 personal and 11 shared
// pictures fit below them in eleven rows of seven. Only populated rows allocate.
export async function officePrints(plan: Plan, collection: ArtCollection): Promise<T.Mesh | undefined> {
  const frames = framesFor(plan, collection)
  if (!frames.length) return
  const art = new Set<Art>()
  for (const frame of frames) if (frame.art) art.add(frame.art)
  const offset = plan.decor.prints === 'on' ? 768 : 0
  const canvas = document.createElement('canvas')
  canvas.width = offset ? 1024 : Math.min(7, art.size) * 144
  canvas.height = offset + Math.ceil(art.size / 7) * 108
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const stock = offset && (await stockPrints(ctx))
  const cells = new Map<Art, Cell>()
  for (const picture of art) {
    const left = (cells.size % 7) * 144
    const top = offset + Math.floor(cells.size / 7) * 108
    ctx.fillStyle = '#493c36'
    ctx.fillRect(left, top, 144, 108)
    ctx.fillStyle = '#fff6e6'
    ctx.fillRect(left + 5, top + 5, 134, 98)
    ctx.save()
    ctx.translate(left + 12, top + 9)
    const ok = await paintArt(ctx, picture)
    ctx.restore()
    if (ok) cells.set(picture, { left, top, width: 144, height: 108 })
  }
  const vertices: number[] = []
  const uv: number[] = []
  const triangles: number[] = []
  for (const { x, y, z, width, yaw, print, art } of frames) {
    let cell = art && cells.get(art)
    if (!cell && stock && print !== undefined) {
      cell = { left: (print % 2) * 512, top: Math.floor(print / 2) * 384, width: 512, height: 384 }
    }
    if (!cell) continue
    const first = vertices.length / 3
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const across = width * (u - 0.5)
      vertices.push(x + Math.cos(yaw) * across, y + (v - 0.5) * width * 0.75, z - Math.sin(yaw) * across)
      // Inset by two texels on each edge to keep the neighbouring mat out.
      uv.push(
        (cell.left + 2 + u * (cell.width - 4)) / canvas.width,
        1 - (cell.top + 2 + (1 - v) * (cell.height - 4)) / canvas.height,
      )
    }
    triangles.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }
  if (!vertices.length) return
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles)
  const atlas = new T.CanvasTexture(canvas)
  atlas.colorSpace = T.SRGBColorSpace
  return new T.Mesh(geometry, new T.MeshBasicMaterial({ map: atlas }))
}
