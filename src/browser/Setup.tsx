import { useCallback, useEffect, useRef, useState } from 'react'
import { offline } from '../core/team'
import type { Summary } from '../core/transaction'
import { CommandSchema, type Command, type Company, type Positions, type Profile } from '../core/types'
import { companies, desktop, listModels, send, snapshot, uuid } from './client'
import { Icon, modelName } from './shared'
import { Mini } from './OfficeSize'
import { StarterTeam, templates } from './StarterTeam'
import { unlock } from './backup'
import './setup.css'

export function companyLabel(item: Summary, list: Summary[]) {
  const label = (s: Summary) => s.name + (s.reviewOnly ? ' · Backup' : s.example ? ' · Example' : '')
  const title = label(item)
  const matches = list.filter((other) => label(other).toLowerCase() === title.toLowerCase())
  if (matches.length === 1) return title
  const short = item.id.slice(0, 8)
  const id = matches.some((s) => s.id !== item.id && s.id.startsWith(short)) ? item.id : short
  return `${item.folder ?? id} · ${title}`
}

type Mode = 'New company' | 'Open company' | 'Open backup'
export type OpenCompany = (company: Company, summaries: Summary[]) => void

const steps = ['Company', 'Office', 'Employees', 'AI model']
const initial = templates.map((t) => ({ purpose: t.purpose, people: t.people }))

