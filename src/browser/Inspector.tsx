import { lazy, Suspense, useState } from 'react'
import { dialogue } from '../core/conversation'
import { seats } from '../core/seats'
import Budget from './Budget'
import Catalog from './Catalog'
import { desktop, listModels } from './client'
import { Glyph } from './Glyph'
import Management from './Management'
import Meetings from './Meetings'
import { People, Plan } from './People'
import { Performance } from './Performance'
import { attempt, Heading, modelName, status, useDraft, useOffice, when, workFor } from './shared'
import Targets from './Targets'
import { Assignment, Files, JobDetail, Progress } from './Work'

const Portrait = lazy(() => import('../views/spatialPreview'))
function Connections() {
  const { c, send, open } = useOffice()
  const [found, set] = useState<Awaited<ReturnType<typeof listModels>>>([])
  const [message, show] = useState('')
  return (
    <>
      <Heading>Server Rack</Heading>
      <section>
        {!desktop || c.example ? (
          <p>
            {c.example
              ? 'Northstar is an isolated example. Create a company to connect local models.'
              : 'Use the desktop edition for local Ollama and unattended work.'}
          </p>
        ) : (
          <>
            <p>
              Use an installed Ollama model on this computer. Only assigned work goes to the model. No tools,
              shell or supplier access.
            </p>
            <button
              type="button"
              aria-busy={message === 'Checking…'}
              disabled={message === 'Checking…'}
              onClick={() =>
                attempt(
                  async () => {
                    show('Checking…')
                    const result = await listModels()
                    set(result)
                    show(result.length ? 'Installed models' : 'No local models installed.')
                  },
                  () => show('Cannot reach Ollama. Start it on this computer and retry.'),
                )
              }
            >
              Find local models
            </button>
            <p role="status">{message}</p>
            {found
              .filter((m) => !c.models.includes(m.model))
              .map((m) => (
                <div className="row" key={m.model}>
                  {modelName(m.model)} · {(m.bytes / 1e9).toFixed(1)} GB
                  <button type="button" onClick={() => send({ type: 'bind', model: m.model, enabled: true })}>
                    Connect
                  </button>
                </div>
              ))}
            {c.models.map((model) => (
              <div className="row" key={model}>
                {modelName(model)}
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
              {t.work} · {t.employee} · {modelName(t.model)} · {t.status}{' '}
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
  const queue = notes.filter((m) => m.state === 'waiting' || m.state === 'running')
  const pending = queue.find((m) => !m.profile) ?? queue[0]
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
            <p>
              {available
                ? 'Ask about this assignment. The model reads its latest report and up to four prior messages. Replies cannot authorize actions.'
                : 'Internal messages are saved here. Choose a connected model for AI replies.'}
            </p>
            {pending && (
              <button type="button" onClick={() => send({ type: 'cancelQuestion', id: pending.id })}>
                {pending.profile ? 'Cancel role brief' : 'Cancel question'}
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
              await send({
                type: 'memo',
                kind,
                body: value,
                recipient: kind === 'message' ? e.id : undefined,
              })
            )
              V('')
          }}
        >
          <label>
            {kind === 'message' ? 'Message' : 'Text'}
            <textarea
              maxLength={4000}
              rows={5}
              value={value}
              required
              onChange={(ev) => V(ev.target.value)}
            />
          </label>
          {available && (
            <button
              type="button"
              className="primary"
              disabled={
                !value.trim() ||
                value.length > 1200 ||
                (!!pending && !pending.profile) ||
                c.paused ||
                e.paused ||
                c.allHands
              }
              onClick={async () => {
                if (await send({ type: 'ask', recipient: e.id, body: value })) V('')
              }}
            >
              Ask {e.name} · 1 local turn
            </button>
          )}
          {available && value.length > 1200 && <p>Use up to 1,200 characters for a question.</p>}
          <button type="submit">
            {kind === 'address' && !c.allHands
              ? 'Start all hands'
              : kind === 'message'
                ? 'Send internally'
                : 'Post'}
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
    case 'outbox':
      return (
        <>
          <Heading>Outbox</Heading>
          <section>No external deliveries. Email, Drive and supplier dispatch are disabled.</section>
        </>
      )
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
        <button
          className={inOffice ? 'scene-close' : 'mobileOnly'}
          type="button"
          onClick={() => open('canvas')}
        >
          {inOffice ? 'Back to office' : 'Back'}
        </button>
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
