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

test('Mouse look needs a gesture, uses both relative axes and opens commands once on native unlock', async () => {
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
  await Promise.resolve()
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

test('Safari locks on a room click for unlimited rotation, never just from closing a menu', () => {
  const surface = new Surface()
  Object.assign(surface.ownerDocument, {
    defaultView: { navigator: { userAgent: 'AppleWebKit/605.1.15 Version/27.2 Safari/605.1.15' } },
  })
  Object.assign(surface, { clientWidth: 1000 })
  let requests = 0
  surface.requestPointerLock = () => {
    requests++
    surface.lock()
  }
  const { control, turns, unlocks, dispose } = bind(surface)
  control.capture(true)
  assert(!control.active())
  assert.equal(requests, 0)
  control.capture()
  assert.equal(surface.ownerDocument.pointerLockElement, surface)
  for (let i = 0; i < 32; i++)
    surface.dispatchEvent(
      Object.assign(new Event('mousemove'), { offsetX: 999, movementX: 100, movementY: 0 }),
    )
  assert.equal(
    turns.reduce((yaw, [dx]) => yaw + dx, 0),
    3200,
  )
  assert.equal(control.edgeTurn(), 0)
  assert(control.escape())
  control.capture(true)
  assert.equal(requests, 1)
  assert.equal(unlocks(), 1)
  dispose()
})

test('Unlocked edge turning stops on inward movement, leaving the canvas and Escape', () => {
  const surface = new Surface()
  Object.assign(surface, { clientWidth: 1000 })
  const { control, dispose } = bind(surface)
  const move = (offsetX: number, movementX: number) =>
    surface.dispatchEvent(Object.assign(new Event('mousemove'), { offsetX, movementX, movementY: 0 }))
  control.capture()
  move(999, 8)
  assert(control.edgeTurn() > 0.9)
  move(997, -2)
  assert.equal(control.edgeTurn(), 0)
  move(2, -8)
  assert(control.edgeTurn() < -0.9)
  surface.dispatchEvent(new Event('mouseleave'))
  assert.equal(control.edgeTurn(), 0)
  move(998, 6)
  control.escape()
  assert.equal(control.edgeTurn(), 0)
  dispose()
})

test('Refreshing the scene preserves an active lock until the canvas actually closes', async () => {
  const surface = new Surface()
  surface.requestPointerLock = () => surface.lock()
  const first = bind(surface)
  first.control.capture()
  first.dispose()
  const next = bind(surface)
  await Promise.resolve()
  assert.equal(surface.ownerDocument.pointerLockElement, surface)
  surface.move(90, 7)
  assert.deepEqual(next.turns, [[90, 7]])
  assert.deepEqual(first.turns, [])
  next.dispose()
  await Promise.resolve()
  assert.equal(surface.ownerDocument.pointerLockElement, null)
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
