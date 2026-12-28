import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { download } from './browser/backup'
import {
  companies,
  companyIssues,
  connect,
  desktop,
  preference,
  quit,
  send,
  snapshot,
  stopAll,
  tabPreference,
  uuid,
} from './browser/client'
import { Dialogs } from './browser/Dialogs'
import { Glyph } from './browser/Glyph'
import { Inspector } from './browser/Inspector'
import { MeetingCaption } from './browser/Meetings'
import { companyLabel, type OpenCompany, Setup, savedCompany } from './browser/Setup'
import {
  attempt,
  ClosePanel,
  escalations,
  Heading,
  Icon,
  OfficeContext,
  pending,
  status,
  useOffice,
  workFor,
} from './browser/shared'
import { ownerReviews } from './core/approvals'
import { exportCompanyTemplate } from './core/companyTemplate'
import { file } from './core/inventory'
import { isHosted, isPlan } from './core/source'
import { directory, human, roster } from './core/team'
import type { Summary } from './core/transaction'
import type { Command, Company } from './core/types'
import Floor from './views/Floor'
import { meetingRoom } from './views/meetingTravel'
import type { ViewProps } from './views/spatialPlan'
import './office.css'

const Office = lazy(() => import('./views/Office'))
const Logic = lazy(() => import('./views/Logic'))
const modes = ['Office', 'Floor', 'Logic']
const places = [
  ['work', 'My work', 'check'],
  ['history', 'Assignments', 'copy'],
  ['performance', 'Performance', 'grid'],
  ['management', 'Management', 'tree'],
  ['files', 'File Room', 'folder'],
  ['library', 'Library', 'book'],
  ['mail', 'Mail', 'mail'],
  ['meetings', 'Meetings', 'monitor'],
  ['board', 'Corkboard', 'star'],
  ['connections', 'Server Rack', 'settings'],
  ['tools', 'Supply Corner', 'grid'],
  ['cases', 'Reception', 'home'],

  ['activity', 'Activity', 'file'],
  ['plan', 'Floor plan', 'tree'],
]
function Rail({ inOffice }: { inOffice: boolean }) {
  const { c, e, section, select, open } = useOffice()
  const [query, Q] = useState('')
  const shown = directory(c, query)
  const found = places.filter(([, label]) => label.toLowerCase().includes(query.toLowerCase()))
  return (
    <nav className="panel rail" aria-label="Directory">
      <Heading>
        Directory · {roster(c).length}/{c.positions}
        <ClosePanel inOffice={inOffice} />
      </Heading>
      <div className="find">
        <Icon name="search" />
        <input
          type="search"
          id="find"
          aria-label="Find"
          placeholder="Name, role or desk"
          value={query}
          onChange={(ev) => Q(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') {
              if (shown.length) select(shown[0].id)
              else if (found.length) open(found[0][0])
            }
          }}
        />
      </div>
      <div className="staff">
        {shown.map((p) => (
          <button
            className="entry"
            type="button"
            key={p.id}
            aria-current={p === e}
            onClick={() => select(p.id)}
          >
            <span className="shirt" style={{ backgroundColor: p.color }} />
            <span>
              {p.name}
              {shown.some((other) => other !== p && other.name === p.name) && ` · ${p.id}`}
              <small>{p.roles.join(', ')}</small>
            </span>
            <span>{p.station}</span>
          </button>
        ))}
        {!shown.length && <p>No employee found.</p>}
      </div>
      <div className="hire">
        <button type="button" title="Hire an employee" onClick={() => open('hire')}>
          <Glyph name="add" /> Hire employee…
        </button>
      </div>
      <Heading>Company</Heading>
      <div className="places">
        {found.map(([k, label, icon]) => (
          <button
            type="button"
            className="entry"
            aria-current={section === k}
            key={k}
            onClick={() => open(k)}
          >
            {k === 'mail' ? (
              <Glyph name="mail" />
            ) : k === 'meetings' ? (
              <Glyph name="meeting" />
            ) : k === 'plan' ? (
              <Glyph name="map" />
            ) : (
              <Icon name={icon} />
            )}
            {label}
          </button>
        ))}
      </div>
    </nav>
  )
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <section>View unavailable. Choose another view or reopen this one.</section>
    ) : (
      this.props.children
    )
  }
}
function App({
  initial,
  list,
  issues,
}: {
  initial: Company
  list: Summary[]
  issues: Awaited<ReturnType<typeof companyIssues>>
}) {
  const [showIssues, setShowIssues] = useState(!!issues.length)
  const [c, setCompany] = useState(initial),
    [all, setAll] = useState(list)
  useEffect(() => {
    tabPreference('company', c.id)
    document.title = `${c.name} · Agent Office`
  }, [c.id, c.name])
  useEffect(() => {
    const refresh = () => attempt(async () => setAll(await companies()), error)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const [mode, switchMode] = useState(Number(tabPreference('view') ?? 1))
  const [meetingVisit, visitMeeting] = useState<{ room: string; key: number; id: string }>()
  const leaveMeeting = useCallback(() => visitMeeting(undefined), [])
  const [selected, choose] = useState(
    tabPreference(`${c.id}/selection`) ?? (c.example ? 'E-17' : human(c).id),
  )
  const [section, inspect] = useState('progress'),
    [panel, show] = useState('canvas')
  const [menu, setMenu] = useState(''),
    [dialog, setDialog] = useState('')
  const [message, error] = useState(''),
    [connected, online] = useState(true),
    [closed, close] = useState(false)
  const [group, setGroup] = useState<string[]>([]),
    [copies, setCopies] = useState(false)
  const [switching, setSwitching] = useState(0)
  const busy = useRef(false),
    active = useRef(c.id),
    selection = useRef(0)
  const e = roster(c).find((p) => p.id === selected) ?? human(c)
  const count = pending(c).length + escalations(c).length + ownerReviews(c).length
  const locationKey = useRef('')
  locationKey.current = [c.id, e.id, section].join('/')
  const update = useCallback((next: Company) => {
    if (next.id !== active.current) return
    setCompany((prev) => (prev.id !== next.id || prev.revision < next.revision ? next : prev))
  }, [])
  // Only an explicit interaction covers the walkable view. Keep the same
  // office and camera mounted while a conversation or service is open.
  useEffect(() => {
    if (mode !== 0 || dialog || closed) return
    const selector =
      panel === 'canvas'
        ? '.ao-map canvas'
        : panel === 'directory'
          ? '#find'
          : '.inspector .commands button[aria-pressed="true"], .inspector .inspectScroll button, .inspector .inspectScroll input'
    const target = document.querySelector<HTMLElement>(selector)
    target?.focus({ preventScroll: true })
  }, [mode, panel, dialog, closed])
  function open(key: string) {
    if (key === 'canvas' || key === 'directory') {
      show(key)
      return
    }
    if (key === 'assign') {
      setGroup([])
      setCopies(false)
    }
    inspect(key)
    show('inspector')
  }
  function select(id: string, destination = mode === 0 ? 'talk' : 'progress') {
    tabPreference(`${c.id}/selection`, id)
    choose(id)
    open(destination)
  }
  function change(index: number) {
    tabPreference('view', String(index))
    visitMeeting(undefined)
    switchMode(index)
    show('canvas')
  }
  function load(next: Company) {
    visitMeeting(undefined)
    selection.current++
    active.current = next.id
    tabPreference('company', next.id)
    choose(tabPreference(`${next.id}/selection`) ?? (next.example ? 'E-17' : human(next).id))
    setCompany(next)
    inspect('progress')
    show('canvas')
    error('')
    online(true)
    setGroup([])
  }
  function modal(name: string) {
    selection.current++
    setDialog(name)
  }
  async function switchCompany(id: string) {
    const token = ++selection.current
    setSwitching(token)
    try {
      const next = await snapshot(id)
      if (next && token === selection.current) load(next)
    } catch (err) {
      if (token === selection.current) error((err as Error).message)
    } finally {
      setSwitching((current) => (current === token ? 0 : current))
    }
  }
  async function write(command: Command) {
    if (c.reviewOnly || !connected) {
      error(
        c.reviewOnly
          ? 'Backups are read-only. Switch to the working company to make changes.'
          : 'Reconnect to the runner before making changes.',
      )
      return false
    }
    if (busy.current) {
      error('Another change is saving. Try again when it finishes.')
      return false
    }
    const writingFrom = locationKey.current
    busy.current = true
    error('')
    try {
      const next = await send({
        company: c.id,
        request: uuid(),
        expected: c.revision,
        command,
      })
      if (active.current !== next.id) return false
      update(next)
      if (command.type === 'meet' && mode === 0 && writingFrom === locationKey.current) {
        const m = next.meetings?.at(-1)
        if (m) {
          visitMeeting({ room: meetingRoom(next, m), id: m.id, key: Date.now() })
          show('canvas')
        }
      }
      if (command.type === 'rename') setAll(await companies())
      return writingFrom === locationKey.current
    } catch (err) {
      if (active.current === c.id) error((err as Error).message)
      return false
    } finally {
      busy.current = false
    }
  }
  const issue = (command: Command) => write(command)
  function stop() {
    attempt(async () => {
      await stopAll()
      const next = await snapshot(c.id)
      if (next) update(next)
      error('All companies paused. Resume each company separately.')
    }, error)
  }
  useEffect(() => {
    if (closed) return
    let stale = false,
      reading = false
    const timer = setInterval(async () => {
      if (reading || busy.current) return
      reading = true
      try {
        const next = await snapshot(c.id, c.revision)
        if (stale) return
        if (next) update(next)
        online(true)
      } catch {
        if (!stale) online(false)
      } finally {
        reading = false
      }
    }, 650)
    return () => {
      stale = true
      clearInterval(timer)
    }
  }, [c.id, c.revision, closed, update])
  useEffect(() => {
    function key(ev: KeyboardEvent) {
      if (dialog || closed) return
      if (ev.key === 'Escape') {
        if (ev.repeat) return
        if (menu) setMenu('')
        else if (mode === 0 && panel === 'canvas') {
          ev.preventDefault()
          modal('Office commands')
        } else show('canvas')
        return
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault()
        if (!ev.repeat) modal('Save company')
        return
      }
      if (ev.target instanceof Element && ev.target.closest('input,select,textarea,[contenteditable=true]'))
        return
      if (ev.ctrlKey && ev.key.toLowerCase() === 'f') {
        ev.preventDefault()
        show('directory')
        requestAnimationFrame(() => document.getElementById('find')?.focus())
        return
      }
      if (ev.shiftKey && ev.key === 'F10') {
        ev.preventDefault()
        open('progress')
        requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.commands button')?.focus())
      }
      if (!ev.ctrlKey && !ev.altKey && !ev.metaKey && /^[123]$/.test(ev.key) && preference('keys') !== 'off')
        change(Number(ev.key) - 1)
    }
    function clear(ev: MouseEvent) {
      if (!(ev.target as Element)?.closest('.menus')) setMenu('')
    }
    document.addEventListener('keydown', key)
    document.addEventListener('click', clear)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('click', clear)
    }
  })
  if (closed) return <div className="window ended">Runner closed. Open Agent Office again to resume.</div>
  const props: ViewProps = {
    company: c,
    meetingVisit,
    selected: e.id,
    select,
    open,
    onError: error,
    move: (id, station) => issue({ type: 'move', id, station }),
    assign: (ids, many) => {
      choose(ids[0])
      open('assign')
      setGroup(ids)
      setCopies(many)
    },
    reassign: (from, to) => {
      const j = workFor(c, from).find((j) => j.owner === from && !j.report)
      if (j) issue({ type: 'reassign', id: j.id, owner: to })
      else error('No open assignment to transfer.')
    },
    task: (id) => {
      const job = workFor(c, id)[0],
        p = c.employees.find((v) => v.id === id) ?? e
      return {
        title: job?.title ?? p.roles[0],
        status: status(c, p),
        blocked: !!job && ['blocked', 'approval', 'target'].includes(job.stage),
        report: job?.report
          ? file(c, job.report).name === 'stock.csv'
            ? file(c, job.report)
                .body.split('\n')[1]
                ?.split(',')
                .slice(2)
                .map((value, index) => `${value} ${['available', 'incoming', 'target', 'short'][index]}`)
                .join(' · ')
            : file(c, job.report).name
          : undefined,
      }
    },
  }
  const menus: Record<string, Record<string, () => void>> = {
    File: {
      'New company…': () => modal('New company'),
      'Open company…': () => modal('Open company'),
      'Company details…': () => modal('Company details'),
      'Save company…': () => modal('Save company'),
      'Save as template': () => {
        try {
          const filename =
            c.name
              .replace(/[^\p{L}\p{N}_ -]/gu, '_')
              .slice(0, 64)
              .trim() || 'Company'
          download(
            `${filename}.office-template.json`,
            new Blob([exportCompanyTemplate(c)], { type: 'application/json' }),
          )
        } catch (err) {
          error(err instanceof Error ? err.message : 'Unable to save the company template.')
        }
      },
      'Back up company…': () => modal('Back up company'),
      'Open ZIP or backup…': () => modal('Open backup'),
      'File Room': () => open('files'),
    },
    Edit: {
      'Hire employee…': () => open('hire'),
      'Manage employee': () => open('manage'),
      'Assign work': () => open('assign'),
      'Floor plan': () => open('plan'),
    },
    View: {
      Office: () => change(0),
      Floor: () => change(1),
      Logic: () => change(2),
      Directory: () => open('directory'),
      'Open in new tab': () => {
        const next = window.open(location.href, '_blank')
        if (next) next.opener = null
        else error('Allow a new tab for Agent Office or duplicate this tab in your browser.')
      },
      Appearance: () => modal('Appearance'),
    },
    Tools: {
      'Server Rack': () => open('connections'),
      'Supply Corner': () => open('tools'),
      Activity: () => open('activity'),
    },
    Help: { 'Using Agent Office': () => modal('Help') },
  }
  if (desktop) {
    menus.File[c.background ? 'Turn off background work' : 'Keep working after close'] = () =>
      issue({ type: 'background', value: !c.background })
    menus.File['Quit runner'] = () => {
      if (
        confirm(
          'Quit the local runner? This interrupts active turns and suspends all schedules until relaunch.',
        )
      )
        attempt(async () => {
          await quit()
          close(true)
        }, error)
    }
  }
  return (
    <OfficeContext.Provider
      value={{
        c,
        e,
        section,
        send: issue,
        open,
        select,
        joinMeeting: (room, id) => {
          if (mode === 2) change(0)
          visitMeeting({ room, id, key: Date.now() })
          show('canvas')
        },
        switchEmployee: (id) => select(id, 'manage'),
        error,
        stop,
        group,
        copies,
      }}
    >
      <div
        className="window shell"
        aria-busy={!!switching}
        data-panel={panel}
        data-office={mode === 0 || undefined}
      >
        <header className="menus">
          <div className="brand">
            <Icon name="home" />
            Agent Office
          </div>
          {Object.entries(menus).map(([name, actions]) => (
            <div key={name}>
              <button
                type="button"
                aria-expanded={menu === name}
                onClick={() => setMenu(menu === name ? '' : name)}
              >
                {name}
              </button>
              {menu === name && (
                <div className="menu">
                  {Object.entries(actions).map(([label, fn]) => (
                    <button
                      type="button"
                      key={label}
                      onClick={() => {
                        setMenu('')
                        fn()
                      }}
                    >
                      {(label === 'New company…' || label === 'Hire employee…') && <Glyph name="add" />}
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
          <span className="space" />
          <button
            type="button"
            className="appearance iconButton"
            aria-label="Appearance"
            title="Appearance"
            onClick={() => modal('Appearance')}
          >
            <Icon name="palette" />
          </button>
          <button type="button" className="danger" onClick={stop}>
            <Glyph name="stop" /> Stop all
          </button>
        </header>
        <div className="toolbar mainbar">
          <select
            aria-label="Company"
            value={c.id}
            onChange={(ev) => {
              const id = ev.target.value
              if (id === 'new') modal('New company')
              else void switchCompany(id)
            }}
          >
            {all
              .filter((a) => savedCompany(a) || a.id === c.id)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {companyLabel(a, all)}
                </option>
              ))}
            <option value="new">New company…</option>
          </select>
          <button
            className="iconButton"
            type="button"
            title="New company"
            aria-label="New company"
            onClick={() => modal('New company')}
          >
            <Glyph name="add" />
          </button>
          <button
            type="button"
            aria-label="Save company"
            title="Save company ZIP (Ctrl+S)"
            className="iconButton saveCompany"
            onClick={() => modal('Save company')}
          >
            <Icon name="save" />
          </button>
          <span className="rule" />
          <div className="tabs">
            {modes.map((label, i) => (
              <button type="button" key={label} aria-pressed={i === mode} onClick={() => change(i)}>
                <Icon name={['monitor', 'grid', 'tree'][i]} />
                {label}
              </button>
            ))}
          </div>
          {mode === 0 ? (
            <button
              type="button"
              className="iconButton officeCommands"
              aria-label="Office commands"
              aria-haspopup="dialog"
              title="Office commands and controls (Esc)"
              onClick={() => {
                show('canvas')
                modal('Office commands')
              }}
            >
              <Glyph name="manage" />
            </button>
          ) : (
            <button className="mobileOnly" type="button" onClick={() => show('directory')}>
              Directory
            </button>
          )}
          <span className="space" />
          <button type="button" onClick={() => open('work')}>
            <Icon name="check" />
            My work ({count})
          </button>
          {!c.reviewOnly && (
            <button
              type="button"
              className="iconButton"
              title={c.paused ? 'Resume company' : 'Pause company'}
              aria-label={c.paused ? 'Resume company' : 'Pause company'}
              onClick={() => issue({ type: 'pause', value: !c.paused })}
            >
              <Glyph name={c.paused ? 'resume' : 'pause'} />
            </button>
          )}
        </div>
        {!connected && (
          <div className="notice" role="alert">
            Disconnected. Showing saved revision {c.revision}. Reopen the launcher to reconnect.
          </div>
        )}
        {showIssues && (
          <div role="alert" className="notice">
            <details open>
              <summary>
                Could not open {issues.length} {issues.length === 1 ? 'company' : 'companies'}. Other
                companies are available.
              </summary>
              {issues.map((problem) => (
                <p key={problem.id}>
                  {problem.id}.sqlite · {problem.message}
                </p>
              ))}
            </details>
            <button type="button" onClick={() => setShowIssues(false)}>
              Dismiss
            </button>
          </div>
        )}
        {message && (
          <div role="alert" className="notice">
            {message}
            <button type="button" onClick={() => error('')}>
              Dismiss
            </button>
          </div>
        )}
        {c.allHands && (
          <div className="notice">
            <strong>All hands</strong> {c.memos.filter((m) => m.kind === 'address').at(-1)?.body}
            <button type="button" onClick={() => open('meetings')}>
              Meetings
            </button>
          </div>
        )}
        <main className="fw-canvas workbench" key={c.id}>
          <Rail inOffice={mode === 0} />
          <div className="panel canvas" inert={mode === 0 && panel !== 'canvas'}>
            <Heading>
              <Icon name={['monitor', 'grid', 'tree'][mode]} />
              {c.name} / {modes[mode]}
              <span className="space" />
              {c.reviewOnly
                ? 'Read-only backup'
                : c.paused
                  ? 'Paused'
                  : c.example
                    ? 'Offline example'
                    : desktop
                      ? 'Local runner'
                      : 'Browser only'}
            </Heading>
            <div className="viewport">
              <Boundary key={mode}>
                <Suspense
                  fallback={
                    <div className="fw-progress" aria-busy="true">
                      Loading view…
                    </div>
                  }
                >
                  {mode === 0 ? (
                    <Office
                      {...props}
                      covered={panel !== 'canvas' || (!!dialog && dialog !== 'Office commands') || !!menu}
                      commands={dialog === 'Office commands'}
                      onCommands={(value) => {
                        if (!value || (!dialog && !menu && panel === 'canvas'))
                          modal(value ? 'Office commands' : '')
                      }}
                    />
                  ) : mode === 1 ? (
                    <Floor {...props} />
                  ) : (
                    <Logic {...props} send={issue} />
                  )}
                </Suspense>
              </Boundary>
              {meetingVisit && panel === 'canvas' && (
                <MeetingCaption id={meetingVisit.id} leave={leaveMeeting} />
              )}
            </div>
          </div>
          {mode === 0 && panel !== 'canvas' && (
            <button
              type="button"
              className="scene-backdrop"
              aria-label="Return to office"
              onClick={() => open('canvas')}
              tabIndex={-1}
            />
          )}
          <Boundary key={section}>
            <Inspector inOffice={mode === 0} />
          </Boundary>
        </main>
        <footer className="status">
          <span>
            {connected ? 'Synced' : 'Offline'} · Rev {c.revision}
          </span>
          <span>
            {c.paused
              ? 'Paused'
              : c.allHands
                ? 'All hands'
                : desktop
                  ? c.background
                    ? 'Background on'
                    : 'While open'
                  : 'Browser only'}
          </span>
          <span>{c.turns.filter((t) => t.status === 'running').length} working</span>
          <span className="space" />
          <span>
            {c.models.some(isHosted) || c.turns.some((t) => isHosted(t.model))
              ? 'API costs billed separately'
              : c.models.some(isPlan)
                ? 'CLI plan'
                : `${c.example ? 'Simulated spend' : 'Spent'} $${(c.spent / 100).toFixed(2)}`}
          </span>
          <span className="wide">
            {c.models.some(isHosted) || c.models.some(isPlan) ? 'Hosted AI' : 'Local processing'}
          </span>
        </footer>
        {dialog === 'New company' || dialog === 'Open company' || dialog === 'Open backup' ? (
          <Setup
            start={dialog}
            list={all}
            close={() => modal('')}
            stop={stop}
            open={(next, updated) => {
              setAll(updated)
              load(next)
              modal('')
            }}
          />
        ) : (
          dialog && dialog !== 'Office commands' && <Dialogs dialog={dialog} close={() => modal('')} />
        )}
      </div>
    </OfficeContext.Provider>
  )
}
type Issues = Awaited<ReturnType<typeof companyIssues>>
function Welcome({ list, issues, open }: { list: Summary[]; issues: Issues; open: OpenCompany }) {
  const [dialog, show] = useState<'New company' | 'Open company' | ''>(
    list.some(savedCompany) ? 'Open company' : 'New company',
  )
  const [message, notice] = useState('')
  const [closed, close] = useState(false)
  if (closed) return <div className="window ended">Runner closed. Open Agent Office again to resume.</div>
  function stop() {
    void attempt(async () => {
      await stopAll()
      show('')
      notice('All companies paused.')
    }, notice)
  }
  return (
    <>
      {!dialog && (
        <section className="window welcome">
          <h1>
            <Icon name="home" /> Agent Office
          </h1>
          <button type="button" className="primary" onClick={() => show('New company')}>
            <Glyph name="add" /> New company…
          </button>
          {list.some(savedCompany) && (
            <button type="button" onClick={() => show('Open company')}>
              <Icon name="folder-open" /> Open company…
            </button>
          )}
          {list.some(savedCompany) && (
            <button type="button" className="danger" onClick={stop}>
              <Glyph name="stop" /> Stop all
            </button>
          )}
          {desktop && (
            <button
              type="button"
              onClick={() =>
                attempt(async () => {
                  await quit()
                  close(true)
                }, notice)
              }
            >
              Quit runner
            </button>
          )}
          {issues.map((issue) => (
            <p key={issue.id}>{issue.message}</p>
          ))}
          {message && <p role="alert">{message}</p>}
        </section>
      )}
      {dialog && <Setup start={dialog} list={list} close={() => show('')} open={open} stop={stop} startup />}
    </>
  )
}
async function start() {
  const node = document.getElementById('root')
  if (!node) return
  const root = createRoot(node)
  try {
    await connect()
    const issues = await companyIssues()
    const list = await companies()
    const live = list.filter((a) => !a.example && !a.reviewOnly)
    const remembered = list.find((a) => a.id === tabPreference('company'))
    const existing = remembered ?? (live.length === 1 ? live[0] : undefined)
    const open: OpenCompany = (initial, updated) => {
      tabPreference('company', initial.id)
      root.render(<App initial={initial} list={updated} issues={issues} />)
    }
    if (existing) {
      const initial = await snapshot(existing.id)
      if (!initial) throw Error('Company unavailable.')
      open(initial, list)
    } else root.render(<Welcome list={list} issues={issues} open={open} />)
  } catch (err) {
    root.render(
      <section className="ended">
        <h1>Agent Office</h1>
        <p>{(err as Error).message}</p>
        <button type="button" onClick={() => location.reload()}>
          Retry
        </button>
      </section>,
    )
  } finally {
    node.removeAttribute('aria-busy')
  }
}
start()
