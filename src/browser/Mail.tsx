import { useState } from 'react'
import { dialogue, type Message } from '../core/conversation'
import { callType } from '../core/source'
import { availableForInternalWork, human, roster } from '../core/team'
import { desktop } from './client'
import { Glyph } from './Glyph'
import { Heading, useOffice, when } from './shared'
import { TaskOutcome } from './TaskOutcome'
import './mail.css'

export function Messages() {
  const { c, select } = useOffice()
  const people = roster(c)
    .filter((p) => p.kind === 'ai')
    .map((p) => {
      const last = dialogue(c, p.id).findLast(
        (m) => !m.profile && !(m.replyTo && c.memos[Number(m.replyTo.slice(2)) - 1]?.profile),
      )
      return { p, last }
    })
    .sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0))
  return (
    <>
      <Heading>Messages</Heading>
      <div className="mailList">
        {people.map(({ p, last }) => (
          <button type="button" key={p.id} onClick={() => select(p.id, 'talk')}>
            <span className="row">
              <span className="shirt" style={{ backgroundColor: p.color }} />
              <strong>{p.name}</strong>
              <small>{p.roles[0]}</small>
            </span>
            {last && (
              <small>
                {last.author === p.id ? '' : 'You · '}
                {last.body}
              </small>
            )}
          </button>
        ))}
      </div>
      {!people.length && <section>Hire an employee to start a conversation.</section>}
    </>
  )
}

type Letter = Pick<
  Message,
  'id' | 'at' | 'replyTo' | 'recipient' | 'author' | 'body' | 'state' | 'failure' | 'mail'
> & {
  decision?: boolean
}
type View = { folder: 'Inbox' | 'Sent'; id?: string; compose?: boolean }
const everyoneLabel = (count: number) => `Everyone · ${count} employees`

