import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import type { Employee } from '../core/types'
import { character, costume, disposeScene, lighting, loadModel, personalModel } from './spatialModels'

// A large roster of imported sprites should never launch dozens of workers at once.
let overheadQueue = Promise.resolve()
/** A single frame, also used as the imported character's overhead sprite. */
export function AvatarPreview({ employee, overhead = false }: { employee: Employee; overhead?: boolean }) {
  const [failed, setFailed] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { color, avatar, name } = employee
  const style = character(employee)
  useEffect(() => {
    let active = true
    setFailed(false)
    async function draw() {
      if (!active) return
      const actor = avatar ? await personalModel(avatar) : costume(await loadModel(style), color)
      const scene = new T.Scene()
      scene.add(actor)
      let renderer: T.WebGLRenderer | undefined
      try {
        if (!canvas.current || !active) return
        const width = overhead ? 96 : 520
        const height = overhead ? 96 : 264
        const surface = document.createElement('canvas')
        renderer = new T.WebGLRenderer({ canvas: surface, antialias: true, alpha: true })
        renderer.setSize(width, height, false)
        lighting(scene)
        const center = new T.Vector3(0, 1.09, -0.26)
        let radius = overhead ? 0.58 : 0.408
        if (avatar) {
          const bounds = new T.Box3().setFromObject(actor, true)
          const size = bounds.getSize(new T.Vector3())
          bounds.getCenter(center)
          radius = Math.max(size.y, size.x, size.z) * 0.59
        }
        const span = (radius * width) / height
        const camera = new T.OrthographicCamera(-span, span, radius, -radius, 0.01, 24)
        camera.position.copy(center).add(overhead ? new T.Vector3(0, 5, 1) : new T.Vector3(-2.8, 0.95, 4.2))
        camera.lookAt(center)
        renderer.render(scene, camera)
        canvas.current.width = width
        canvas.current.height = height
        canvas.current.getContext('2d')?.drawImage(surface, 0, 0)
      } finally {
        disposeScene(scene)
        renderer?.dispose()
        renderer?.forceContextLoss()
      }
    }
    const capture = () =>
      draw().catch(() => {
        if (active) setFailed(true)
      })
    if (overhead) overheadQueue = overheadQueue.then(capture)
    else void capture()
    return () => {
      active = false
    }
  }, [style, avatar, color, overhead])
  if (failed && overhead) return null
  if (failed)
    return (
      <span style={{ borderLeft: `12px solid ${color}`, paddingInline: 5 }}>
        {name} · Portrait unavailable
      </span>
    )
  return (
    <canvas
      ref={canvas}
      aria-label={`${name} portrait`}
      style={{
        width: '100%',
        display: 'block',
        aspectRatio: overhead ? '1' : '260 / 132',
        background: overhead ? 'transparent' : 'linear-gradient(154deg, #e1f1f4, #f8efdb 80%)',
      }}
    />
  )
}
export default AvatarPreview
