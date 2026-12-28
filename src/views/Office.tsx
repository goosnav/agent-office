import { useEffect, useRef, useState } from 'react'
import { CommandDesk } from '../browser/CommandDesk'
import { Glyph } from '../browser/Glyph'
import { MeetingShortcut } from '../browser/Meetings'
import { Icon } from '../browser/shared'
import { movementRevision } from './spatialMovement'
import { occupiesDesk, type ViewProps } from './spatialPlan'
import { type Controls, type Keys, lookKeys, walk } from './spatialWalk'
import { useOfficePlan } from './useOfficePlan'
import './spatial.css'

const empty = { label: '', ready: false, walking: false }

type OfficeProps = ViewProps & {
  covered: boolean
  commands: boolean
  message: string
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
  const map = useOfficePlan(company)
  const staff = company.employees.filter(occupiesDesk)
  const [hud, setHud] = useState(empty)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [sound, setSound] = useState(false)
  const popup = useRef<HTMLDialogElement>(null)
  const [keys, setKeys] = useState(readKeys)
  const controls = useRef<Controls | null>(null)
  const resume = useRef<string | undefined>(undefined)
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
  const picture = company.memos.findLast((m) => m.pin)?.id
  const revision = `${picture}:${staffRevision}:${files}:${retry}:${company.allHands}`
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
      // A new report or desk status can refresh the scene while the owner
      // is on the way to a meeting. Resume only an unfinished walk.
      if (resume.current && !state.current.covered) controls.current.go(resume.current)
    } catch {
      setError('WebGL unavailable. Use 2D office or Logic to continue.')
    }
    return () => {
      resume.current = controls.current?.destination()
      controls.current?.dispose()
      controls.current = null
    }
  }, [map, revision])

  const motion = movementRevision(company)
  useEffect(() => {
    if (motion) controls.current?.movement()
  }, [motion])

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
    if (
      !state.current.commands &&
      selected &&
      selected !== last &&
      (!state.current.meetingVisit || focus.current)
    )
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
    if (matchMedia('(pointer:fine)').matches) controls.current?.capture(true)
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
          {props.message && (
            <div className="notice" role="alert">
              {props.message}
              <button type="button" onClick={() => props.onError('')}>
                Dismiss
              </button>
            </div>
          )}
          {hud.walking && (
            <div className="roomTravel">
              <button
                type="button"
                onClick={() => {
                  controls.current?.stop()
                  close()
                }}
              >
                <Glyph name="stop" /> Stop walking
              </button>
            </div>
          )}
          <CommandDesk>
            <div className="roomControls">
              <h2 className="fw-heading">Controls and sound</h2>
              <p>
                Walk with WASD or the arrow keys. Hold Shift to run. Click the room for mouse look. Press E to
                interact and Esc for commands.
              </p>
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
            </div>
          </CommandDesk>
        </dialog>
      )}
      <div className="ao-map" aria-busy={!hud.ready && !error}>
        <canvas
          key={retry}
          ref={canvas}
          tabIndex={0}
          aria-label="3D office. Walk with the joystick, WASD or arrow keys. Hold Shift to run with the keyboard. Click the room and move the mouse to look. Tap or press E to interact. Escape opens commands."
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
            {hud.ready && !props.meetingVisit && !props.covered && <MeetingShortcut />}
            {!hud.ready && <span className="ao-loading">Opening 3D office…</span>}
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
          WASD or arrows to walk · Hold Shift to run · Click to look · E to interact · Esc for commands
        </span>
      </div>
    </div>
  )
}
