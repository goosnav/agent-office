import { useEffect, useMemo, useRef, useState } from 'react'
import { Glyph } from '../browser/Glyph'
import { plan, type ViewProps } from './spatialPlan'
import { type Controls, type Keys, lookKeys, walk } from './spatialWalk'
import './spatial.css'

const empty = { label: '', ready: false, back: false, walking: false }

export default function Office(props: ViewProps) {
  return <Room key={`${props.company.id}/${props.company.positions}`} {...props} />
}

function readKeys(): Keys {
  try {
    const values = JSON.parse(localStorage.getItem('ao/look') ?? 'null')
    if (values && Object.keys(lookKeys).every((k) => typeof values[k] === 'string')) return values
  } catch {
    /* Storage is optional. */
  }
  return lookKeys
}

function Room(props: ViewProps) {
  const { company, selected } = props
  const map = useMemo(() => plan(company.positions), [company.positions])
  const staff = company.employees.filter((e) => !e.archived)
  const selectedEmployee = staff.find((e) => e.id === selected)
  const [hud, setHud] = useState(empty)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [sound, setSound] = useState(false)
  const [settings, setSettings] = useState(false)
  const [keys, setKeys] = useState(readKeys)
  const controls = useRef<Controls | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useRef(props)
  const preferences = useRef({ keys, sound })
  const focus = useRef('')
  state.current = {
    ...props,
    select(id) {
      // A nearby character can be approached from any angle. Preserve it.
      focus.current = id
      props.select(id)
    },
  }
  preferences.current = { keys, sound }

  const staffRevision = staff
    .map((e) => [e.id, e.station, e.revision, e.paused, props.task?.(e.id)?.status])
    .join('/')
  const files = company.files?.length
  // Keep the same camera through data changes. Only rebuild when visible scene inputs change.
  const revision = `${staffRevision}:${files}:${retry}:${company.allHands}`
  useEffect(() => {
    const node = canvas.current
    if (!node || !revision) return
    setError('')
    setHud(empty)
    try {
      controls.current = walk(
        node,
        map,
        () => state.current,
        setHud,
        setError,
        () => preferences.current,
      )
    } catch {
      setError('WebGL unavailable. Use Floor or Logic to continue without 3D.')
    }
    return () => {
      controls.current?.dispose()
      controls.current = null
    }
  }, [map, revision])

  useEffect(() => {
    if (!canvas.current?.closest('[inert]')) canvas.current?.focus({ preventScroll: true })
    const key = `ao/walk/${company.id}/${company.positions}/focus`
    let last = focus.current
    try {
      last = last || localStorage.getItem(key) || ''
      localStorage.setItem(key, selected)
    } catch {
      /* Focus without persistence. */
    }
    if (selected && selected !== last) controls.current?.visit(selected)
    focus.current = selected
  }, [selected, company.id, company.positions])

  function remap(name: keyof Keys, value: string) {
    const k = value.length === 1 ? value.toLowerCase() : value
    if (!/^[a-z]$|^Page(Up|Down)$/.test(k) || ['a', 'd', 'w', 's', 'e', ...Object.values(keys)].includes(k)) {
      props.onError('Choose a free letter or Page Up / Page Down.')
      return
    }
    const next = { ...keys, [name]: k }
    setKeys(next)
    try {
      localStorage.setItem('ao/look', JSON.stringify(next))
    } catch {
      /* Use session settings. */
    }
  }
  return (
    <div className="ao-spatial">
      <div className="ao-mapbar">
        <button
          type="button"
          aria-label={company.allHands ? 'See all hands' : 'Entrance'}
          title={company.allHands ? 'See all hands' : 'Return to entrance'}
          onClick={() => {
            controls.current?.enter()
            if (company.allHands) props.open('meetings')
          }}
        >
          {company.allHands ? 'See all hands' : <Glyph name="entrance" />}
        </button>
        <select
          aria-label="Walk to"
          value=""
          onChange={(e) => {
            controls.current?.go(e.target.value)
            canvas.current?.focus()
          }}
        >
          <option value="" disabled>
            Walk to…
          </option>
          <optgroup label="Team">
            {staff.map((p) => (
              <option key={p.id} value={p.station}>
                {p.name} · {p.station}
              </option>
            ))}
          </optgroup>
          <optgroup label="Rooms">
            <option value="R01">Reception</option>
            {map.fixtures
              .filter((f) => f.section)
              .map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name}
                </option>
              ))}
          </optgroup>
        </select>
        {hud.walking && (
          <button type="button" onClick={() => controls.current?.stop()}>
            Stop walking
          </button>
        )}
        {!hud.walking && selectedEmployee && (
          <button type="button" className="ao-visit" onClick={() => controls.current?.visit(selected)}>
            Visit {selectedEmployee.name}
          </button>
        )}
        {hud.back && (
          <button
            type="button"
            title="Return to previous position"
            aria-label="Return"
            onClick={() => controls.current?.back()}
          >
            <Glyph name="back" />
          </button>
        )}
        <span className="ao-spacer" />
        <button
          type="button"
          title="Controls and sound"
          aria-label="Controls"
          aria-pressed={settings}
          onClick={() => setSettings(!settings)}
        >
          <Glyph name="manage" />
        </button>
      </div>
      {settings && (
        <div className="ao-mapbar">
          <button type="button" aria-pressed={sound} onClick={() => setSound(!sound)}>
            Sound {sound ? 'on' : 'off'}
          </button>
          <span>Look</span>
          {(Object.keys(keys) as (keyof Keys)[]).map((name) => (
            <button
              type="button"
              key={name}
              onKeyDown={(e) => {
                if (e.key === 'Tab' || e.key === 'Escape') return
                e.preventDefault()
                e.stopPropagation()
                remap(name, e.key)
              }}
            >
              {name} · {keys[name].toUpperCase()}
            </button>
          ))}
          <span>Focus a button and press a new key.</span>
        </div>
      )}
      <div className="ao-map">
        <canvas
          key={retry}
          ref={canvas}
          tabIndex={0}
          aria-label="Office. Walk with WASD or arrow keys, drag to look, E to interact."
        />
        {error ? (
          <div className="ao-recover" role="alert">
            {error}
            <button type="button" onClick={() => setRetry((n) => n + 1)}>
              Reload room
            </button>
          </div>
        ) : (
          <>
            <div className="ao-crosshair" />
            {!hud.ready && <span className="ao-loading">Opening office…</span>}
            {hud.label && (
              <button type="button" className="ao-identify" onClick={() => controls.current?.interact()}>
                {hud.label} · E
              </button>
            )}
            <div className="ao-steps">
              {(['a', 'w', 's', 'd'] as const).map((k, i) => (
                <button
                  type="button"
                  aria-label={['Left', 'Forward', 'Backwards', 'Right'][i]}
                  key={k}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    controls.current?.press(k)
                  }}
                  onPointerUp={() => controls.current?.release(k)}
                  onPointerCancel={() => controls.current?.release(k)}
                  onLostPointerCapture={() => controls.current?.release(k)}
                >
                  {['←', '↑', '↓', '→'][i]}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="ao-hint">
        WASD or arrows to walk · Drag or {keys.left.toUpperCase()} / {keys.right.toUpperCase()} to turn ·
        Click or press E to interact
      </div>
    </div>
  )
}
