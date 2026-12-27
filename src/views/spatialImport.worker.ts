import { Box3, LoadingManager, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { z } from 'zod'
import type { Avatar } from './spatialAvatar'

const index = z.int().nonnegative()
const gltf = z.object({
  asset: z.object({ version: z.literal('2.0') }),
  scenes: z.array(z.object({ nodes: z.array(index).max(512) })).length(1),
  nodes: z.array(z.object({ children: z.array(index).max(512).optional(), mesh: index.optional() })).max(512),
  meshes: z
    .array(
      z.object({
        primitives: z
          .array(
            z.object({
              indices: index.optional(),
              attributes: z.object({ POSITION: index }),
              targets: z.array(z.unknown()).max(16).optional(),
            }),
          )
          .max(64),
      }),
    )
    .min(1)
    .max(128),
  buffers: z.array(z.object({ byteLength: index })).length(1),
  bufferViews: z
    .array(z.object({ buffer: z.literal(0), byteOffset: index.default(0), byteLength: index }))
    .max(2048),
  accessors: z
    .array(z.object({ count: index.max(500000), bufferView: index, sparse: z.never().optional() }))
    .max(2048),
  images: z
    .array(z.object({ mimeType: z.enum(['image/png', 'image/jpeg']), bufferView: index }))
    .max(8)
    .default([]),
  textures: z.array(z.unknown()).max(16).optional(),
  materials: z.array(z.unknown()).max(64).optional(),
  skins: z
    .array(z.object({ joints: z.array(index).min(1).max(256) }))
    .max(8)
    .default([]),
  animations: z
    .array(z.object({ channels: z.array(z.unknown()).max(256) }))
    .max(32)
    .optional(),
})

function check(ok: unknown, reason = 'Malformed GLB.'): asserts ok {
  if (!ok) throw Error(reason)
}

function imagePixels(bytes: DataView, mime: string) {
  if (mime === 'image/png') {
    check(bytes.getUint32(0) === 0x89504e47 && bytes.getUint32(12) === 0x49484452)
    return bytes.getUint32(16) * bytes.getUint32(20)
  }
  check(bytes.getUint16(0) === 0xffd8)
  let pos = 2
  while (pos < bytes.byteLength - 8) {
    const marker = bytes.getUint16(pos)
    if (marker === 0xffc0 || marker === 0xffc2) return bytes.getUint16(pos + 5) * bytes.getUint16(pos + 7)
    const length = bytes.getUint16(pos + 2)
    check(length >= 2)
    pos += 2 + length
  }
  throw Error('Unsupported JPEG.')
}

const supported = new Set([
  'KHR_materials_specular',
  'KHR_materials_ior',
  'KHR_materials_unlit',
  'KHR_mesh_quantization',
  'KHR_texture_transform',
])
function safeProperties(key: string, value: unknown) {
  check(
    !['uri', '__proto__', 'constructor', 'prototype', 'cameras', 'scripts'].includes(key),
    'Choose a self-contained avatar with no URLs, scripts or cameras.',
  )
  if (key === 'extensions' && value && typeof value === 'object') {
    check(
      Object.keys(value).every((k) => supported.has(k)),
      'Export without compression, lights or custom extensions.',
    )
  }
  if (typeof value === 'number') check(Number.isFinite(value))
  return value
}

async function inspect(uri: string): Promise<Avatar> {
  const raw = atob(uri.slice(uri.indexOf(',') + 1))
  check(raw.length <= 8 * 1024 * 1024, 'Avatar exceeds 8 MiB.')
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0)).buffer
  const view = new DataView(bytes)
  const read = (at: number) => view.getUint32(at, true)
  check(
    read(0) === 0x46546c67 && read(4) === 2 && read(8) === bytes.byteLength && read(16) === 0x4e4f534a,
    'Expected a GLB 2.0 file.',
  )
  const length = read(12)
  check(length <= 1024 * 1024 && !(length % 4))
  const bin = 28 + length
  check(read(bin - 4) === 0x004e4942 && bin + read(bin - 8) === bytes.byteLength)
  const json = new TextDecoder().decode(new Uint8Array(bytes, 20, length))
  const model = gltf.parse(JSON.parse(json, safeProperties))
  const limit = model.buffers[0].byteLength
  check(limit <= bytes.byteLength - bin)
  for (const part of model.bufferViews) check(part.byteOffset + part.byteLength <= limit)
  let pixels = 0
  for (const image of model.images) {
    const part = model.bufferViews[image.bufferView]
    pixels += imagePixels(new DataView(bytes, bin + part.byteOffset, part.byteLength), image.mimeType)
  }
  check(pixels <= 4194304, 'Textures exceed four megapixels.')
  const visited = new Set<number>()
  let vertices = 0
  let draws = 0
  function visit(i: number) {
    check(!visited.has(i), 'Expected a single tree of avatar parts.')
    visited.add(i)
    const node = model.nodes[i]
    if (node.mesh !== undefined) {
      for (const part of model.meshes[node.mesh].primitives) {
        draws++
        vertices += model.accessors[part.attributes.POSITION].count
      }
    }
    node.children?.forEach(visit)
  }
  model.scenes[0].nodes.forEach(visit)
  check(
    vertices > 0 && vertices <= 120000 && draws <= 96,
    'Limit avatars to 120,000 vertices and 96 primitives.',
  )
  for (const skin of model.skins) check(skin.joints.every((i) => visited.has(i)))
  const manager = new LoadingManager().setURLModifier((url) => {
    check(url.startsWith('blob:'), 'External resources are disabled.')
    return url
  })
  const parsed = await new GLTFLoader(manager).parseAsync(bytes, '')
  const size = new Box3().setFromObject(parsed.scene, true).getSize(new Vector3())
  check(
    [size.x, size.y, size.z].every(Number.isFinite) && size.y > 0 && size.y < 100000,
    'Cannot determine avatar height.',
  )
  parsed.scene.traverse((node) => {
    if (node instanceof Mesh) {
      const attr = node.geometry.getAttribute('position')
      const indices = node.geometry.index
      if (indices) for (let i = 0; i < indices.count; i++) check(indices.getX(i) < attr.count)
      for (const material of [node.material].flat()) material.dispose()
      node.geometry.dispose()
    }
  })
  return { bytes, clips: parsed.animations.map((c) => c.name), width: size.x, height: size.y, depth: size.z }
}

self.onmessage = async (event: MessageEvent<string>) => {
  try {
    const model = await inspect(event.data)
    self.postMessage({ model }, { transfer: [model.bytes] })
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error && !(error instanceof z.ZodError) && error.message.length < 100
          ? error.message
          : 'Invalid avatar. Export a single, self-contained GLB 2.0 scene.',
    })
  }
}
