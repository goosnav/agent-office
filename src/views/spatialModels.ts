import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Employee } from '../core/types'
import { hashFace } from './spatialArt'
import { validateAvatar } from './spatialAvatar'

export const models = [
  'employee',
  'glasses',
  'beady',
  'desk',
  'standing',
  'walk',
  'table',
  'rack',
  'board',
  'plant',
  'planter',
  'open',
  'walled',
  'shelf',
] as const
export type Model = (typeof models)[number]

export function lighting(scene: T.Scene) {
  const key = new T.DirectionalLight(0xffefd2, 2.2)
  key.position.set(-3, 7, 5)
  const rim = new T.DirectionalLight(0xdbebff, 1)
  rim.position.set(4, 2, -5)
  scene.add(key, rim, new T.HemisphereLight(0xfff9ef, 0xc7c0b7, 1.9))
}

// Cache only the built-in binaries. A scene owns and releases its decoded GPU resources.
const cache = new Map<Model, Promise<ArrayBuffer>>()
export async function loadModel(name: Model) {
  let bytes = cache.get(name)
  if (!bytes) {
    bytes = fetch(`${import.meta.env.BASE_URL}models/ao-${name}.glb`).then((r) => {
      if (!r.ok) throw Error('Missing office model.')
      return r.arrayBuffer()
    })
    cache.set(name, bytes)
  }
  try {
    return (await new GLTFLoader().parseAsync(await bytes, '')).scene
  } catch (error) {
    cache.delete(name)
    throw error
  }
}

export function character(employee: Employee) {
  return models[hashFace(employee.id)]
}

export function costume(model: T.Group, color: string) {
  model.traverse((node) => {
    if (node instanceof T.Mesh && node.material.name === 'Shirt') {
      node.material = node.material.clone()
      node.material.color.set(color)
    }
  })
  return model
}

/** Local imports use a standing desk. No arbitrary clips or root motion run on import. */
export async function personalModel(uri: string) {
  const { bytes, width, height, depth } = await validateAvatar(uri)
  const local = new T.LoadingManager().setURLModifier((url) => {
    if (!url.startsWith('blob:')) throw Error('External resources are disabled.')
    return url
  })
  const object = (await new GLTFLoader(local).parseAsync(bytes, '')).scene
  const bounds = new T.Box3().setFromObject(object, true)
  const center = bounds.getCenter(new T.Vector3())
  const scale = Math.min(1.83 / height, 1.36 / width, 0.74 / depth)
  object.scale.multiplyScalar(scale)
  object.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale - 0.4)
  return object
}

export function disposeScene(root: T.Object3D) {
  const materials = new Set<T.Material>()
  const geometries = new Set<T.BufferGeometry>()
  root.traverse((node) => {
    if (node instanceof T.Mesh || node instanceof T.Line) {
      if (node instanceof T.InstancedMesh) node.dispose()
      if (node instanceof T.SkinnedMesh) node.skeleton.dispose()
      geometries.add(node.geometry)
      for (const material of [node.material].flat()) materials.add(material)
    }
  })
  for (const m of materials) {
    for (const item of Object.values(m)) {
      if (item instanceof T.Texture) {
        item.dispose()
        item.image?.close?.()
      }
    }
    m.dispose()
  }
  for (const g of geometries) g.dispose()
}
