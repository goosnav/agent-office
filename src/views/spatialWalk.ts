import * as T from 'three'
import { seats } from '../core/seats'
import { joystick } from './spatialJoystick'
import { lighting } from './spatialModels'
import {
  canStand,
  entrance,
  occupiesDesk,
  type Plan,
  type Point,
  type Rect,
  readCamera,
  route,
  saveCamera,
  type ViewProps,
  visitDesk,
  visitFixture,
} from './spatialPlan'
import { world } from './spatialWorld'

type Pose = { x: number; z: number; yaw: number; pitch: number }
type Target = { bounds: T.Box3; name: string; employee?: string; section?: string; room?: string }
type Hud = { label: string; ready: boolean; walking: boolean }
export const lookKeys = { left: 'q', right: 'r', up: 'PageUp', down: 'PageDown' }
export type Keys = typeof lookKeys
export type Controls = {
  go: (destination: string) => void
  movement: () => void
  destination: () => string | undefined
  stop: () => void
  capture: (returning?: boolean) => void
  release: () => void
  visit: (id: string) => void
  interact: () => void
  dispose: () => void
}

// A scene rebuild can reuse the same canvas while a previous lock request settles.
const owners = new WeakMap<HTMLCanvasElement, AbortSignal>()
export function mouseLook(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  turn: (dx: number, dy: number) => void,
  onUnlock: () => void,
) {
  const doc = canvas.ownerDocument
  // Safari displays its pointer-lock banner on every acquisition. Only ask
  // there when the user explicitly clicks the room, never on closing a menu.
  const safari = /\bVersion\/\S+.*\bSafari\//.test(doc.defaultView?.navigator.userAgent ?? '')
  owners.set(canvas, signal)
  const owns = () => doc.pointerLockElement === canvas
  let engaged = owns()
  let locked = engaged
  let pending = false
  let edge = 0
  function release() {
    edge = 0
    engaged = locked = false
    if (owners.get(canvas) === signal && owns()) doc.exitPointerLock()
  }
  function changed() {
    if (owners.get(canvas) !== signal) return
    if (owns()) {
      edge = 0
      pending = false
      if (engaged) locked = true
      else doc.exitPointerLock()
    } else if (locked) {
      engaged = locked = false
      onUnlock()
    }
  }
  function denied() {
    // Keep canvas-relative motion available during the browser's Escape cooldown.
    pending = false
  }
  function capture(returning = false) {
    if (signal.aborted || doc.hidden || !canvas.isConnected || (returning && safari)) return
    canvas.focus({ preventScroll: true })
    engaged = true
    if (owns()) locked = true
    else if (!pending && canvas.requestPointerLock) {
      pending = true
      try {
        // Older browsers signal the result exclusively through document events.
        canvas.requestPointerLock()?.then(changed, denied)
      } catch {
        denied()
      }
    }
  }
  function escapeLook() {
    if (!engaged) return false
    if (owns()) {
      locked = true
      doc.exitPointerLock()
    } else {
      release()
      onUnlock()
    }
    return true
  }
  doc.addEventListener('pointerlockchange', changed, { signal })
  doc.addEventListener('pointerlockerror', denied, { signal })
  canvas.addEventListener(
    'mousemove',
    (e) => {
      if (!engaged || doc.activeElement !== canvas || doc.hidden) return
      // A denied lock cannot confine the system cursor. Keep turning while
      // resting just inside a side edge until the mouse returns or leaves.
      if (!owns() && e.movementX) {
        const width = canvas.clientWidth
        const band = Math.min(48, width * 0.08)
        const margin = e.movementX > 0 ? width - e.offsetX : e.offsetX
        edge = margin >= 0 && margin < band ? Math.sign(e.movementX) * (1 - margin / band) : 0
      }
      if (e.movementX || e.movementY) turn(e.movementX, e.movementY)
    },
    { signal },
  )
  canvas.addEventListener(
    'mouseleave',
    () => {
      edge = 0
    },
    { signal },
  )
  function edgeTurn() {
    return engaged && !owns() && !doc.hidden && doc.activeElement === canvas ? edge : 0
  }
  signal.addEventListener(
    'abort',
    () => {
      // Desk updates rebuild the scene on the same canvas. Give the next
      // binding a chance to inherit the lock without another user gesture.
      if (owns() && canvas.isConnected) queueMicrotask(release)
      else release()
    },
    { once: true },
  )
  return { active: () => engaged, capture, release, escape: escapeLook, edgeTurn }
}

