// The thumb can travel to the rim. Reserve a small dead zone for resting
// fingers, then ramp up to the same speed limit as walking with the keyboard.
export function deflection(x: number, y: number, radius: number) {
  const distance = Math.hypot(x, y)
  if (radius <= 0 || distance <= radius * 0.12) return { right: 0, forward: 0 }
  const speed = Math.min(1, (distance / radius - 0.12) / 0.88)
  return { right: (speed * x) / distance, forward: (-speed * y) / distance }
}

export function joystick(
  base: HTMLElement,
  signal: AbortSignal,
  move: (right: number, forward: number) => void,
) {
  let pad: { id: number; x: number; y: number; radius: number } | undefined
  function steer(e: PointerEvent) {
    if (!pad || pad.id !== e.pointerId) return
    const { right, forward } = deflection(e.clientX - pad.x, e.clientY - pad.y, pad.radius)
    base.style.setProperty('--thumb-x', `${right * pad.radius}px`)
    base.style.setProperty('--thumb-y', `${-forward * pad.radius}px`)
    move(right, forward)
  }
  function clear() {
    if (!pad) return
    const { id } = pad
    pad = undefined
    if (base.hasPointerCapture(id)) base.releasePointerCapture(id)
    base.removeAttribute('data-held')
    base.style.removeProperty('--thumb-x')
    base.style.removeProperty('--thumb-y')
    move(0, 0)
  }
  function release(e: PointerEvent) {
    if (pad?.id === e.pointerId) clear()
  }
  base.addEventListener(
    'pointerdown',
    (e) => {
      if (pad || e.button !== 0) return
      e.preventDefault()
      const box = base.getBoundingClientRect()
      base.setPointerCapture(e.pointerId)
      pad = {
        id: e.pointerId,
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
        radius: box.width * 0.3,
      }
      base.dataset.held = ''
      steer(e)
    },
    { signal },
  )
  base.addEventListener('pointermove', steer, { signal })
  for (const type of ['lostpointercapture', 'pointercancel', 'pointerup'] as const)
    base.addEventListener(type, release, { signal })
  base.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  window.addEventListener('resize', clear, { signal })
  return clear
}
