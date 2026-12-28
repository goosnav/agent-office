import { useEffect, useMemo, useRef, useState } from 'react'
import { Glyph } from '../browser/Glyph'
import { Icon } from '../browser/shared'
import { meetingRevision } from './spatialMovement'
import { plan, type ViewProps } from './spatialPlan'
import { type Controls, type Keys, lookKeys, walk } from './spatialWalk'
import './spatial.css'

const empty = { label: '', ready: false, back: false, walking: false }

type OfficeProps = ViewProps & {
  covered: boolean
  commands: boolean
  onCommands: (value: boolean) => void
}

export default function Office(props: OfficeProps) {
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

function Room(props: OfficeProps) {
  const { company, selected } = props
  const map = useMemo(() => plan(company.positions), [company.positions])
  const staff = company.employees.filter((e) => !e.archived)
  const selectedEmployee = staff.find((e) => e.id === selected)
  const [hud, setHud] = useState(empty)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [sound, setSound] = useState(false)
  const popup = useRef<HTMLDialogElement>(null)
  const [keys, setKeys] = useState(readKeys)
  const controls = useRef<Controls | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const stick = useRef<HTMLFieldSetElement>(null)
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
    if (!node || !stick.current || !revision) return
    setError('')
    setHud(empty)
    try {
      controls.current = walk(
        node,
        stick.current,
        map,
        () => state.current,
        setHud,
        setError,
        () => preferences.current,
        () => state.current.onCommands(true),
      )
    } catch {
      setError('WebGL unavailable. Use Floor or Logic to continue without 3D.')
    }
    return () => {
      controls.current?.dispose()
      controls.current = null
    }
  }, [map, revision])

  const meetings = meetingRevision(company)
  useEffect(() => {
    if (meetings) controls.current?.meetings()
  }, [meetings])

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
    if (selected && selected !== last && (!state.current.meetingVisit || focus.current))
      controls.current?.visit(selected)
    focus.current = selected
  }, [selected, company.id, company.positions])

  useEffect(() => {
    if (props.covered || props.commands) controls.current?.release()
    if (props.covered) controls.current?.stop()
    if (props.commands && !popup.current?.open) popup.current?.showModal()
  }, [props.covered, props.commands])
  const { room, key } = props.meetingVisit ?? {}
  useEffect(() => {
    if (room && key !== undefined) controls.current?.go(room)
  }, [room, key])
  function close() {
    popup.current?.close()
    props.onCommands(false)
    canvas.current?.focus({ preventScroll: true })
  }
  function returnToView() {
    close()
    if (matchMedia('(pointer:fine)').matches) controls.current?.capture()
  }
  function section(key: string) {
    close()
    props.open(key)
  }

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
    <div className="ao-spatial" data-walking={hud.walking}>
      {props.commands && (
        <dialog
          className="officeMenu"
          aria-label="Office commands"
          ref={popup}
          onCancel={(ev) => {
            ev.preventDefault()
            close()
          }}
        >
          <div className="titlebar">
            <Icon name="monitor" /> Office commands
            <button className="fw-close" aria-label="Close" type="button" onClick={returnToView}>
              ×
            </button>
          </div>
          <div className="dialogBody">
            <div className="roomDirections">
              <select
                aria-label="Walk to"
                value=""
                onChange={(e) => {
                  const target = e.currentTarget.value
                  close()
                  controls.current?.go(target)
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
              <button
                type="button"
                title="Return to entrance"
                aria-label={company.allHands ? 'See all hands' : 'Entrance'}
                onClick={() => {
                  close()
                  controls.current?.enter()
                  if (company.allHands) props.open('meetings')
                }}
              >
                <Glyph name="entrance" />
                {company.allHands ? 'All hands' : 'Entrance'}
              </button>
            </div>
            <div className="roomActions">
              {hud.walking ? (
                <button
                  type="button"
                  onClick={() => {
                    controls.current?.stop()
                    close()
                  }}
                >
                  <Glyph name="stop" />
                  Stop walking
                </button>
              ) : (
                selectedEmployee && (
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      controls.current?.visit(selected)
                    }}
                  >
                    <Glyph name="locate" />
                    Visit {selectedEmployee.name}
                  </button>
                )
              )}
              {hud.back && (
                <button
                  type="button"
                  title="Return to previous position"
                  onClick={() => {
                    close()
                    controls.current?.back()
                  }}
                >
                  <Glyph name="back" />
                  Return
                </button>
              )}
              <button type="button" onClick={() => section('directory')}>
                <Glyph name="list" />
                Directory
              </button>
              <button type="button" onClick={() => section('messages')}>
                <Glyph name="talk" />
                Messages
              </button>
              <button type="button" onClick={() => section('mail')}>
                <Glyph name="mail" />
                Mail
              </button>
              <button type="button" onClick={() => section('meetings')}>
                <Glyph name="meeting" />
                Organize a meeting
              </button>
              <button type="button" onClick={() => section('work')}>
                <Icon name="check" />
                My work
              </button>
            </div>
            <details>
              <summary>Controls and sound</summary>
              <div className="roomKeys">
                <button type="button" aria-pressed={sound} onClick={() => setSound(!sound)}>
                  Sound {sound ? 'on' : 'off'}
                </button>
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
                <span>Focus a look button and press a new key.</span>
              </div>
            </details>
          </div>
        </dialog>
      )}
      <div className="ao-map" aria-busy={!hud.ready && !error}>
        <canvas
          key={retry}
          ref={canvas}
          tabIndex={0}
          aria-label="Office. Walk with the joystick, WASD or arrow keys. Click the room and move the mouse to look. Tap or press E to interact. Escape opens commands."
        />
        <fieldset
          ref={stick}
          className="ao-joystick"
          aria-label="Movement joystick"
          hidden={!hud.ready || !!error}
        >
          <span className="ao-thumb" />
        </fieldset>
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
                {hud.label}
                <span className="ao-key"> · E</span>
              </button>
            )}
          </>
        )}
      </div>
      <div className="ao-hint">
        <span className="ao-touch">Joystick to walk · Drag to look · Tap to interact</span>
        <span className="ao-key">
          WASD or arrows to walk · Click the room for mouse look · E to interact · Esc for commands
        </span>
      </div>
    </div>
  )
}
