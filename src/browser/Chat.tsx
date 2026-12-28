import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { admission, budgetState, replyTokens } from '../core/budget'
import type { Art } from '../core/art'
import { paintArt } from '../views/artCanvas'
import { dialogue, type Message } from '../core/conversation'
import { canStaff, rankOf } from '../core/ranks'
import { callType } from '../core/source'
import { human } from '../core/team'
import { download } from './backup'
import { desktop, replyDraft } from './client'
import { Heading, useDraft, useOffice, when, workFor } from './shared'
import { TaskOutcome } from './TaskOutcome'
import './chat.css'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const delivery = {
  waiting: 'Sent · Queued',
  running: 'Sent · Replying…',
  answered: 'Sent',
  failed: 'Sent · Reply failed',
  canceled: 'Sent · Reply canceled',
}

function Picture({ work }: { work: Art }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (ctx) void paintArt(ctx, work)
  }, [work])
  return <canvas ref={ref} role="img" aria-label={work.title} width={120} height={90} />
}

function Draft({ message }: { message: Message }) {
  const { c, e } = useOffice()
  const [body, edit] = useState('')
  useEffect(() => {
    let stale = false
    let timer: number
    async function read() {
      try {
        const text = await replyDraft(c.id, message.id)
        if (!stale && text) edit(text.replace(/(?:^|\n)@(?:task|hire|dismiss) [^\n]*$/, ''))
      } catch {
        /* The saved answer or error arrives in the company snapshot. */
      }
      if (!stale) timer = window.setTimeout(read, 180)
    }
    void read()
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [c.id, message.id])
  return body ? (
    <div className="chatLine" aria-live="off">
      <small>
        <b>{e.name}</b> Replying…
      </small>
      <p dir="auto">{body}</p>
    </div>
  ) : null
}

function Waiting({ message }: { message: Message }) {
  const { c } = useOffice()
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const id = window.setInterval(() => tick(Date.now()), 2000)
    return () => clearInterval(id)
  }, [])
  const limit = admission(budgetState(c, now), replyTokens(message), false, message.model)
  if (!limit.ok)
    return (
      <>
        {limit.reason}
        {limit.eligibleAt !== undefined && ` Next check ${when(limit.eligibleAt)}.`}
      </>
    )
  if (c.turns.some((t) => t.status === 'running')) return <>Waiting for the current turn to finish.</>
  return <>Waiting for the model…</>
}

function Thread({ messages, retry }: { messages: Message[]; retry?: (text: string) => void }) {
  const { c, e } = useOffice()
  const owner = human(c).id
  const log = useRef<HTMLDivElement>(null)
  const [following, follow] = useState(true)
  function end() {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (!following || !log.current) return
    const box = log.current
    const stick = () => {
      box.scrollTop = box.scrollHeight
    }
    stick()
    const resize = new ResizeObserver(stick)
    resize.observe(box)
    if (box.firstElementChild) resize.observe(box.firstElementChild)
    return () => resize.disconnect()
  }, [following])
  return (
    <div className="chatThread">
      <div
        className="chatLog"
        ref={log}
        role="log"
        aria-label={`Conversation with ${e.name}`}
        onScroll={({ currentTarget: box }) =>
          follow(box.scrollHeight - box.scrollTop - box.clientHeight < 14)
        }
      >
        <div>
          {!messages.length && <small className="chatEmpty">No messages yet</small>}
          {messages.map((m, i) => {
            const attachment = m.attachment
            const own = m.author === owner
            const date = day.format(m.at)
            return (
              <div key={m.id}>
                {(!i || date !== day.format(messages[i - 1].at)) && <small className="chatDay">{date}</small>}
                <div className="chatLine" data-own={own || undefined}>
                  <small>
                    <b>{own ? 'You' : e.name}</b>
                    <time dateTime={new Date(m.at).toISOString()}>{clock.format(m.at)}</time>
                    {own && <span>{m.state ? delivery[m.state] : 'Saved'}</span>}
                  </small>
                  {m.pin?.work && <Picture work={m.pin.work} />}
                  <p dir="auto">{m.body}</p>
                  {m.replyTo && <TaskOutcome work={m.replyTo} />}
                  {attachment && (
                    <button type="button" onClick={() => download(attachment.name, attachment.text)}>
                      Download {attachment.name}
                    </button>
                  )}
                  {m.failure && <small role="alert">{m.failure}</small>}
                  {own &&
                    retry &&
                    i === messages.length - 1 &&
                    (m.state === 'failed' || m.state === 'canceled') && (
                      <button type="button" onClick={() => retry(m.body)}>
                        Retry
                      </button>
                    )}
                  {m.replyTo && m.evidence && (
                    <details>
                      <summary>Check the cited file · {m.evidence}</summary>
                      <pre>{c.files.find((f) => f.id === m.evidence)?.body}</pre>
                    </details>
                  )}
                </div>
                {desktop && own && m.state === 'running' && callType(e.model) === 'local' && (
                  <Draft message={m} />
                )}
              </div>
            )
          })}
        </div>
      </div>
      {!following && (
        <button type="button" className="chatLatest" onClick={end}>
          Latest ↓
        </button>
      )}
    </div>
  )
}