function colliders(plan: Plan, props: ViewProps) {
  const bounds = (r: Rect, h: number) =>
    new T.Box3(new T.Vector3(r.x - r.w / 2, 0, r.z - r.d / 2), new T.Vector3(r.x + r.w / 2, h, r.z + r.d / 2))
  const items: Target[] = plan.walls.map((r) => ({ bounds: bounds(r, 3.4), name: '' }))
  const lookup = new Map(seats(props.company.positions).map((s) => [s.id, s.label]))
  for (const s of plan.stations) {
    const person = props.company.employees.find((e) => occupiesDesk(e) && e.station === s.id)
    const label = lookup.get(s.id)
    items.push({
      bounds: bounds(
        { ...s, w: 1.5, d: 1.5 },
        person?.avatar ? 1.88 : s.partition === 'walled' ? 1.55 : person ? 1.45 : 1.2,
      ),
      name: person ? `${label} · ${person.name}` : s.id === 'R01' ? 'Reception' : `${label} · Hire`,
      employee: person?.id,
      section: s.id === 'R01' ? 'cases' : `hire:${s.id}`,
    })
  }
  for (const f of plan.fixtures)
    items.push({
      bounds: bounds(
        f,
        f.kit === 'table' ? 1.1 : f.kit === 'planter' ? 1.54 : f.kit === 'plant' ? 1.04 : 1.96,
      ),
      name: f.name,
      section: f.section,
    })
  return items
}