function Compose({ parent, sent }: { parent?: Letter; sent: (id?: string) => void }) {
  const { c, e, send } = useOffice()
  const staff = roster(c).filter((p) => p.kind === 'ai')
  const [recipient, choose] = useState(
    parent
      ? parent.author === human(c).id
        ? parent.recipient
        : parent.author
      : e.kind === 'ai'
        ? e.id
        : staff[0]?.id,
  )
  const [cc, copy] = useState<string[]>([])
  const [subject, title] = useState(parent?.mail?.subject ?? '')
  const [body, write] = useState('')
  const [reply, ask] = useState(false)
  const [assess, allow] = useState(true)
  const [busy, submitting] = useState(false)
  const everyone = recipient === 'everyone'
  const to = everyone ? staff[0] : staff.find((p) => p.id === recipient)
  const canSend = !!to && (!everyone || staff.length > 1)
  const available = !everyone && desktop && !c.example && to && c.models.includes(to.model)
  // A requested reply already includes the primary recipient's decision.
  // Only silent recipients need a separate model turn.
  const readers =
    desktop && !c.example && !c.paused && !c.allHands
      ? staff.filter(
          (p) => availableForInternalWork(c, p) && (everyone || cc.includes(p.id) || (!reply && p === to)),
        )
      : []
  const costs = new Map<string, number>()
  for (const reader of readers) {
    const type = callType(reader.model)
    costs.set(type, (costs.get(type) ?? 0) + 1)
  }
  const blocked =
    !available ||
    c.paused ||
    c.allHands ||
    to?.paused ||
    c.memos.some(
      (m) =>
        !m.profile &&
        !m.triage &&
        !m.context &&
        m.recipient === recipient &&
        (m.state === 'running' || m.state === 'waiting'),
    )
  const tooLong = reply && body.length > 1200
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault()
        if (!canSend || busy) return
        submitting(true)
        const ok = await send(
          {
            type: 'mail',
            recipient: to.id,
            cc: everyone ? staff.slice(1).map((p) => p.id) : cc,
            ...(everyone ? { everyone } : {}),
            subject,
            body,
            reply,
            ...(assess && readers.length ? { assess: true } : {}),
            ...(parent ? { parent: parent.id } : {}),
          },
          // A replay may arrive after later messages. Use the original journal
          // entry, falling back to Sent if the entry has no message number.
          (event) => sent(/^Sent email · (M-\d+) · /.exec(event.description)?.[1]),
        )
        if (!ok) submitting(false)
      }}
    >
      <label>
        To
        <select
          aria-label="To"
          required
          value={recipient}
          disabled={!!parent}
          onChange={(ev) => {
            const id = ev.target.value
            choose(id)
            copy(id === 'everyone' ? [] : cc.filter((key) => key !== id))
            ask(false)
          }}
        >
          {!parent && (staff.length > 1 || everyone) && (
            <option value="everyone" disabled={staff.length < 2}>
              {everyoneLabel(staff.length)}
            </option>
          )}
          {staff.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name} · {p.roles[0]} · {p.id}
            </option>
          ))}
        </select>
      </label>
      {!everyone && staff.length > 1 && (
        <details>
          <summary>Cc{cc.length ? ` · ${cc.length}` : ''}</summary>
          <div className="mailCopies">
            {staff.length > 2 && (
              <label>
                <input
                  type="checkbox"
                  checked={cc.length === staff.length - 1}
                  onChange={(ev) =>
                    copy(ev.target.checked ? staff.filter((p) => p !== to).map((p) => p.id) : [])
                  }
                />{' '}
                All other employees
              </label>
            )}
            {staff
              .filter((p) => p !== to)
              .map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={cc.includes(p.id)}
                    onChange={(ev) =>
                      copy(ev.target.checked ? [...cc, p.id] : cc.filter((id) => id !== p.id))
                    }
                  />{' '}
                  {p.name} · {p.id}
                </label>
              ))}
          </div>
        </details>
      )}
      <label>
        Subject
        <input required maxLength={180} value={subject} onChange={(ev) => title(ev.target.value)} />
      </label>
      <label>
        Message
        <textarea required rows={7} maxLength={4000} value={body} onChange={(ev) => write(ev.target.value)} />
      </label>
      {(available || reply) && (
        <label>
          <input
            type="checkbox"
            checked={reply}
            disabled={blocked && !reply}
            onChange={(ev) => ask(ev.target.checked)}
          />{' '}
          Request a reply {to && `· 1 ${callType(to.model)} turn from ${to.name}`}
        </label>
      )}
      {readers.length > 0 && (
        <label>
          <input type="checkbox" checked={assess} onChange={(ev) => allow(ev.target.checked)} />{' '}
          {reply ? 'Let copied recipients check for work' : 'Let recipients check for work'} ·{' '}
          {[...costs].map(([type, count]) => `${count} ${type} turn${count === 1 ? '' : 's'}`).join(', ')}
        </label>
      )}
      {(reply || (assess && readers.length > 0)) && (
        <small>
          {reply && 'The reply can start a task. '}
          {assess && readers.length > 0 && 'Each active recipient checks once and may start their own task. '}
          Follow-up work uses additional turns.
        </small>
      )}
      {tooLong && <small>Shorten the message to 1,200 characters to request a reply.</small>}
      {available && blocked && (
        <small>Replies are available when work resumes and the previous reply finishes.</small>
      )}
      <button
        type="submit"
        className="primary"
        disabled={busy || !subject.trim() || !body.trim() || !canSend || tooLong || (reply && blocked)}
      >
        Send
      </button>
    </form>
  )
}

function MailActivity({ letter, name }: { letter: Letter; name: (id?: string) => string | undefined }) {
  const { c } = useOffice()
  if (letter.decision) return null
  if (letter.replyTo) return <TaskOutcome work={letter.replyTo} />
  const readers = c.memos.filter((m) => m.triage === letter.id || (m.id === letter.id && m.state))
  const hasSilent = readers.some((m) => m.triage)
  const pending = readers.filter((m) => m.state === 'waiting' || m.state === 'running').length
  const reviewed = readers.filter((m) => m.state === 'answered').length
  return (
    <>
      {hasSilent && (
        <small role="status">
          {reviewed} of {readers.length} checked for work{pending > 0 && ` · ${pending} pending`}
        </small>
      )}
      {readers.map((m) => (
        <div key={m.id} className="mailOutcome">
          {m.triage && (m.failure || m.state === 'canceled') && (
            <small role="alert">
              {name(m.recipient)} · {m.failure || 'Check canceled'}
            </small>
          )}
          <TaskOutcome work={m.id} recipient={name(m.recipient)} />
        </div>
      ))}
    </>
  )
}

