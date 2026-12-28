import { lazy, Suspense, useEffect, useState } from 'react'
import { nativeAllowed } from '../core/nativeTurn'
import { decorNotice } from '../core/decor'
import { planWaitFor } from '../core/planWait'
import { seats } from '../core/seats'
import { isHosted } from '../core/source'
import { availableForInternalWork, offline } from '../core/team'
import { Approvals } from './Approvals'
import Capacity from './Budget'
import Catalog from './Catalog'
import Chat from './Chat'
import { desktop, missingSources, workspace } from './client'
import { Glyph } from './Glyph'
import { Mail, Messages } from './Mail'
import Management from './Management'
import Meetings from './Meetings'
import { ModelSource } from './ModelSource'
import { People, Plan } from './People'
import { Performance } from './Performance'
import { ClosePanel, Heading, modelName, status, turnLabel, useDraft, useOffice, when } from './shared'
import Targets from './Targets'
import { Assignment, Files, JobDetail, Progress } from './Work'

const Portrait = lazy(() => import('../views/spatialPreview'))
function ModelControls() {
  const { c, send, open } = useOffice()
  const [model, select] = useState(offline)
  const [checking, setChecking] = useState(false)
  const [access, setAccess] = useState('')
  const eligible = desktop && !c.example && !c.reviewOnly && nativeAllowed(c)
  useEffect(() => {
    if (!eligible) return
    let active = true
    workspace(c.id).then(
      (result) => {
        if (active) setAccess(result.machineAccess ? c.id : '')
      },
      () => {
        if (active) setAccess('')
      },
    )
    return () => {
      active = false
    }
  }, [c.id, eligible])
  const [unavailable, setMissing] = useState<string[]>([])
  const missing = unavailable.filter((id) => !planWaitFor(c, id))
  useEffect(() => {
    if (!desktop || c.example || c.reviewOnly || !c.models.some(isHosted)) {
      setMissing([])
      return
    }
    let active = true
    missingSources(c.id).then(
      (list) => {
        if (active) setMissing(list)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [c.id, c.models, c.reviewOnly, c.example])
  return (
    <section>
      {!desktop || c.example ? (
        <p>
          {c.example
            ? 'Northstar is an isolated example. Create a company to connect models.'
            : 'Use the desktop edition for model connections and unattended work.'}
        </p>
      ) : (
        <>
          {eligible && access === c.id && (
            <p role="status">
              <strong>Full computer access.</strong> Supported CLI employees can run commands as you, outside
              company approvals.
            </p>
          )}
          <ModelSource value={model} onChange={select} onBusy={setChecking} rack />
          {model !== offline && !checking && (
            <button type="button" onClick={() => send({ type: 'bind', model, enabled: true })}>
              {c.models.includes(model) ? 'Reconnect' : 'Connect'}
            </button>
          )}
          {missing.length > 0 && <p role="status">Test the same key and model again to reconnect.</p>}
          {c.models.map((model) => (
            <div className="row" key={model}>
              {modelName(model, c.models)}
              {missing.includes(model) && ' · Key unavailable'}
              <button type="button" onClick={() => send({ type: 'bind', model, enabled: false })}>
                Disconnect
              </button>
            </div>
          ))}
          <p>Choose the profile when hiring or in Manage. Disconnecting interrupts active work.</p>
          <button type="button" onClick={() => open('hire')}>
            <Glyph name="add" /> Hire…
          </button>
          <button type="button" onClick={() => open('manage')}>
            Manage profile…
          </button>
        </>
      )}
    </section>
  )
}
function Connections() {
  const { c } = useOffice()
  return (
    <>
      <Heading>Server Rack</Heading>
      <Capacity>
        <ModelControls />
      </Capacity>
      <Heading>Usage · {c.turns.filter((t) => t.input !== undefined).length} metered turns</Heading>
      <section>
        {c.turns.reduce((n, t) => n + (t.input ?? 0) + (t.output ?? 0), 0)} confirmed tokens
        {c.turns
          .slice()
          .reverse()
          .map((t) => (
            <p key={t.lease}>
              {t.work} · {t.employee} · {modelName(t.model, c.models)} · {turnLabel(t)}{' '}
              {t.input !== undefined && ` · ${t.input} in ${t.output} out`}
            </p>
          ))}
      </section>
    </>
  )
}
function Notes() {
  const { c, section, e } = useOffice()
  if (section === 'talk') return <Chat key={`${c.id}/${e.id}`} />
  return <Notices />
}
function Notices() {
  const { c, section, e, send } = useOffice()
  const kind = section === 'meetings' ? 'address' : section === 'board' ? 'board' : 'library'
  const [value, edit] = useDraft(`${section}/${e.id}`)
  const notes = c.memos.filter((m) => m.kind === kind)
  const configuring = kind === 'board' && /^@decor(\s|$)/i.test(value.trim())
  const invalid = configuring && !decorNotice(value)
  const readers =
    desktop && !c.example && !c.paused && (!c.allHands || kind === 'address') && !c.reviewOnly
      ? c.employees.filter((p) => availableForInternalWork(c, p)).length
      : 0
  return (
    <>
      {section === 'library' && desktop && !c.example && !c.reviewOnly && (
        <section>
          <Catalog root="library" />
        </section>
      )}
      {kind === 'library' && c.handbook && (!desktop || c.reviewOnly) && (
        <section>
          <Heading>Library · templates</Heading>
          {Object.entries(c.handbook).map(([name, body]) => (
            <details key={name}>
              <summary>{name}</summary>
              <pre>{body}</pre>
            </details>
          ))}
        </section>
      )}
      {kind === 'library' && (c.example || !!c.targets?.length) && <Targets />}
      {kind !== 'address' && <Heading>{kind === 'board' ? 'Corkboard' : 'Library · Principles'}</Heading>}
      <section>
        {kind === 'address' && (
          <>
            <p>
              Address the whole company. Work pauses during the address. In-flight model usage may need
              review.
            </p>
            {c.allHands && (
              <button type="button" onClick={() => send({ type: 'adjourn' })}>
                Adjourn
              </button>
            )}
          </>
        )}
        {kind === 'board' && (
          <p>
            {configuring
              ? 'Use @decor default or choose plants=off|classic|lush, cubicles=open|mixed|walled or prints=on|off. Separate choices with spaces.'
              : 'Post a notice or type @decor to change furnishings.'}
          </p>
        )}
        {kind === 'library' && (
          <p>Post a company principle. The poster always shows the latest entry first.</p>
        )}
        {!configuring && readers > 0 && (
          <small>
            Up to {readers} model turn{readers === 1 ? '' : 's'} to check for follow-up work.
          </small>
        )}
        <form
          onSubmit={async (ev) => {
            ev.preventDefault()
            if (!invalid && (await send({ type: 'memo', kind, body: value }))) edit('')
          }}
        >
          <label>
            Text
            <textarea
              maxLength={4000}
              rows={5}
              value={value}
              required
              onChange={(ev) => edit(ev.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={invalid || !value.trim()}>
            {kind === 'address' && !c.allHands ? 'Start all hands' : 'Post'}
          </button>
        </form>
        {notes.reverse().map((m) => (
          <section key={m.id}>
            <p>
              {when(m.at)} · {c.employees.find((p) => p.id === m.author)?.name}
            </p>
            <pre>{m.body}</pre>
          </section>
        ))}
      </section>
    </>
  )
}
const labels = {
  talk: 'Talk',
  progress: 'Progress',
  assign: 'Assign',
  workspace: 'Workspace',
  manage: 'Manage',
}
function Content() {
  const { section, c } = useOffice()
  switch (section.split(':')[0]) {
    case 'management':
      return <Management />
    case 'staff':
    case 'performance':
      return <Performance />
    case 'assignment':
      return <JobDetail />
    case 'hire':
      return <People hire />
    case 'manage':
      return <People hire={false} />
    case 'assign':
    case 'inventory':
    case 'publish':
      return <Assignment />
    case 'plan':
      return <Plan />
    case 'workspace':
    case 'files':
      return <Files />
    case 'connections':
      return <Connections />
    case 'talk':
    case 'library':
    case 'principles':
    case 'board':
      return <Notes />
    case 'meetings':
      return (
        <Meetings>
          <Notes />
        </Meetings>
      )
    case 'activity':
      return (
        <>
          <Heading>Activity · {c.revision}</Heading>
          {c.events
            .slice()
            .reverse()
            .map((event) => (
              <section key={event.seq}>
                <small>
                  #{event.seq} · {when(event.at)} · {event.actor}
                </small>
                <p>{event.description}</p>
              </section>
            ))}
        </>
      )
    case 'cases':
      return (
        <>
          <Heading>Reception</Heading>
          <section>Customer intake is disconnected. No inbound customer cases.</section>
        </>
      )
    case 'approvals':
      return <Approvals />
    case 'messages':
      return <Messages />
    case 'mail':
    case 'outbox':
      return <Mail />
    case 'tools':
      return (
        <>
          <Heading>Supply Corner</Heading>
          <section>
            <Catalog root="tools" />
          </section>
        </>
      )
    default:
      return <Progress />
  }
}
export function Inspector({
  inOffice = false,
  embedded = false,
}: {
  inOffice?: boolean
  embedded?: boolean
}) {
  const { c, e, section, open } = useOffice()
  const seat = e.kind === 'ai' && seats(c.positions).find((s) => s.id === e.station)
  return (
    <aside className="panel inspector" aria-label="Inspector">
      {(!embedded || Object.hasOwn(labels, section)) && (
        <Heading>
          {inOffice
            ? Object.hasOwn(labels, section)
              ? `${e.name} · ${e.roles[0]}`
              : c.name
            : `Inspector · ${e.id}`}
          {!embedded && <ClosePanel inOffice={inOffice} />}
        </Heading>
      )}
      <div
        className="inspectScroll"
        key={(embedded && ['mail', 'meetings'].includes(section) ? '' : e.id) + section}
      >
        {Object.hasOwn(labels, section) && (
          <>
            {section === 'progress' && !inOffice && e.kind === 'ai' && (
              <div className="preview">
                <Suspense fallback={<span aria-busy="true">Loading portrait…</span>}>
                  <Portrait employee={e} />
                </Suspense>
              </div>
            )}
            <section className="identity">
              {!inOffice && (
                <>
                  <div className="row">
                    <strong>{e.name}</strong>
                    {seat && (
                      <span>{seat.label === e.station ? seat.label : `${seat.label} · ${e.station}`}</span>
                    )}
                  </div>
                  <p>
                    {e.roles.join(', ')} · {status(c, e)}
                  </p>
                </>
              )}
              <div className="row commands">
                {Object.entries(labels).map(([id, label]) => (
                  <button
                    type="button"
                    key={id}
                    aria-label={label}
                    title={label}
                    aria-pressed={section === id}
                    onClick={() => open(id)}
                  >
                    <Glyph name={id as keyof typeof labels} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
        {!inOffice && !Object.hasOwn(labels, section) && (
          <button className="return" type="button" onClick={() => open('progress')}>
            <Glyph name="back" /> {e.name} · Progress
          </button>
        )}
        <Content />
      </div>
    </aside>
  )
}
