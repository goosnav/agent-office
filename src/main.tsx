import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import { download } from './browser/backup'
import { Rail, savedWorkspace } from './browser/CommandDesk'
import {
  companies,
  companyIssues,
  connect,
  desktop,
  pollSnapshot,
  preference,
  quit,
  save,
  snapshot,
  stopAll,
  tabPreference,
} from './browser/client'
import { Dialogs } from './browser/Dialogs'
import { Glyph } from './browser/Glyph'
import { Home } from './browser/Home'
import UsageButton from './browser/UsageButton'
import { Inspector } from './browser/Inspector'
import { MeetingCaption } from './browser/Meetings'
import { companyLabel, type OpenCompany, Setup, savedCompany } from './browser/Setup'
import { attempt, Heading, Icon, OfficeContext, status, workFor } from './browser/shared'
import { checklist } from './core/checklist'
import { exportCompanyTemplate } from './core/companyTemplate'
import { file } from './core/records'
import { isHosted, isPlan } from './core/source'
import { human, roster } from './core/team'
import type { Summary } from './core/transaction'
import type { Command, Company } from './core/types'
import Floor from './views/Floor'
import { canJoinMeeting, meetingRoom } from './views/meetingTravel'
import type { ViewProps } from './views/spatialPlan'
import './office.css'

