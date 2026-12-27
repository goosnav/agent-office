import { lazy, Suspense, useEffect, useState } from 'react'
import { dialogue } from '../core/conversation'
import { seats } from '../core/seats'
import { callType, isHosted } from '../core/source'
import { offline } from '../core/team'
import Budget from './Budget'
import Catalog from './Catalog'
import { desktop, missingSources } from './client'
import { Glyph } from './Glyph'
import { Mail, Messages } from './Mail'
import Management from './Management'
import Meetings from './Meetings'
import { ModelSource } from './ModelSource'
import { People, Plan } from './People'
import { Performance } from './Performance'
import { ClosePanel, Heading, modelName, status, useDraft, useOffice, when, workFor } from './shared'
import Targets from './Targets'
import { Assignment, Files, JobDetail, Progress } from './Work'

const Portrait = lazy(() => import('../views/spatialPreview'))
function Connections() {
  const { c, send, open } = useOffice()
  const [model, select] = useState(offline)
  const [checking, setChecking] = useState(false)
  const [missing, setMissing] = useState<string[]>([])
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
    <>
      <Heading>Server Rack</Heading>
      <section>
        {!desktop || c.example ? (
          <p>
            {c.example
              ? 'Northstar is an isolated example. Create a company to connect models.'
              : 'Use the desktop edition for model connections and unattended work.'}
          </p>
        ) : (
          <>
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
      {desktop && !c.example && !c.reviewOnly && <Budget />}
      <Heading>Usage · {c.turns.filter((t) => t.input !== undefined).length} metered turns</Heading>
      <section>
        {c.turns.reduce((n, t) => n + (t.input ?? 0) + (t.output ?? 0), 0)} confirmed tokens
        {c.turns
          .slice()
          .reverse()
          .map((t) => (
            <p key={t.lease}>
              {t.work} · {t.employee} · {modelName(t.model, c.models)} · {t.status}{' '}
              {t.input !== undefined && ` · ${t.input} in ${t.output} out`}
            </p>
          ))}
      </section>
    </>
  )
}
function Notes() {
  const { c, section, e, send } = useOffice()
  const kind =
    section === 'talk'
      ? 'message'
      : section === 'meetings'
        ? 'address'
        : section === 'board'
          ? 'board'
          : 'library'
  const [value, V] = useDraft(`${section}/${e.id}`)
  const notes = kind === 'message' ? dialogue(c, e.id) : c.memos.filter((m) => m.kind === kind)
  const available =
    kind === 'message' && desktop && !c.example && c.models.includes(e.model) && e.kind === 'ai'
  const queue = c.memos.filter(
    (m) => m.recipient === e.id && (m.state === 'waiting' || m.state === 'running'),
  )
  const pending = queue.find((m) => !m.profile) ?? queue[0]
  const paused = c.paused || e.paused || c.allHands
  const last = workFor(c, e.id)[0]
  return (
    <>
      {section === 'library' && desktop && !c.example && !c.reviewOnly && (
        <section>
          <Catalog root="library" />
        </section>
      )}
      {kind === 'library' && <Targets />}
      {kind !== 'address' && (
        <Heading>
          {kind === 'message' ? `Message ${e.name}` : kind === 'board' ? 'Corkboard' : 'Library · Principles'}
        </Heading>
      )}
      <section>
        {kind === 'message' && (
          <>
            <small>
              {available
                ? paused
                  ? 'Resume work for a reply.'
                  : pending && !pending.profile
                    ? pending.mail
                      ? 'Answering an email…'
                      : 'Waiting for a reply…'
                    : `One ${callType(e.model)} turn per reply.`
                : e.kind === 'human'
                  ? 'Saved to your own desk.'
                  : 'Messages are saved. Connect a model for replies.'}
            </small>
            {pending && (
              <button type="button" onClick={() => send({ type: 'cancelQuestion', id: pending.id })}>
                {pending.profile ? 'Cancel role brief' : pending.mail ? 'Cancel email reply' : 'Cancel reply'}
              </button>
            )}
            {last && (
              <details>
                <summary>Why this result?</summary>
                <p>{last.reason}</p>
                {last.report && <pre>{c.files.find((f) => f.id === last.report)?.body}</pre>}
              </details>
            )}
          </>
        )}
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
        {kind === 'board' && <p>Creative time is off. Posting notices requires no model calls.</p>}
        {kind === 'library' && (
          <p>Post a company principle. The poster always shows the latest entry first.</p>
        )}
        <form
          onSubmit={async (ev) => {
            ev.preventDefault()
            if (
              await send(
                available
                  ? { type: 'ask', recipient: e.id, body: value }
                  : {
                      type: 'memo',
                      kind,
                      body: value,
                      recipient: kind === 'message' ? e.id : undefined,
                    },
              )
            )
              V('')
          }}
        >
          <label>
            {kind === 'message' ? 'Message' : 'Text'}
            <textarea
              maxLength={available ? 1200 : 4000}
              rows={kind === 'message' ? 3 : 5}
              onKeyDown={(ev) => {
                if (
                  kind === 'message' &&
                  ev.key === 'Enter' &&
                  !ev.shiftKey &&
                  !ev.nativeEvent.isComposing &&
                  !matchMedia('(pointer: coarse)').matches
                ) {
                  ev.preventDefault()
                  ev.currentTarget.form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click()
                }
              }}
              value={value}
              required
              onChange={(ev) => V(ev.target.value)}
            />
          </label>
          {available && value.length > 1200 && <p>Use up to 1,200 characters for a question.</p>}
          <button
            type="submit"
            className="primary"
            disabled={
              !value.trim() ||
              (available && (value.length > 1200 || paused || (!!pending && !pending.profile)))
            }
          >
            {kind === 'address' && !c.allHands ? 'Start all hands' : kind === 'message' ? 'Send' : 'Post'}
          </button>
        </form>
        {notes
          .slice()
          .reverse()
          .map((m) => (
            <section key={m.id}>
              <p>
                {when(m.at)} · {c.employees.find((p) => p.id === m.author)?.name} {m.state}{' '}
                {m.replyTo ? '· AI reply' : ''}
              </p>
              <pre>{m.body}</pre>
              {m.replyTo && m.evidence && (
                <details open>
                  <summary>Check the cited file · {m.evidence}</summary>
                  <pre>{c.files.find((f) => f.id === m.evidence)?.body}</pre>
                </details>
              )}
              {m.failure && <p role="alert">{m.failure}</p>}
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
            <p>Inventory reader · One SKU per CSV. Counts distinct order IDs.</p>
            <p>Stock checker · Verifies file structure, units and source calculations.</p>
            <p>File Room · Saves output by content digest.</p>
          </section>
        </>
      )
    default:
      return <Progress />
  }
}
export function Inspector({ inOffice = false }: { inOffice?: boolean }) {
  const { c, e, section, open } = useOffice()
  const seat = seats(c.positions).find((s) => s.id === e.station)
  return (
    <aside className="panel inspector" aria-label="Inspector">
      <Heading>
        {inOffice
          ? Object.hasOwn(labels, section)
            ? `${e.name} · ${e.roles[0]}`
            : c.name
          : `Inspector · ${e.id}`}
        <ClosePanel inOffice={inOffice} />
      </Heading>
      <div className="inspectScroll" key={e.id + section}>
        {Object.hasOwn(labels, section) && (
          <>
            {section === 'progress' && !inOffice && (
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
                    <span>
                      {seat?.label} · {e.station}
                    </span>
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