export function Mail() {
  const { c, section, open, send } = useOffice()
  const [view, set] = useState<View>({ folder: section === 'outbox' ? 'Sent' : 'Inbox' })
  const staff = roster(c).filter((p) => p.kind === 'ai')
  const owner = human(c).id
  const name = (id?: string) => {
    const e = c.employees.find((p) => p.id === id)
    return id === owner
      ? 'You'
      : !e
        ? id
        : c.employees.some((p) => p !== e && p.name === e.name)
          ? `${e.name} · ${e.id}`
          : e.name
  }
  const items: Letter[] = c.memos.filter(
    (m) => !m.triage && !m.context && m.mail && (m.recipient === owner || m.author === owner),
  )
  for (const d of c.dispatches ?? []) {
    if (d.state === 'complete' && d.recipient === owner && d.action === 'escalate' && d.body)
      items.push({
        id: d.id,
        author: d.employee,
        recipient: owner,
        at: d.updated,
        body: d.body,
        mail: { subject: `Decision requested · ${d.work}`, cc: [] },
        decision: true,
      })
  }
  const folder = view.folder
  const list = items.filter((m) => (m.author === owner) === (folder === 'Sent')).sort((a, b) => b.at - a.at)
  const current = items.find((m) => m.id === view.id)
  const prior = items.find((m) => m.id === current?.mail?.parent)
  const reply = items.find((m) => m.mail?.parent === current?.id)
  const show = (m: Letter) => set({ folder: m.author === owner ? 'Sent' : 'Inbox', id: m.id })
  const contact = current?.author === owner ? current?.recipient : current?.author
  const audience = (letter: Letter) =>
    letter.mail?.everyone ? everyoneLabel(letter.mail.cc.length + 1) : name(letter.recipient)
  return (
    <>
      <Heading>Mail</Heading>
      <div className="row mailBar">
        {(['Inbox', 'Sent'] as const).map((f) => (
          <button
            type="button"
            key={f}
            aria-pressed={!view.compose && folder === f}
            onClick={() => set({ folder: f })}
          >
            {f}
          </button>
        ))}
        {!c.reviewOnly && (
          <button
            type="button"
            disabled={!staff.length}
            aria-pressed={!!view.compose}
            onClick={() => set({ folder, compose: true })}
          >
            <Glyph name="add" /> New
          </button>
        )}
        {desktop && !c.reviewOnly && !c.example && (
          <button type="button" onClick={() => open('approvals:email')}>
            Outside…
          </button>
        )}
      </div>
      {view.compose ? (
        <Compose key={current?.id ?? 'new'} parent={current} sent={(id) => set({ folder: 'Sent', id })} />
      ) : current ? (
        <section className="mailRead">
          <strong>{current.mail?.subject}</strong>
          <div>
            From <b>{name(current.author)}</b>
            <br />
            To <span>{audience(current)}</span>
            {current.mail?.everyone ? (
              <div>{[current.recipient, ...current.mail.cc].map(name).join(', ')}</div>
            ) : (
              !!current.mail?.cc.length && <div>Cc {current.mail.cc.map(name).join(', ')}</div>
            )}
          </div>
          <small>{when(current.at)}</small>
          <pre>{current.body}</pre>
          <MailActivity letter={current} name={name} />
          {current.failure && <p role="alert">{current.failure}</p>}
          {current.state === 'canceled' && <small>Reply canceled</small>}
          {(current.state === 'waiting' || current.state === 'running') && (
            <div className="row">
              Awaiting reply…{' '}
              <button type="button" onClick={() => send({ type: 'cancelQuestion', id: current.id })}>
                Cancel reply
              </button>
            </div>
          )}
          <div className="row">
            {current.decision ? (
              <button type="button" onClick={() => open('management')}>
                View decision
              </button>
            ) : (
              !c.reviewOnly &&
              !current.mail?.everyone &&
              staff.some((p) => p.id === contact) && (
                <button type="button" onClick={() => set({ ...view, compose: true })}>
                  <Glyph name="back" /> Reply
                </button>
              )
            )}
            {desktop && !c.reviewOnly && !c.example && !current.decision && current.author !== owner && (
              <button type="button" onClick={() => open(`approvals:${current.id}`)}>
                Use as draft…
              </button>
            )}
            {prior && (
              <button type="button" onClick={() => show(prior)}>
                Earlier message
              </button>
            )}
            {reply && (
              <button type="button" onClick={() => show(reply)}>
                View reply
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="mailList">
          {!list.length && (
            <section>
              {!staff.length
                ? 'Hire an employee to use company mail.'
                : folder === 'Inbox'
                  ? 'No mail yet. Replies and requests from employees will appear here.'
                  : 'No sent mail.'}
            </section>
          )}
          {list.map((m) => (
            <button type="button" key={m.id} onClick={() => show(m)}>
              <span className="row">
                <b>{folder === 'Sent' ? `To ${audience(m)}` : name(m.author)}</b>
                <time title={when(m.at)}>
                  {new Date(m.at).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </time>
              </span>
              <span>{m.mail?.subject}</span>
              <small>{m.body}</small>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