const Office = lazy(() => import('./views/Office'))
const Logic = lazy(() => import('./views/Logic'))
const modes = [
  { label: '3D office', icon: 'building' },
  { label: '2D office', icon: 'grid' },
  { label: 'Logic', icon: 'circuit' },
]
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
  issues: initialIssues,
  home,
  openCompany,
}: {
  home: () => void
  openCompany: OpenCompany
  initial: Company
  list: Summary[]
  issues: Awaited<ReturnType<typeof companyIssues>>
}) {
  const [issues, setIssues] = useState(initialIssues)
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
  const [mode, switchMode] = useState(() => {
    const saved = Number(tabPreference('view') ?? 1)
    return modes[saved] ? saved : 1
  })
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
    [connectionError, setConnectionError] = useState(''),
    [pendingSave, setPendingSave] = useState(''),
    [closed, close] = useState(false)
  const connected = !connectionError
  const [group, setGroup] = useState<string[]>([]),
    [copies, setCopies] = useState(false)
  const [switching, setSwitching] = useState(0)
  const busy = useRef(false),
    active = useRef(c.id),
    selection = useRef(0)
  // Revoke this view's outstanding selections and callbacks when it leaves
  // the screen. Requests already sent still belong to their original office.
  useLayoutEffect(() => {
    active.current = initial.id
    return () => {
      active.current = ''
      selection.current++
    }
  }, [initial.id])
  const e = roster(c).find((p) => p.id === selected) ?? human(c)
  const count = checklist(c).filter((x) => !x.done && x.stage !== 'unknown').length
  const briefings = c.memos.filter((m) => m.context?.kind === 'briefing' && m.state === 'waiting').length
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
    if (mode === 0 && !dialog && key === 'work') {
      show('canvas')
      modal('Office commands')
      inspect(key)
      return
    }
    if (dialog === 'Office commands') {
      if (key === 'canvas') modal('')
      else {
        if (key === 'assign') {
          setGroup([])
          setCopies(false)
        }
        inspect(key)
      }
      return
    }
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
  function modal(name: string) {
    selection.current++
    if (name === 'Office commands') inspect(savedWorkspace(c.id))
    setDialog(name)
  }
  async function switchCompany(id: string) {
    const token = ++selection.current
    setSwitching(token)
    try {
      const next = await snapshot(id)
      if (next && token === selection.current) {
        if (next.id === c.id) update(next)
        else openCompany(next, all)
      }
    } catch (err) {
      if (token === selection.current) error((err as Error).message)
    } finally {
      setSwitching((current) => (current === token ? 0 : current))
    }
  }
  async function write(command: Command, saved?: (event: Company['events'][number]) => void) {
    if (active.current !== c.id) return false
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
      const { snapshot: next, event } = await save({
        company: c.id,
        expected: c.revision,
        command,
      })
      if (active.current !== next.id) return false
      update(next)
      if (command.type === 'meet' && mode === 0 && writingFrom === locationKey.current) {
        const booked = /^Called meeting · (R-\d+) · /.exec(event.description)?.[1]
        const m = next.meetings?.find((item) => item.id === booked)
        if (m && canJoinMeeting(next, m)) {
          visitMeeting({ room: meetingRoom(next, m), id: m.id, key: Date.now() })
          show('canvas')
          setDialog('')
        }
      }
      if (command.type === 'rename') setAll(await companies())
      if (writingFrom !== locationKey.current) return false
      saved?.(event)
      return true
    } catch (err) {
      if (active.current === c.id) error((err as Error).message)
      return false
    } finally {
      busy.current = false
    }
  }
  const issue = write
  function emergencyStop() {
    attempt(async () => {
      await stopAll()
      setIssues((items) => items.filter((i) => !i.pendingStop))
      const next = await snapshot(c.id)
      if (next) update(next)
      error('All companies stopped.')
    }, error)
  }
  useEffect(() => {
    if (closed) return
    let stale = false,
      reading = false
    const timer = setInterval(
      async () => {
        if (reading || busy.current) return
        reading = true
        try {
          const { saved, pendingSave } = await pollSnapshot(c.id, c.revision)
          if (stale) return
          setPendingSave(pendingSave)
          if (saved) update(saved)
          setConnectionError('')
        } catch (err) {
          if (
            !stale &&
            err instanceof Error &&
            ['This company no longer exists.', 'Company not found.'].includes(err.message)
          )
            return home()
          if (!stale)
            setConnectionError(
              err instanceof Error && !(err instanceof TypeError)
                ? err.message
                : 'Reopen the launcher to reconnect.',
            )
        } finally {
          reading = false
        }
      },
      c.memos.some((m) => !m.profile && (m.state === 'waiting' || m.state === 'running')) ? 260 : 650,
    )
    return () => {
      stale = true
      clearInterval(timer)
    }
  }, [c.id, c.revision, c.memos, closed, update, home])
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
      'Company home': home,
      'New company…': () => modal('New company'),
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
      'Stop all': emergencyStop,
    },
    Edit: {
      'Hire employee…': () => open('hire'),
      'Manage employee': () => open('manage'),
      'Assign work': () => open('assign'),
      'Floor plan': () => open('plan'),
    },
    View: {
      ...Object.fromEntries(modes.map(({ label }, i) => [label, () => change(i)])),
      Directory: () => open('directory'),
      'Open in new tab': () => {
        const next = window.open(location.href, '_blank')
        if (next) next.opener = null
        else error('Allow a new tab for Agent Office or duplicate this tab in your browser.')
      },
      Appearance: () => modal('Appearance'),
    },
    Tools: {
      'Inventory…': () => open('inventory'),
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
          setDialog('')
          visitMeeting({ room, id, key: Date.now() })
          show('canvas')
        },
        switchEmployee: (id) => select(id, 'manage'),
        error,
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
          <button
            type="button"
            className="brand"
            title="Company home"
            aria-label="Agent Office home"
            onClick={home}
          >
            <Icon name="chimera" />
            <span>Agent Office</span>
          </button>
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
                      {label === 'Stop all' && <Glyph name="stop" />}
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
          {!c.reviewOnly && (
            <button
              type="button"
              className={c.paused ? 'companyRun' : 'companyRun danger'}
              disabled={!connected || !!switching}
              title={`${c.paused ? 'Activate' : 'Stop'} ${c.name}`}
              onClick={() =>
                issue({
                  type: 'pause',
                  value: !c.paused,
                  ...(desktop && c.paused && !c.example ? { bootstrap: true } : {}),
                })
              }
            >
              <Glyph name={c.paused ? 'resume' : 'stop'} />
              {c.paused ? 'Activate' : 'Stop'}
            </button>
          )}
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
            {modes.map(({ label, icon }, i) => (
              <button type="button" key={label} aria-pressed={i === mode} onClick={() => change(i)}>
                <Icon name={icon} />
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
        </div>
        {!connected && (
          <div className="notice" role="alert">
            Disconnected. Showing saved revision {c.revision}. {connectionError}
          </div>
        )}
        {connected && pendingSave && (
          <div className="notice" role="alert">
            {pendingSave}
          </div>
        )}
        {issues.length > 0 && (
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
            <button type="button" onClick={() => setIssues([])}>
              Dismiss
            </button>
          </div>
        )}
        {message && message !== connectionError && dialog !== 'Office commands' && (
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
        <main className="fw-canvas workbench">
          {dialog !== 'Office commands' && <Rail inOffice={mode === 0} />}
          <div className="panel canvas" inert={mode === 0 && panel !== 'canvas'}>
            <Heading>
              <Icon name={modes[mode].icon} />
              {c.name} / {modes[mode].label}
              <span className="space" />
              <span className="companyState">
                {c.reviewOnly
                  ? 'Read-only backup'
                  : c.paused
                    ? 'Paused'
                    : c.example
                      ? 'Offline example'
                      : desktop
                        ? 'Local runner'
                        : 'Browser only'}
              </span>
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
                      message={message}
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
            {dialog !== 'Office commands' && <Inspector inOffice={mode === 0} />}
          </Boundary>
        </main>
        <footer className="status">
          <span>
            {!connected ? 'Offline' : pendingSave ? 'Save pending' : 'Synced'} · Rev {c.revision}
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
          <span>
            {c.turns.filter((t) => t.status === 'running').length} working
            {briefings > 0 && ` · ${briefings} briefing${briefings === 1 ? '' : 's'} queued`}
          </span>
          <span className="space" />
          <UsageButton />
          <span className="wide">
            {c.models.some(isHosted) || c.models.some(isPlan) ? 'Hosted AI' : 'Local processing'}
          </span>
        </footer>
        {dialog === 'New company' || dialog === 'Open backup' ? (
          <Setup start={dialog} list={all} close={() => modal('')} open={openCompany} />
        ) : (
          dialog && dialog !== 'Office commands' && <Dialogs dialog={dialog} close={() => modal('')} />
        )}
      </div>
    </OfficeContext.Provider>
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
    const selected = tabPreference('company')
    const remembered = list.find((a) => a.id === selected)
    const existing = remembered ?? (!selected && !issues.length && live.length === 1 ? live[0] : undefined)
    function home() {
      tabPreference('company', 'home')
      root.render(<Home issues={issues} open={open} />)
    }
    const open: OpenCompany = (initial, updated) => {
      tabPreference('company', initial.id)
      const unresolved = issues.filter((i) => !updated.some((item) => item.id === i.id))
      // Scope the entire office, including alerts, dialogs and pending writes,
      // to one company even when names and employee IDs are identical.
      root.render(
        <App
          key={initial.id}
          home={home}
          openCompany={open}
          initial={initial}
          list={updated}
          issues={unresolved}
        />,
      )
    }
    if (existing) {
      const initial = await snapshot(existing.id)
      if (!initial) throw Error('Company unavailable.')
      open(initial, list)
    } else if (selected === 'home' || issues.length || list.some(savedCompany)) home()
    else root.render(<Home setup issues={issues} open={open} />)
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
