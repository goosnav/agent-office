import type { KeyboardEvent as Key, PointerEvent as Pointer } from 'react'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Glyph } from '../browser/Glyph'
import { MeetingShortcut } from '../browser/Meetings'
import { seats } from '../core/seats'
import { box, Desk, Furniture, Sprite, Symbols, translate } from './spatialArt'
import { movement, positions } from './spatialMovement'
import {
  contains,
  occupiesDesk,
  type Point,
  type Rect,
  readCamera,
  saveCamera,
  type ViewProps,
} from './spatialPlan'
import { useOfficePlan } from './useOfficePlan'
import './spatial.css'

const ImportedSprite = lazy(() => import('./spatialPreview'))
const initial = { x: 0, z: 0, zoom: 1 }
const clamp = (value: number, extent: number) => Math.max(-extent, Math.min(extent, value))
type Gesture = {
  start: Point
  world: Point
  camera: typeof initial
  seat?: string
  section?: string
  shift: boolean
  task: boolean
}
type Change = { owner: string; station: string; task: boolean }

/** Remount the local camera and multiselection together when changing buildings. */
export default function Floor(props: ViewProps) {
  return <MapView key={`${props.company.id}/${props.company.positions}`} {...props} />
}

function MapView({
  company,
  meetingVisit,
  selected,
  select,
  open,
  move,
  task,
  assign,
  reassign,
  onError,
}: ViewProps) {
  const map = useOfficePlan(company)
  const seatsById = useMemo(
    () => new Map(seats(company.positions).map((s) => [s.id, s.label])),
    [company.positions],
  )
  const roster = useMemo(() => company.employees.filter(occupiesDesk), [company.employees])
  const occupied = useMemo(() => new Map(roster.map((p) => [p.station, p])), [roster])
  const key = `ao/floor/${company.id}/${company.positions}`
  const [camera, setCamera] = useState(() => {
    const saved = readCamera(key, initial)
    return saved.zoom < 0.8 || saved.zoom > 8 || Math.max(Math.abs(saved.x), Math.abs(saved.z)) > map.half
      ? initial
      : saved
  })
  const lastCamera = useRef(camera)
  lastCamera.current = camera
  const [size, setSize] = useState({ width: 700, height: 700 })
  const [group, setGroup] = useState<string[]>([])
  const [area, setArea] = useState<Rect>()
  const [drag, setDrag] = useState<Point>()
  const [change, setChange] = useState<Change>()
  const [list, setList] = useState(false)
  const [hint, setHint] = useState('')
  const gesture = useRef<Gesture | undefined>(undefined)
  const pointers = useRef(new Map<number, Point>())
  const pinch = useRef(0)
  const canvas = useRef<SVGSVGElement>(null)
  const away = useRef<ReadonlyMap<string, Point>>(new Map())
  const frame = Math.min(size.width, size.height) / (map.half * 2 + 1.6)
  const scale = frame * camera.zoom
  const font = Math.min(0.76, 12 / scale)
  const picked = useMemo(() => group.filter((id) => roster.some((p) => p.id === id)), [group, roster])
  const owner = roster.find((p) => p.id === change?.owner)
  const selectedDesk = map.stations.find((s) => selected && occupied.get(s.id)?.id === selected)

  // Move only the active sprites. Idle and paused views schedule no animation frames.
  useLayoutEffect(() => {
    const svg = canvas.current
    if (!svg) return
    const journey = movement(
      map,
      company,
      performance.now(),
      matchMedia('(prefers-reduced-motion: reduce)').matches,
    )
    const seated = new Map(
      Array.from(svg.querySelectorAll<SVGGElement>('[data-seated]'), (el) => [el.dataset.seated, el]),
    )
    const walkers = svg.querySelectorAll<SVGGElement>('[data-walking]')
    let frame = 0,
      timer = 0
    function tick(time: number) {
      const { actors, active, wake } = positions(journey, time)
      away.current = actors
      for (const walker of walkers) {
        const id = walker.dataset.walking
        if (!id) continue
        const at = actors.get(id)
        const desk = seated.get(id)
        if (desk) desk.style.display = at ? 'none' : ''
        walker.style.display = at ? '' : 'none'
        if (at) walker.setAttribute('transform', `${translate(at)} rotate(${(-at.yaw * 180) / Math.PI})`)
        if (at?.room && walker.dataset.room !== at.room) walker.dataset.room = at.room
        if (!at?.room && walker.dataset.room) delete walker.dataset.room
      }
      if (active) frame = requestAnimationFrame(tick)
      else if (wake !== undefined) timer = window.setTimeout(() => tick(performance.now()), wake)
    }
    tick(performance.now())
    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [map, company])

  useEffect(() => {
    const svg = canvas.current
    if (!svg) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ width, height })
    })
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])

  useEffect(() => () => saveCamera(key, lastCamera.current), [key])
  useEffect(() => {
    const timer = window.setTimeout(() => saveCamera(key, camera), 150)
    return () => window.clearTimeout(timer)
  }, [camera, key])

  const sx = selectedDesk?.x
  const sz = selectedDesk?.z
  useEffect(() => {
    const marker = `${key}/focus`
    try {
      const last = localStorage.getItem(marker)
      localStorage.setItem(marker, selected)
      if (last === selected) return
    } catch {
      /* Focus without persistence. */
    }
    if (sx === undefined || sz === undefined) return
    const at = away.current.get(selected)
    setCamera((c) => {
      if (c.zoom <= 1 && c.x === 0 && c.z === 0) return c
      return { ...c, x: at?.x ?? sx, z: at?.z ?? sz }
    })
  }, [sx, sz, key, selected])

  useEffect(() => {
    if (!meetingVisit) return
    const room = map.fixtures.find((f) => f.name === meetingVisit.room)
    setList(false)
    setCamera(room ? { x: room.x, z: room.z, zoom: 3.2 } : { x: 0, z: map.inner - 2, zoom: 1.3 })
  }, [map, meetingVisit])
  function local(clientX: number, clientY: number) {
    const bounds = canvas.current?.getBoundingClientRect() ?? { left: 0, top: 0 }
    return { x: clientX - bounds.left - size.width / 2, z: clientY - bounds.top - size.height / 2 }
  }
  function world(p: Point) {
    return { x: camera.x + p.x / scale, z: camera.z + p.z / scale }
  }
  function zoom(factor: number, focus = { x: 0, z: 0 }) {
    setCamera((c) => {
      const next = Math.max(0.8, Math.min(8, c.zoom * factor))
      const adjust = (1 / c.zoom - 1 / next) / frame
      return {
        zoom: next,
        x: clamp(c.x + focus.x * adjust, map.half),
        z: clamp(c.z + focus.z * adjust, map.half),
      }
    })
  }
  function pan(x: number, z: number, c = camera) {
    setCamera({ ...c, x: clamp(c.x + x, map.half), z: clamp(c.z + z, map.half) })
  }
  function frameRoom(r: Rect) {
    setCamera({ x: r.x, z: r.z, zoom: Math.min(6, (map.half * 1.65) / Math.max(r.w, r.d)) })
  }
  function choose(id: string, multi: boolean) {
    if (!multi) {
      setGroup([])
      select(id)
      return
    }
    setGroup((g) => (g.includes(id) ? g.filter((person) => person !== id) : [...g, id]))
  }
  function action(seat: string, multi: boolean) {
    const person = occupied.get(seat)
    if (person) choose(person.id, multi)
    else if (seat === 'R01') open('cases')
    else if (!multi) open(`hire:${seat}`)
  }
  function keyboard(e: Key<HTMLDivElement>) {
    const step = 48 / scale
    const seat = (e.target as Element).closest('[data-seat]')?.getAttribute('data-seat')
    switch (e.key) {
      case 'ArrowLeft':
        pan(-step, 0)
        break
      case 'ArrowRight':
        pan(step, 0)
        break
      case 'ArrowDown':
        pan(0, step)
        break
      case 'ArrowUp':
        pan(0, -step)
        break
      case '+':
      case '=':
        zoom(1.25)
        break
      case '-':
        zoom(0.8)
        break
      case 'Home':
        setCamera(initial)
        break
      case 'Escape':
        setGroup([])
        setArea(undefined)
        setChange(undefined)
        break
      case 'F10':
        if (!e.shiftKey || !seat) return
        action(seat, false)
        break
      case 'Enter':
      case ' ':
        if (!seat) return
        action(seat, e.shiftKey)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  function down(e: Pointer<SVGSVGElement>) {
    if (e.button !== 0) return
    const target = e.target as Element
    const p = local(e.clientX, e.clientY)
    pointers.current.set(e.pointerId, p)
    canvas.current?.setPointerCapture(e.pointerId)
    if (pointers.current.size > 1) {
      pinch.current = separation()
      gesture.current = undefined
      setArea(undefined)
      setDrag(undefined)
      return
    }
    const seat =
      target.closest('[data-seat]')?.getAttribute('data-seat') ??
      target.closest('[data-home]')?.getAttribute('data-home') ??
      undefined
    gesture.current = {
      start: p,
      camera,
      world: world(p),
      shift: e.shiftKey,
      seat,
      section: target.closest('[data-section]')?.getAttribute('data-section') ?? undefined,
      task: !!target.closest('[data-task]'),
    }
  }
  function separation() {
    const [a, b] = [...pointers.current.values()]
    return Math.max(1, Math.hypot(a.x - b.x, a.z - b.z))
  }
  function motion(e: Pointer<SVGSVGElement>) {
    if (!pointers.current.has(e.pointerId)) return
    const p = local(e.clientX, e.clientY)
    pointers.current.set(e.pointerId, p)
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const distance = separation()
      zoom(distance / pinch.current, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })
      pinch.current = distance
      return
    }
    const g = gesture.current
    if (!g) return
    const x = g.start.x - p.x
    const z = g.start.z - p.z
    if (Math.hypot(x, z) < 4) return
    const win = world(p)
    if (g.shift) {
      setArea({
        x: (g.world.x + win.x) / 2,
        z: (g.world.z + win.z) / 2,
        w: Math.abs(x / scale),
        d: Math.abs(z / scale),
      })
    } else if (g.seat && occupied.has(g.seat) && (g.task ? reassign : move)) {
      setDrag(win)
    } else pan(x / scale, z / scale, g.camera)
  }
  function up(e: Pointer<SVGSVGElement>) {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    gesture.current = undefined
    setDrag(undefined)
    setArea(undefined)
    if (!g || e.type === 'pointercancel') return
    const pixel = local(e.clientX, e.clientY)
    const hit = world(pixel)
    if (area) {
      const people = map.stations.filter((s) => contains(area, s.x, s.z)).map((s) => occupied.get(s.id)?.id)
      setGroup([...new Set([...picked, ...people.filter((id): id is string => !!id)])])
    } else if (drag && g.seat) {
      const dest = map.stations.find((s) => Math.abs(s.x - hit.x) <= 1 && Math.abs(s.z - hit.z) <= 1.3)
      const origin = occupied.get(g.seat)
      if (!dest || !origin || dest.id === g.seat) return
      if (g.task !== occupied.has(dest.id)) {
        onError(g.task ? 'Drop the task on a colleague.' : 'Choose an empty desk to move this employee.')
      } else setChange({ owner: origin.id, station: dest.id, task: g.task })
    } else if (Math.hypot(pixel.x - g.start.x, pixel.z - g.start.z) < 4) {
      if (g.seat) {
        action(g.seat, g.shift)
        return
      }
      const object = map.fixtures.find((f) => f.section && contains(f, hit.x, hit.z, 0.82))
      const room = map.rooms.find((r) => contains(r, hit.x, hit.z))
      const section = g.section || object?.section || room?.section
      if (section) open(section)
      else if (!g.shift) setGroup([])
    }
  }

  // Keep SVG nodes and employee details stable while the viewport moves.
  const zoomLevel = camera.zoom
  const artwork = useMemo(
    () => (
      <>
        <Symbols />
        <g fontSize={font} textAnchor="middle" dominantBaseline="central">
          <rect
            x={-map.half + 0.18}
            y={-map.half + 0.28}
            width={2 * map.half}
            height={2 * map.half}
            fill="#22343850"
          />
          <rect x={-map.half} y={-map.half} width={2 * map.half} height={2 * map.half} fill="url(#ao-tile)" />
          {map.rooms.map((r) => (
            <g key={r.name} className={r.section ? 'ao-hit' : ''} onPointerEnter={() => setHint(r.name)}>
              <rect
                {...box(r)}
                fill={r.section === 'meetings' ? '#ccddeb' : r.section ? 'url(#ao-oak)' : '#ebd8c2'}
              />
              <rect
                x={r.x - r.w / 2 + 0.16}
                y={r.z - r.d / 2 + 0.16}
                width={r.w - 0.32}
                height={r.d - 0.32}
                stroke="#263f4828"
                strokeWidth=".05"
                fill="none"
              />
            </g>
          ))}
          {map.islands.map((r) => {
            const staff = map.stations.filter((s) => s.island === r.name && occupied.has(s.id))
            const blocked = staff.filter((s) => task?.(occupied.get(s.id)?.id ?? '')?.blocked).length
            return (
              <g key={r.name}>
                <rect {...box(r)} fill="#d3dbe0" stroke="#91a2ac" strokeWidth=".06" />
                {[-1, 1].map((sign) => (
                  <path
                    key={sign}
                    d={`M${r.x + (sign * r.w) / 6} ${r.z - r.d / 2}v${r.d}`}
                    stroke="#95a4ae"
                    strokeWidth=".054"
                  />
                ))}
                <text
                  x={r.x}
                  y={r.z - r.d / 2 - 0.44}
                  fill={blocked ? '#a33817' : '#35494d'}
                  fontWeight="bold"
                >
                  {r.name} · {staff.length}/{(company.positions * 3) / 16}
                  {blocked ? `  ! ${blocked}` : ''}
                </text>
              </g>
            )
          })}
          {map.fixtures
            .filter((f) => f.kit !== 'planter')
            .map((item) => (
              <g
                key={`${item.x}/${item.z}`}
                data-section={item.section || undefined}
                className={item.section ? 'ao-hit' : ''}
                onPointerEnter={() => setHint(item.name)}
              >
                <Furniture item={item} />
                {item.section === 'outbox' ? (
                  <text x={item.x - 1.48} y={item.z} fill="#502b0e" fontSize={Math.min(font, 0.54)}>
                    {item.name.split(' ').map((word, i, words) => (
                      <tspan key={word} x={item.x - 1.48} y={item.z + (i - (words.length - 1) / 2) * 0.54}>
                        {word}
                      </tspan>
                    ))}
                  </text>
                ) : item.section === 'library' || item.section === 'principles' ? (
                  <text
                    x={item.x}
                    y={item.z - 1.08}
                    fill="#502b0e"
                    fontSize={Math.min(font, ((map.half - 3.8) * 0.255) / (item.name.length * 0.59))}
                  >
                    {item.name}
                  </text>
                ) : null}
              </g>
            ))}
          {map.rooms.map((r) => {
            if (!r.section) return null
            const meeting = r.section === 'meetings'
            const lobby = r.name === 'Lobby'
            const sideSuite = Math.abs(r.yaw) === Math.PI / 2
            const avoidPlant = meeting && r.yaw !== Math.PI && r.w <= 6
            const title =
              r.name === 'Library'
                ? 'Reading room'
                : r.name.replace('Conference ', r.w <= 6 ? 'Meet ' : 'Conference ')
            const available = r.w - (avoidPlant ? 1.36 : 0.34)
            const labelX = lobby ? -0.17 : avoidPlant ? r.x + (r.yaw < 0 ? -0.48 : 0.48) : r.x
            return (
              <text
                key={r.name}
                data-section={r.section}
                x={labelX}
                y={r.z - r.d / 2 + (sideSuite ? 1.4 : 0.62)}
                fontSize={Math.min(font, lobby ? 0.53 : available / (title.length * 0.61))}
                fill={meeting ? '#193951' : '#5a371a'}
              >
                {title}
              </text>
            )
          })}
          {map.walls.map((w) => (
            <rect key={[w.x, w.z].join('/')} {...box(w)} stroke="#36484e" strokeWidth=".04" fill="#69544b" />
          ))}
          <path
            d={`M-2 ${map.half}H${-map.half}V${-map.half}H${map.half}V${map.half}H2`}
            fill="none"
            stroke="#304549"
            strokeWidth=".24"
          />
          <text x="-0.15" y={map.half - 0.5} fontSize={Math.min(font, 0.55)} fill="#254341">
            ENTRY
          </text>
          {map.stations.map((s) => {
            const p = occupied.get(s.id)
            const current = p && task?.(p.id)
            const assignment =
              p &&
              company.jobs?.findLast(
                (j) => j.owner === p.id && !j.report && !['complete', 'vetoed', 'declined'].includes(j.stage),
              )
            const active = !!p && (selected === p.id || picked.includes(p.id))
            const label = seatsById.get(s.id)
            const description = [
              label,
              p?.name ?? (s.id === 'R01' ? 'Reception' : 'Vacant'),
              p?.roles.join(', '),
              p?.paused ? 'Paused' : current?.status,
              current?.title,
            ]
              .filter(Boolean)
              .join(' · ')
            const status = p?.paused ? 'Ⅱ' : current?.blocked ? '!' : ''
            const naming = p?.name.split(' ')[0] || (s.id === 'R01' ? 'Reception' : (label ?? s.id))
            const width = s.island ? map.islands[0].w / 3 - 0.12 : 2.54
            const textSize = Math.min(font, !p && s.id === 'R01' ? 0.48 : 0.62)
            const max = Math.floor(width / (textSize * 0.57))
            const title = naming.length > max ? `${naming.slice(0, max - 1)}…` : naming
            return (
              <g
                key={s.id}
                data-seat={s.id}
                transform={translate(s)}
                className="ao-hit"
                aria-label={description}
                role="option"
                aria-selected={active}
                tabIndex={p ? 0 : -1}
                onPointerEnter={() => setHint(description)}
                onPointerLeave={() => setHint('')}
              >
                <title>{description}</title>
                <rect
                  className="ao-marker"
                  x={-width / 2}
                  y="-1.22"
                  width={width}
                  height="2.58"
                  fill={active ? '#ffe691' : p ? '#fff7d6' : 'transparent'}
                  stroke={active ? '#1b4437' : 'transparent'}
                  strokeWidth=".12"
                />
                <Desk station={s} person={p?.avatar ? undefined : p} />
                {p?.avatar && (
                  <foreignObject
                    data-seated={p.id}
                    x="0"
                    y="0"
                    width="120"
                    height="120"
                    pointerEvents="none"
                    transform={`rotate(${(-s.yaw * 180) / Math.PI}) translate(-.6 -.97) scale(.01)`}
                  >
                    <Suspense fallback={null}>
                      <ImportedSprite employee={p} overhead />
                    </Suspense>
                  </foreignObject>
                )}
                <text
                  y={1.14}
                  fontWeight={p ? 'bold' : 'normal'}
                  fill={p ? '#152e29' : '#38464b'}
                  fontSize={textSize}
                >
                  {title}
                </text>
                {p && zoomLevel > 1.5 && (
                  <text y={-1.07} fontSize={Math.min(font, 0.29)}>
                    <tspan>
                      {label} ·{' '}
                      {(p.paused ? 'Paused' : current?.status || p.roles[0].split(' ')[0]).slice(
                        0,
                        Math.max(6, max - 4),
                      )}
                    </tspan>
                  </text>
                )}
                {current?.title && zoomLevel >= 3 && (
                  <text y={1.34} fontSize={Math.min(font, 0.2)}>
                    {current.title.slice(0, max)}
                  </text>
                )}
                {p && (status || assignment) && (
                  <g
                    data-task={assignment ? 'true' : undefined}
                    transform={`translate(${width / 2 - 0.25} -.8)`}
                    className={reassign && assignment ? 'ao-task' : ''}
                  >
                    <rect x="-.31" y="-.31" width=".62" height=".62" fill={status ? '#a23815' : '#2e564e'} />
                    <text fontSize=".56" y="-.02" fill="white">
                      {status || '≡'}
                    </text>
                    <title>{current?.title || 'Paused'}</title>
                  </g>
                )}
              </g>
            )
          })}
          <g pointerEvents="none">
            {map.fixtures
              .filter((f) => f.kit === 'planter')
              .map((f) => (
                <Furniture key={`${f.x}/${f.z}`} item={f} />
              ))}
          </g>
          {roster.map((p) => (
            <g
              key={p.id}
              data-walking={p.id}
              data-home={p.station}
              className="ao-hit"
              onPointerEnter={(ev) => setHint(`${p.name} · ${ev.currentTarget.dataset.room || p.roles[0]}`)}
            >
              <title>{p.name}</title>
              <ellipse rx=".39" ry=".35" fill="#23383247" />
              <g transform="scale(.57) translate(0 .38)">
                <Sprite person={p} />
              </g>
            </g>
          ))}
        </g>
      </>
    ),
    [map, font, occupied, task, company, selected, picked, seatsById, zoomLevel, reassign, roster],
  )

  const target = occupied.get(change?.station ?? '')
  return (
    <div className="ao-spatial">
      <div className="ao-mapbar">
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoom(0.8)}>
          −
        </button>
        <button type="button" aria-label="Fit" title="Fit building (Home)" onClick={() => setCamera(initial)}>
          <Glyph name="fit" />
        </button>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoom(1.25)}>
          +
        </button>
        <span>{Math.round(camera.zoom * 100)}%</span>
        {selectedDesk && (
          <button
            type="button"
            title="Locate selected employee"
            aria-label="Locate"
            onClick={() => frameRoom({ ...(away.current.get(selected) ?? selectedDesk), w: 10, d: 10 })}
          >
            <Glyph name="locate" />
          </button>
        )}
        <button
          type="button"
          aria-label={list ? 'Map' : 'List'}
          title={list ? 'Show floor plan' : 'List desks and rooms'}
          aria-pressed={list}
          onClick={() => setList(!list)}
        >
          <Glyph name={list ? 'map' : 'list'} />
        </button>
        <span className="ao-spacer" />
        {!meetingVisit && <MeetingShortcut />}
        <span>
          {roster.length} of {company.positions} staffed
        </span>
      </div>
      <div className="ao-map ao-floor-viewport">
        <div
          className="ao-plan"
          role="listbox"
          aria-multiselectable="true"
          tabIndex={0}
          aria-label="2D office. Arrow keys pan. Plus and minus zoom. Shift-click to select a group."
          onKeyDown={keyboard}
        >
          <svg
            ref={canvas}
            role="application"
            onPointerDown={down}
            onPointerMove={motion}
            onPointerUp={up}
            onPointerCancel={up}
            onWheel={(e) => {
              if (!e.ctrlKey) zoom(Math.exp(-e.deltaY * 0.002), local(e.clientX, e.clientY))
            }}
            onDoubleClick={(e) => {
              const p = world(local(e.clientX, e.clientY))
              const r = [...map.rooms, ...map.islands].find((r) => contains(r, p.x, p.z))
              if (r) frameRoom(r)
            }}
            onContextMenu={(e) => {
              const seat = (e.target as Element).closest('[data-seat]')?.getAttribute('data-seat')
              if (seat) {
                e.preventDefault()
                action(seat, false)
              }
            }}
            onPointerLeave={() => setHint('')}
            viewBox={`${camera.x - size.width / (scale * 2)} ${camera.z - size.height / (scale * 2)} ${size.width / scale} ${size.height / scale}`}
          >
            <title>Floor plan</title>
            {artwork}
            {area && <rect {...box(area)} fill="#3363b62a" stroke="#274986" strokeWidth=".07" />}
            {drag && (
              <circle cx={drag.x} cy={drag.z} r=".8" fill="#3363b62a" stroke="#274986" strokeWidth=".09" />
            )}
          </svg>
        </div>
        {list && (
          <div className="ao-map-list">
            {roster.map((person) => (
              <div key={person.id}>
                <input
                  type="checkbox"
                  aria-label={`Select ${person.name}`}
                  checked={picked.includes(person.id)}
                  onChange={() => choose(person.id, true)}
                />
                <button type="button" onClick={() => choose(person.id, false)}>
                  {seatsById.get(person.station)} · {person.name} · {person.roles.join(', ')}
                </button>
              </div>
            ))}
            <button type="button" onClick={() => open('cases')}>
              Reception
            </button>
            {map.fixtures
              .filter((f) => f.section)
              .map((f) => (
                <button key={f.name} type="button" onClick={() => open(f.section)}>
                  {f.name}
                </button>
              ))}
            {map.stations
              .filter((s) => !occupied.has(s.id))
              .map((s) => (
                <button key={s.id} type="button" onClick={() => open(`hire:${s.id}`)}>
                  Hire at {seatsById.get(s.id)}
                </button>
              ))}
          </div>
        )}
      </div>
      {owner && change ? (
        <div className="ao-mapbar" role="status">
          <span>
            {change.task
              ? `Transfer ${task?.(owner.id)?.title} (${task?.(owner.id)?.status}) from ${owner.name} to ${target?.name}?`
              : `Move ${owner.name} from ${owner.station} to ${change.station}?`}
          </span>
          <button
            type="button"
            onClick={() => {
              if (change.task && target) reassign?.(owner.id, target.id)
              if (!change.task) move?.(owner.id, change.station)
              setChange(undefined)
            }}
          >
            {change.task ? 'Transfer' : 'Move'}
          </button>
          <button type="button" onClick={() => setChange(undefined)}>
            Cancel
          </button>
        </div>
      ) : picked.length ? (
        <div className="ao-mapbar">
          {picked.length} selected
          {assign && (
            <>
              {company.example && (
                <button type="button" onClick={() => assign(picked, false)}>
                  Assign once
                </button>
              )}
              <button type="button" onClick={() => assign(picked, true)}>
                {company.example
                  ? `Give each a copy (${picked.length})`
                  : picked.length > 1
                    ? 'Assign to group'
                    : 'Assign work…'}
              </button>
            </>
          )}
          <button type="button" onClick={() => setGroup([])}>
            Clear
          </button>
        </div>
      ) : (
        <div className="ao-hint">
          {hint || 'Drag to pan · Scroll to zoom · Shift-click to group · Select a desk to inspect or hire'}
        </div>
      )}
    </div>
  )
}