export function Setup({
  start,
  list,
  close,
  open,
  stop,
  startup = false,
}: {
  start: Mode
  list: Summary[]
  close: () => void
  open: OpenCompany
  stop: () => void
  startup?: boolean
}) {
  const [mode, setMode] = useState(start)
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  const [template, setTemplate] = useState(0)
  const [teams, setTeams] = useState(initial)
  const { purpose, people } = teams[template]
  const update = (change: { purpose?: string; people?: Profile[] }) =>
    setTeams((ts) => ts.map((t, i) => (i === template ? { ...t, ...change } : t)))
  const [size, setSize] = useState<Positions>(16)
  const [model, setModel] = useState(offline)
  const [available, setAvailable] = useState<string[]>([])
  const [finding, setFinding] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const pending = useRef<{ company: string; request: string; command: Command } | undefined>(undefined)
  const choosing = mode === 'Open company'
  const creating = mode === 'New company'
  const last = step === steps.length - 1
  const demo = list.find((s) => s.example && !s.reviewOnly)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    setError('')
    const section = panel.current
    if (section) {
      section.scrollTop = 0
      const target =
        mode === 'New company' && step === 1 ? 'button[aria-pressed="true"]' : 'input,select,button'
      section.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
    }
  }, [mode, step])
  const findModels = useCallback(async () => {
    setFinding(true)
    setStatus('')
    try {
      const installed = (await listModels()).map((entry) => entry.model)
      setAvailable(installed)
      if (!installed.length)
        setStatus('No local models found. Install one in Ollama and refresh, or choose Local rules.')
    } catch {
      setAvailable([])
      setStatus('Could not reach Ollama. Start it on this computer and refresh, or choose Local rules.')
    } finally {
      setFinding(false)
    }
  }, [])
  useEffect(() => {
    if (desktop && last && creating) void findModels()
  }, [last, creating, findModels])
  async function act(fn: () => Promise<Company | null>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const c = await fn()
      if (!c) throw Error('Company unavailable. Reopen the launcher to refresh the list.')
      open(c, await companies())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the company.')
    } finally {
      setBusy(false)
    }
  }
  async function create(command: Command) {
    // The same submission retries with the same identity after an interrupted response.
    if (!pending.current || JSON.stringify(command) !== JSON.stringify(pending.current.command))
      pending.current = { company: uuid(), request: uuid(), command }
    return send({ ...pending.current, expected: 0 })
  }
  function advance(form: HTMLFormElement) {
    setError('')
    if (mode === 'Open backup') {
      const data = new FormData(form)
      void act(async () =>
        create({
          type: 'restore',
          snapshot: await unlock(data.get('file') as File, String(data.get('password') ?? '')),
        }),
      )
      return
    }
    if (!creating) return
    if (!name.trim() || !owner.trim()) return setError('Enter the company name and your name.')
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone.trim() })
    } catch {
      return setError('Enter a time zone such as America/Los_Angeles or UTC.')
    }
    if (step === 2) {
      for (const [index, p] of people.entries()) {
        const valid = CommandSchema.safeParse({ type: 'hire', people: [p] })
        if (!valid.success || p.roles.some((r) => r.trim().toUpperCase() === 'CEO'))
          return setError(
            'Check employee ' +
              (index + 1) +
              '. Include a name, a role other than CEO, a job description and a personality.',
          )
      }
    }
    if (!last) return setStep(step + 1)
    if (model !== offline && !available.includes(model))
      return setError('Select an installed model or Local rules.')
    const command: Command = {
      type: 'create',
      name: name.trim(),
      owner: owner.trim(),
      zone: zone.trim(),
      positions: size,
      ...(purpose.trim() ? { purpose: purpose.trim() } : {}),
      ...(model === offline ? {} : { model }),
      people: people.map((p) => ({ ...p, model })),
    }
    void act(() => create(command))
  }
  return (
    <dialog
      className="setup"
      ref={dialog}
      aria-label={mode}
      onCancel={(ev) => {
        ev.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="titlebar">
        <Icon name={choosing ? 'folder-open' : 'home'} />
        <strong>Agent Office · {mode}</strong>
        <button type="button" className="fw-close" disabled={busy} aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      <form
        onSubmit={(ev) => {
          ev.preventDefault()
          advance(ev.currentTarget)
        }}
      >
        <div className="setupHeading">
          <Icon name={creating ? ['home', 'grid', 'book', 'settings'][step] : 'folder-open'} />
          <h2>
            {creating
              ? [
                  'Set up your company',
                  'Choose an office',
                  'Meet your first team',
                  'Choose how employees work',
                ][step]
              : choosing
                ? 'Open a company'
                : 'Open a backup'}
          </h2>
          {creating && (
            <span>
              Step {step + 1} of {steps.length}
            </span>
          )}
        </div>
        <div className="dialogBody" ref={panel}>
          {choosing && (
            <>
              <div className="companyList">
                {list.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={busy}
                    onClick={() => act(() => snapshot(item.id))}
                  >
                    <Icon name={item.reviewOnly ? 'file' : 'folder'} />
                    <span>{companyLabel(item, list)}</span>
                    <small>
                      {item.reviewOnly
                        ? 'Read only'
                        : item.paused
                          ? 'Paused'
                          : item.example
                            ? 'Offline'
                            : 'Open'}
                    </small>
                  </button>
                ))}
              </div>
              <p>Use another tab for another view of the same company. Changes are shared.</p>
            </>
          )}
          {mode === 'Open backup' && (
            <>
              <p>Open a separate, read-only copy. The working company stays unchanged.</p>
              <label>
                Company file
                <input type="file" name="file" required />
              </label>
              <label>
                Passphrase
                <input type="password" name="password" required minLength={12} />
              </label>
            </>
          )}
          {creating && step === 0 && (
            <>
              <label>
                Company template
                <select
                  aria-label="Company template"
                  value={template}
                  onChange={(ev) => setTemplate(Number(ev.target.value))}
                >
                  {templates.map((t, i) => (
                    <option key={t.name} value={i}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="setupNote">{templates[template].description}</p>
              <div className="setupPair">
                <label>
                  Company name
                  <input value={name} required maxLength={180} onChange={(ev) => setName(ev.target.value)} />
                </label>
                <label>
                  Your name
                  <input
                    value={owner}
                    required
                    maxLength={180}
                    onChange={(ev) => setOwner(ev.target.value)}
                  />
                </label>
              </div>
              <label>
                Company purpose
                <textarea
                  value={purpose}
                  rows={3}
                  maxLength={800}
                  placeholder="What should the team accomplish?"
                  onChange={(ev) => update({ purpose: ev.target.value })}
                />
              </label>
              <p className="setupNote">Optional. Employees receive this in their AI context.</p>
              <label>
                Time zone
                <input value={zone} required maxLength={180} onChange={(ev) => setZone(ev.target.value)} />
              </label>
            </>
          )}
          {creating && step === 1 && (
            <>
              <p>Each office has four conference rooms, shared services and a desk for you as CEO.</p>
              <div className="plans">
                {([16, 32, 64] as const).map((n) => (
                  <button type="button" key={n} aria-pressed={size === n} onClick={() => setSize(n)}>
                    <Mini size={n} />
                    {n} positions
                  </button>
                ))}
              </div>
              <p>{size - 1 - people.length} desks free after setup. You can change the plan later.</p>
            </>
          )}
          {creating && step === 2 && (
            <>
              <p>
                {owner} · CEO · {people.length} {people.length === 1 ? 'employee' : 'employees'}
              </p>
              <StarterTeam people={people} onChange={(people) => update({ people })} />
            </>
          )}
          {creating && last && (
            <>
              <label>
                AI model
                <select
                  aria-label="AI model"
                  value={model}
                  disabled={finding || busy}
                  onChange={(ev) => setModel(ev.target.value)}
                >
                  <option value={offline}>Local rules · No AI</option>
                  {available.map((v) => (
                    <option key={v} value={v}>
                      {modelName(v)}
                    </option>
                  ))}
                  {model !== offline && !available.includes(model) && (
                    <option value={model} disabled>
                      {modelName(model)} · Unavailable
                    </option>
                  )}
                </select>
              </label>
              {desktop && (
                <div className="row">
                  <button type="button" disabled={finding || busy} onClick={findModels}>
                    {finding ? 'Checking Ollama…' : 'Refresh models'}
                  </button>
                </div>
              )}
              {status && <p role="status">{status}</p>}
              {!desktop && (
                <p>The browser edition runs without AI. Open the desktop app to use local Ollama models.</p>
              )}
              <p>
                {model === offline
                  ? 'Local rules can check inventory. Writing, AI replies and management need a model.'
                  : 'This local Ollama model will be connected to the company and assigned to your first employees. No work starts during setup.'}
              </p>
              <p>Change models later in Server Rack and employee profiles.</p>
              <div className="setupReview">
                <strong>{name}</strong>
                <div>
                  {size} positions · {zone}
                </div>
                <div>{owner} · CEO</div>
                {people
                  .map((p, i) => ({ ...p, id: `E-${101 + i}` }))
                  .map((p) => (
                    <div key={p.id}>
                      <span className="shirt" style={{ backgroundColor: p.color }} />
                      {p.name} · {p.roles.join(', ')}
                    </div>
                  ))}
              </div>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <div className="setupFooter">
          {list.length > 0 && (
            <button type="button" className="danger" onClick={stop}>
              Stop all
            </button>
          )}
          {startup && creating && !step && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act(() => (demo ? snapshot(demo.id) : create({ type: 'example' })))}
            >
              Try Northstar
            </button>
          )}
          {startup && (choosing || (creating && !step)) && (
            <button type="button" disabled={busy} onClick={() => setMode('Open backup')}>
              Open backup…
            </button>
          )}
          <span className="space" />
          {choosing && (
            <button type="button" disabled={busy} onClick={() => setMode('New company')}>
              New company…
            </button>
          )}
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          {((creating && step > 0) || mode === 'Open backup') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (creating) setStep(step - 1)
                else setMode(start)
              }}
            >
              Back
            </button>
          )}
          {!choosing && (
            <button type="submit" disabled={busy || (last && finding)} className="primary">
              {busy
                ? 'Opening…'
                : mode === 'Open backup'
                  ? 'Open read-only'
                  : last
                    ? 'Create company'
                    : 'Next'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