export function walk(
  canvas: HTMLCanvasElement,
  stick: HTMLElement,
  plan: Plan,
  getProps: () => ViewProps,
  hud: (data: Hud) => void,
  fail: (message: string) => void,
  preferences: () => { keys: Keys; sound: boolean },
  onUnlock?: () => void,
): Controls {
  const props = getProps()
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(67, 1, 0.04, 64)
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'low-power',
    alpha: false,
  })
  renderer.setPixelRatio(1)
  scene.background = new T.Color('#dadac9')
  scene.fog = new T.FogExp2(0xe0d5c1, 0.029)
  lighting(scene)
  const targets = colliders(plan, props)
  const fixed = targets.length
  const staff = props.company.employees.filter(occupiesDesk)
  const walkers = new Map<string, Target>(
    staff.map((e) => [e.id, { name: e.name, employee: e.id, bounds: new T.Box3() }]),
  )
  const aim = new T.Vector2()
  const ray = new T.Raycaster()
  const hit = new T.Vector3()
  const highlight = new T.Box3Helper(new T.Box3(), 0xffd77d)
  highlight.visible = false
  scene.add(highlight)
  let current: Target | undefined
  let hovering = false
  let ready = false
  let active = true
  // Step up to the open doorway for announcements. Keep the normal walking position
  // independent so adjourning brings the visitor back to the same desk or aisle.
  const gathering = !!props.company.allHands
  const initial = gathering
    ? { x: 0, z: plan.inner + 1.34, yaw: 0, pitch: -0.24 }
    : { ...entrance(plan), yaw: 0, pitch: -0.14 }
  let path: Point[] = []
  let destinationName = ''
  let arrivalYaw = 0
  let arrivalPitch = 0
  const key = `ao/walk/${props.company.id}/${props.company.positions}${gathering ? '/all-hands' : ''}`
  const saved = readCamera(key, initial)
  let pose = canStand(plan, saved.x, saved.z) ? saved : initial
  let frame = 0
  let previous = performance.now()
  const held = new Set<string>()
  // Shift alone must neither cancel a route nor keep the renderer awake.
  let shift = false
  let audio: AudioContext | undefined
  const events = new AbortController()
  const { signal } = events
  let lateral = 0,
    advance = 0
  let pointer:
    | { id: number; x: number; y: number; dragged: boolean; threshold: number; sensitivity: number }
    | undefined
  const center = joystick(stick, signal, (x, y) => {
    if (!active) return
    if (x || y) {
      if (path.length) {
        path = []
        status()
      }
      if (!held.size && !lateral && !advance) previous = performance.now()
      aim.set(0, 0)
    }
    lateral = x
    advance = y
    refresh()
  })
  function releaseLook() {
    if (!pointer) return
    const id = pointer.id
    pointer = undefined
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    refresh()
  }
  function releaseInputs() {
    held.clear()
    shift = false
    center()
    releaseLook()
  }
  function turn(dx: number, dy: number, sensitivity: number) {
    aim.set(0, 0)
    pose.yaw -= dx * sensitivity
    pose.pitch = T.MathUtils.clamp(pose.pitch - dy * sensitivity, -1.28, 1.25)
    refresh()
  }
  const mouse = mouseLook(
    canvas,
    signal,
    (dx, dy) => turn(dx, dy, 0.004),
    () => {
      releaseInputs()
      onUnlock?.()
    },
  )
  function capture(returning = false) {
    if (!active) return
    releaseLook()
    hovering = false
    aim.set(0, 0)
    mouse.capture(returning)
    refresh()
  }
  // A commands popup frees the pointer without interrupting a planned walk.
  function release() {
    mouse.release()
    releaseInputs()
  }

  function status() {
    const label = current?.room ? `${current.name} · ${current.room}` : (current?.name ?? '')
    hud({ label, ready, walking: path.length > 0 })
  }
  function updateTarget() {
    ray.setFromCamera(aim, camera)
    let distance = 3.4
    let candidate: Target | undefined
    for (const t of targets) {
      if (ray.ray.intersectBox(t.bounds, hit)) {
        const d = hit.distanceTo(camera.position)
        if (d < distance) {
          candidate = t
          distance = d
        }
      }
    }
    if (!candidate?.name) candidate = undefined
    canvas.classList.toggle('fw-action', !!candidate && hovering && !pointer?.dragged)
    if (candidate === current) {
      if (current) {
        highlight.box.copy(current.bounds).expandByScalar(0.07)
        highlight.box.min.y = 0.015
        highlight.box.max.y = 0.045
      }
      return
    }
    current = candidate
    highlight.visible = !!current
    if (current) {
      highlight.box.copy(current.bounds).expandByScalar(0.07)
      highlight.box.min.y = 0.015
      highlight.box.max.y = 0.045
    }
    status()
  }

  function refresh() {
    if (active && !frame) frame = requestAnimationFrame(draw)
  }
  const building = world(scene, plan, props, refresh)
  let observer: ResizeObserver
  function draw(time: number) {
    frame = 0
    if (!active) return
    try {
      const dt = Math.max(0, Math.min(0.055, (time - previous) / 1000))
      previous = time
      const { keys } = preferences()
      const down = (a: string, b?: string) => Number(held.has(a) || (!!b && held.has(b)))
      const keyForward = down('w', 'ArrowUp') - down('s', 'ArrowDown')
      const keyRight = down('d', 'ArrowRight') - down('a', 'ArrowLeft')
      const forward = advance + keyForward
      const right = lateral + keyRight
      const edge = mouse.edgeTurn()
      pose.yaw += ((down(keys.left) - down(keys.right)) * 1.85 - edge * 2.5) * dt
      pose.pitch = T.MathUtils.clamp(pose.pitch + (down(keys.up) - down(keys.down)) * dt * 1.45, -1.28, 1.25)
      const pace = shift && (keyForward || keyRight) ? 6 : 3
      const speed = (dt * pace) / Math.max(1, Math.hypot(forward, right))
      const x = pose.x + speed * (Math.cos(pose.yaw) * right - Math.sin(pose.yaw) * forward)
      const z = pose.z - speed * (Math.sin(pose.yaw) * right + Math.cos(pose.yaw) * forward)
      if (canStand(plan, x, pose.z)) pose.x = x
      if (canStand(plan, pose.x, z)) pose.z = z
      if (path.length) {
        const next = path[0]
        const dx = next.x - pose.x,
          dz = next.z - pose.z
        const distance = Math.hypot(dx, dz)
        const direction = Math.atan2(-dx, -dz)
        pose.yaw +=
          Math.atan2(Math.sin(direction - pose.yaw), Math.cos(direction - pose.yaw)) * Math.min(1, dt * 6)
        const amount = distance > 0 ? Math.min(1, (dt * 3.25) / distance) : 1
        pose.x += amount * dx
        pose.z += amount * dz
        if (amount === 1) path.shift()
        if (!path.length) {
          pose.yaw = arrivalYaw
          pose.pitch = arrivalPitch
          status()
        }
      }
      camera.position.set(pose.x, 1.61, pose.z)
      camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
      const motion = building.cull(camera, time)
      targets.length = fixed
      for (const [id, pos] of motion.actors) {
        const actor = walkers.get(id)
        if (!actor || (pos.walking && Math.hypot(pos.x - pose.x, pos.z - pose.z) < 0.52)) continue
        if (actor.room !== pos.room) {
          actor.room = pos.room
          if (actor === current) status()
        }
        actor.bounds.min.set(pos.x - 0.32, 0, pos.z - 0.32)
        actor.bounds.max.set(pos.x + 0.32, pos.seated ? 1.4 : 1.68, pos.z + 0.32)
        targets.push(actor)
      }
      const moving = !!edge || held.size > 0 || !!lateral || !!advance || path.length > 0 || motion.active
      if (moving !== reduced) {
        reduced = moving
        sampledAt = time
        samples = 0
        resize()
      } else if (moving) {
        samples++
        if (time - sampledAt >= 1000) {
          const fps = (samples * 1000) / (time - sampledAt)
          const next =
            fps < 34
              ? Math.max(336, movingWidth - 64)
              : fps > 52
                ? Math.min(560, movingWidth + 32)
                : movingWidth
          if (next !== movingWidth) {
            movingWidth = next
            resize()
          }
          sampledAt = time
          samples = 0
        }
      }
      updateTarget()
      renderer.render(scene, camera)
      if (held.size || path.length || reduced) refresh()
    } catch {
      active = false
      release()
      fail('The 3D office stopped. 2D office and Logic remain available.')
    }
  }
  // Limit fill rate while walking on slower GPUs, without changing the map or hit tests.
  // Keep that choice through brief stops. Every stationary view gets the sharper resting frame.
  let movingWidth = 560
  let sampledAt = 0
  let samples = 0
  let reduced = false
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const ratio = reduced
      ? Math.min(1, movingWidth / w, (movingWidth * 0.68) / h)
      : Math.min(1, 960 / w, 640 / h)
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    refresh()
  }
  function location(next: Pose) {
    path = []
    pose = next
    aim.set(0, 0)
    releaseInputs()
    status()
    refresh()
  }
  function roomView(room: string) {
    if (room === 'Lobby') return { x: 0, z: plan.inner + 1.02, yaw: 0, pitch: -0.23 }
    const fixture = plan.fixtures.find((f) => f.name === room)
    if (!fixture) return
    if (fixture.kit !== 'table' && !['library', 'tools', 'connections'].includes(fixture.section ?? ''))
      return
    const clearance = fixture.kit === 'table' ? 1 : 2.1
    const view = visitFixture(fixture, clearance)
    if (canStand(plan, view.x, view.z)) return { ...view, yaw: fixture.yaw, pitch: -0.31 }
  }
  function visit(id: string) {
    const employee = staff.find((e) => e.id === id)
    if (!employee) return
    const room = building.roomFor(id)
    const view = room && roomView(room)
    if (view) {
      location(view)
      return
    }
    if (getProps().company.allHands && !employee.paused) {
      location({ ...initial })
      return
    }
    const desk = plan.stations.find((s) => s.id === employee.station)
    if (!desk) return
    location(visitDesk(plan, desk))
  }
  function stop() {
    releaseInputs()
    path = []
    status()
  }
  function go(destination: string) {
    const employee = staff.find((e) => e.station === destination)
    const away = employee && building.roomFor(employee.id)
    const desk = plan.stations.find((s) => s.id === destination)
    const fixture = plan.fixtures.find((f) => f.name === destination)
    const room = roomView(away || destination)
    if (!desk && !fixture && !room) return
    const arrival = room ?? (desk ? visitDesk(plan, desk) : undefined)
    const goal = arrival ?? (fixture ? visitFixture(fixture) : entrance(plan))
    const steps = route(plan, pose, goal)
    if (!steps.length) {
      getProps().onError('Path blocked. Try moving into the aisle first.')
      return
    }
    releaseInputs()
    aim.set(0, 0)
    previous = performance.now()
    destinationName = destination
    path = steps
    pose.pitch = -0.13
    arrivalYaw = arrival?.yaw ?? fixture?.yaw ?? 0
    arrivalPitch = arrival?.pitch ?? -0.31
    status()
    refresh()
  }
  function press(k: string) {
    if (path.length) stop()
    if (!held.size) previous = performance.now()
    aim.set(0, 0)
    held.add(k)
    refresh()
  }
  function feedback() {
    if (!preferences().sound) return
    audio ??= new AudioContext()
    const clip = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.055), audio.sampleRate)
    const out = clip.getChannelData(0)
    for (let i = 0; i < out.length; i++)
      out[i] = (Math.random() - 0.5) * 0.11 * Math.exp((-9 * i) / out.length)
    const source = audio.createBufferSource()
    source.buffer = clip
    const pan = audio.createStereoPanner()
    pan.pan.value = T.MathUtils.clamp(aim.x, -1, 1)
    source.connect(pan).connect(audio.destination)
    source.start()
  }
  function interact() {
    if (mouse.active()) {
      // A click can follow a mouse move before its requested frame is drawn.
      aim.set(0, 0)
      camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
      camera.updateMatrixWorld()
      updateTarget()
    }
    if (!current) return
    mouse.release()
    stop()
    if (current.employee) getProps().select(current.employee)
    else if (current.section) getProps().open(current.section)
    feedback()
  }
  const normalize = (k: string) => (k.length === 1 ? k.toLowerCase() : k)
  canvas.addEventListener(
    'keydown',
    (e) => {
      const k = normalize(e.key)
      if (k === 'Shift') {
        shift = true
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (k === 'e' || k === 'Enter' || (e.shiftKey && k === 'F10')) {
        if (!e.repeat) interact()
      } else if (
        [
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'a',
          's',
          'd',
          'w',
          ...Object.values(preferences().keys),
        ].includes(k)
      ) {
        press(k)
        shift = e.shiftKey
      } else if (k !== 'Escape' || !mouse.escape()) return
      e.preventDefault()
      e.stopPropagation()
    },
    { signal },
  )
  canvas.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Shift') shift = e.shiftKey
      held.delete(normalize(e.key))
    },
    { signal },
  )
  canvas.addEventListener('blur', release, { signal })
  function suspend() {
    mouse.release()
    stop()
  }
  window.addEventListener('blur', suspend, { signal })
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) suspend()
    },
    { signal },
  )
  window.addEventListener('resize', releaseLook, { signal })
  function target(e: PointerEvent) {
    hovering = e.pointerType === 'mouse'
    const b = canvas.getBoundingClientRect()
    aim.set((2 * (e.clientX - b.left)) / b.width - 1, 1 - (2 * (e.clientY - b.top)) / b.height)
    const old = current
    updateTarget()
    if (old !== current) refresh()
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || pointer) return
      if (e.pointerType === 'mouse' && mouse.active()) {
        e.preventDefault()
        interact()
        // An empty click can reacquire native lock after a temporary denial.
        if (mouse.active() && !document.pointerLockElement) mouse.capture()
        return
      }
      if (path.length) stop()
      canvas.focus({ preventScroll: true })
      if (e.pointerType === 'mouse') {
        target(e)
        if (!current) {
          capture()
          return
        }
      } else mouse.release()
      canvas.setPointerCapture(e.pointerId)
      const touch = e.pointerType === 'touch'
      pointer = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        dragged: false,
        threshold: touch ? 6 : 3,
        sensitivity: touch ? T.MathUtils.clamp(2.7 / canvas.clientWidth, 0.005, 0.009) : 0.005,
      }
    },
    { signal },
  )
  function drag(e: PointerEvent) {
    if (!pointer || pointer.id !== e.pointerId) return
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y
    if (!pointer.dragged && Math.hypot(dx, dy) <= pointer.threshold) return
    pointer.dragged = true
    pointer.x = e.clientX
    pointer.y = e.clientY
    turn(dx, dy, pointer.sensitivity)
  }
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (mouse.active()) return
      if (!pointer && e.pointerType === 'mouse') target(e)
      else drag(e)
    },
    { signal },
  )
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (pointer?.id !== e.pointerId) return
      drag(e)
      const tap = !pointer.dragged
      releaseLook()
      if (tap) {
        target(e)
        interact()
      }
    },
    { signal },
  )
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(
      type,
      (e) => {
        if (pointer?.id === e.pointerId) releaseLook()
      },
      { signal },
    )
  }
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  canvas.addEventListener(
    'pointerleave',
    (e) => {
      if (pointer && e.pointerId !== pointer.id) return
      hovering = false
      aim.set(0, 0)
      refresh()
    },
    { signal },
  )
  canvas.addEventListener(
    'webglcontextlost',
    () => {
      active = false
      release()
      fail('Graphics connection lost. Switch views or reload the room.')
    },
    { signal },
  )
  observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  building
    .setup()
    .then(() => {
      if (active) {
        ready = true
        status()
        refresh()
      }
    })
    .catch(() => {
      if (active) {
        release()
        fail('A room model could not load. Reload the room or use 2D office.')
      }
    })

  function dispose() {
    active = false
    releaseInputs()
    saveCamera(key, pose)
    events.abort()
    observer.disconnect()
    cancelAnimationFrame(frame)
    building.destroy()
    audio?.close()
    renderer.dispose()
  }
  function movement() {
    building.updateMovement(getProps().company).catch(() => {
      if (active) fail('A walking model could not load. Reload the room or use 2D office.')
    })
  }
  return {
    go,
    movement,
    destination: () => (path.length ? destinationName : undefined),
    stop,
    capture,
    release,
    visit,
    interact,
    dispose,
  }
}
