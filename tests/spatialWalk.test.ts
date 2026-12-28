import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mouseLook } from '../src/views/spatialWalk'

// Exercise the browser event sequence separately from the WebGL renderer.
class Surface extends EventTarget {
  isConnected = true
  ownerDocument = Object.assign(new EventTarget(), {
    hidden: false,
    activeElement: null as EventTarget | null,
    pointerLockElement: null as EventTarget | null,
    exitPointerLock: () => {
      this.ownerDocument.pointerLockElement = null
      this.ownerDocument.dispatchEvent(new Event('pointerlockchange'))
    },
  })
  focus() {
    this.ownerDocument.activeElement = this
  }
  requestPointerLock?: () => Promise<void> | void
  lock() {
    this.ownerDocument.pointerLockElement = this
    this.ownerDocument.dispatchEvent(new Event('pointerlockchange'))
  }
  move(x: number, y: number) {
    this.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: x, movementY: y }))
  }
}

function bind(surface: Surface) {
  const events = new AbortController()
  const turns: number[][] = []
  let unlocks = 0
  const control = mouseLook(
    surface as unknown as HTMLCanvasElement,
    events.signal,
    (dx, dy) => turns.push([dx, dy]),
    () => unlocks++,
  )
  return { control, turns, unlocks: () => unlocks, dispose: () => events.abort() }
}

test('Mouse look needs a gesture, uses both relative axes and opens commands once on native unlock', () => {
  const surface = new Surface()
  surface.requestPointerLock = () => surface.lock()
  const { control, turns, unlocks, dispose } = bind(surface)
  const doc = surface.ownerDocument
  surface.move(10, 20)
  assert(!control.escape())
  control.capture()
  assert.equal(doc.activeElement, surface)
  surface.move(15, -4)
  surface.move(0, 0)
  surface.move(-9, 7)
  doc.exitPointerLock()
  doc.dispatchEvent(new Event('pointerlockchange'))
  assert(!control.active())
  surface.move(2, 6)
  assert.deepEqual(turns, [
    [15, -4],
    [-9, 7],
  ])
  assert.equal(unlocks(), 1)
  control.capture()
  assert(control.escape())
  assert.equal(unlocks(), 2)
  control.capture()
  control.release()
  assert.equal(doc.pointerLockElement, null)
  control.capture()
  dispose()
  assert.equal(doc.pointerLockElement, null)
  assert.equal(unlocks(), 2)
})

test('Unsupported or temporarily denied lock preserves focused free look, Escape and retry', async () => {
  const surface = new Surface()
  const { control, turns, unlocks, dispose } = bind(surface)
  control.capture()
  surface.move(1, -1)
  assert(control.escape())
  surface.requestPointerLock = () => Promise.reject(new Error('Browser cooldown'))
  control.capture()
  await Promise.resolve()
  surface.move(-2, 3)
  surface.ownerDocument.activeElement = null
  surface.move(90, 90)
  surface.requestPointerLock = () => surface.lock()
  control.capture()
  assert.equal(surface.ownerDocument.pointerLockElement, surface)
  surface.ownerDocument.hidden = true
  surface.move(40, 40)
  dispose()
  assert.deepEqual(turns, [
    [1, -1],
    [-2, 3],
  ])
  assert.equal(unlocks(), 1)
})

test('Safari looks on mouse movement and reopens commands without asking to hide the pointer', () => {
  const surface = new Surface()
  Object.assign(surface.ownerDocument, {
    defaultView: { navigator: { userAgent: 'AppleWebKit/605.1.15 Version/27.2 Safari/605.1.15' } },
  })
  Object.assign(surface, { clientWidth: 1000 })
  let requests = 0
  surface.requestPointerLock = () => {
    requests++
  }
  const { control, turns, unlocks, dispose } = bind(surface)
  const move = (offsetX: number, movementX: number) =>
    surface.dispatchEvent(Object.assign(new Event('mousemove'), { offsetX, movementX, movementY: -3 }))
  control.capture()
  move(500, 10)
  assert(control.escape())
  move(500, 5)
  control.capture()
  move(999, 10)
  move(989, -10)
  assert(control.escape())
  assert.equal(requests, 0)
  assert.equal(unlocks(), 2)
  assert.deepEqual(turns, [
    [10, -3],
    [30, -3],
    [-10, -3],
  ])
  dispose()
})

test('A pending lock cannot steal the pointer from a popup or release a rebuilt scene', async () => {
  const surface = new Surface()
  const pending = Promise.withResolvers<void>()
  surface.requestPointerLock = () => pending.promise
  const old = bind(surface)
  old.control.capture()
  old.control.release()
  surface.lock()
  assert.equal(surface.ownerDocument.pointerLockElement, null)
  old.control.capture()
  old.dispose()
  const next = bind(surface)
  surface.requestPointerLock = () => surface.lock()
  next.control.capture()
  pending.resolve()
  await pending.promise
  assert.equal(surface.ownerDocument.pointerLockElement, surface)
  surface.move(4, -2)
  assert.deepEqual(old.turns, [])
  assert.deepEqual(next.turns, [[4, -2]])
  assert.equal(old.unlocks() + next.unlocks(), 0)
  next.dispose()
})