export default function Chat() {
  const { c, e, send, open } = useOffice()
  const [body, edit] = useDraft(`talk/${e.id}`)
  const input = useRef<HTMLTextAreaElement>(null)
  const [deliveryState, setDeliveryState] = useState<'sending' | 'failed'>()
  const sending = deliveryState === 'sending'
  const last = workFor(c, e.id)[0]
  const available = desktop && !c.example && e.kind === 'ai' && c.models.includes(e.model)
  const paused = c.paused || e.paused || c.allHands
  const staffing = available && canStaff(rankOf(c, e.id))
  const messages = dialogue(c, e.id).filter(
    (m) =>
      (e.kind === 'ai' || (m.author === e.id && m.recipient === e.id)) &&
      !m.profile &&
      !(m.replyTo && c.memos[Number(m.replyTo.slice(2)) - 1]?.profile),
  )
  const pending = c.memos.find(
    (m) =>
      m.recipient === e.id &&
      !m.triage &&
      !m.context &&
      !m.profile &&
      (m.state === 'waiting' || m.state === 'running'),
  )
  const tooLong = available && body.length > 1200
  const disabled = sending || !body.trim() || tooLong || (available && (paused || !!pending))
  const hint = sending ? (
    'Sending…'
  ) : deliveryState === 'failed' ? (
    'Send unconfirmed. Check messages.'
  ) : tooLong ? (
    'Use up to 1,200 characters.'
  ) : !available ? (
    e.kind === 'human' ? (
      'Saved to your desk.'
    ) : c.example || !desktop ? (
      'Notes only. AI replies need a desktop company.'
    ) : (
      'No AI connected. Notes won’t get a reply.'
    )
  ) : paused ? (
    'Resume work for a reply.'
  ) : pending?.mail ? (
    'Waiting for an email reply.'
  ) : pending?.review ? (
    'Waiting for an approval review.'
  ) : pending ? (
    <>
      {!!pending.reads && `${pending.reads} lookup${pending.reads === 1 ? '' : 's'} complete. `}
      {pending.state === 'waiting' ? <Waiting key={pending.id} message={pending} /> : 'Preparing a reply…'}
    </>
  ) : (
    `Replies use ${callType(e.model)} turns. Lookups and follow-up tasks use extra turns.`
  )
  async function submit(retry?: string) {
    if (sending || (!retry && disabled)) return
    setDeliveryState('sending')
    const ok = await send(
      available
        ? { type: 'ask', recipient: e.id, body: retry ?? body }
        : { type: 'memo', kind: 'message', recipient: e.id, body },
    )
    if (ok && !retry && input.current?.value === body) edit('')
    setDeliveryState(ok ? undefined : 'failed')
  }
  return (
    <div className="chat">
      <Heading>Message {e.name}</Heading>
      {last && (
        <details className="chatReference">
          <summary>Why this result?</summary>
          <p>{last.reason}</p>
          {last.report && <pre>{c.files.find((f) => f.id === last.report)?.body}</pre>}
        </details>
      )}
      <Thread
        messages={messages}
        retry={available && !paused && !pending && !sending && !c.reviewOnly ? submit : undefined}
      />
      {c.reviewOnly ? (
        <small>Read-only backup</small>
      ) : (
        <form
          onSubmit={(ev) => {
            ev.preventDefault()
            void submit()
          }}
        >
          <textarea
            aria-label="Message"
            placeholder={available ? 'Write a message…' : 'Write a note…'}
            ref={input}
            rows={2}
            value={body}
            onChange={(ev) => {
              if (deliveryState === 'failed') setDeliveryState(undefined)
              edit(ev.target.value)
            }}
            maxLength={available ? 1200 : 4000}
            onKeyDown={(ev) => {
              if (
                ev.key === 'Enter' &&
                !ev.shiftKey &&
                !ev.nativeEvent.isComposing &&
                !matchMedia('(pointer: coarse)').matches
              ) {
                ev.preventDefault()
                if (!ev.repeat) ev.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <button className="primary" disabled={disabled} type="submit">
            {available ? 'Send' : 'Save note'}
          </button>
          <div className="chatHint">
            <small role="status">
              {hint}
              {staffing &&
                !paused &&
                !pending &&
                (c.staffing?.includes(e.id)
                  ? ' Staffing requests need approval.'
                  : ' Staffing is off. Enable proposals in Manage.')}
            </small>
            {!available && desktop && !c.example && e.kind === 'ai' && (
              <button type="button" onClick={() => open(c.models.length ? 'manage' : 'connections')}>
                {c.models.length ? 'Manage' : 'Server Rack'}
              </button>
            )}
            {pending && !pending.mail && !pending.review && (
              <button type="button" onClick={() => send({ type: 'cancelQuestion', id: pending.id })}>
                Cancel reply
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  )
}
