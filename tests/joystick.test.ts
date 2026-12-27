import assert from 'node:assert/strict'
import test from 'node:test'
import { deflection } from '../src/views/spatialJoystick'

test('thumb travel has a dead zone, proportional speed and a circular cap', () => {
  for (const [x, y, radius] of [
    [0, 0, 0],
    [3, -2, 32],
    [0, 6, 50],
  ]) {
    assert.deepEqual(deflection(x, y, radius), { right: 0, forward: 0 })
  }
  assert(Math.abs(deflection(0, -28, 50).forward - 0.5) < 1e-9)
  assert.deepEqual(deflection(-300, 400, 50), { right: -0.6, forward: -0.8 })
  const diagonal = deflection(90, -90, 30)
  assert(Math.abs(Math.hypot(diagonal.right, diagonal.forward) - 1) < 1e-9)
  assert.equal(diagonal.right, diagonal.forward)
})
