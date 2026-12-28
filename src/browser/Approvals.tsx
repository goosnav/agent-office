import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Approval as Entry, Proposal, Review } from '../core/approvalTypes'
import { callType, hostedModel, planModel } from '../core/source'
import { human, offline } from '../core/team'
import { approvalInfo, decideApproval, desktop, previewApproval, requestApproval } from './client'
import { Glyph } from './Glyph'
import { Heading, useOffice, when } from './shared'
import './mail.css'
import './approvals.css'

type Info = Awaited<ReturnType<typeof approvalInfo>>
const labels = { task: 'Task', payment: 'Payment', email: 'Outside email' }
const targets = { task: 'Task', payment: 'Payee', email: 'To' }
const states = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  canceled: 'Canceled',
  unknown: 'Delivery uncertain',
  accepted: 'Accepted by mail server',
}

function amount(value: string) {
  const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!parts) return
  const cents = Number(parts[1] + (parts[2] ?? '').padEnd(2, '0'))
  if (Number.isSafeInteger(cents) && cents > 0) return cents
}
function dollars(cents: number) {
  return `USD ${Math.floor(cents / 100).toLocaleString('en-US')}.${String(cents % 100).padStart(2, '0')}`
}

function channel(model: string) {
  if (model === offline) return offline
  const source = hostedModel(model)?.source ?? planModel(model)?.source
  if (!source) return 'Ollama · local'
  const provider = { openai: 'OpenAI', anthropic: 'Anthropic', codex: 'Codex', claude: 'Claude Code' }[source]
  return `${provider} · ${callType(model)}`
}

function Setup({ info }: { info?: Info }) {
  const { c } = useOffice()
  return (
    <section>
      <details className="approvalSetup">
        <summary>Approval rules &amp; email setup</summary>
        <code>{info?.path ?? 'PRL.csv'}</code>
        <p>
          Edit PRL.csv in a spreadsheet. Every person in Approvers must agree. Use owner or space-separated
          employee IDs from Directory. Use deny to block a route. See FOLDERS.md for examples.
        </p>
        <strong>Outside email</strong>
        {info?.from && <p>Sending account · {info.from}</p>}
        <p>Set these environment variables on the desktop runner, then restart it.</p>
        <code>AO_SMTP_COMPANY={c.id}</code>
        <p>
          Set AO_SMTP_HOST and AO_SMTP_PORT (465 for TLS or 587 for STARTTLS), plus AO_SMTP_USER, AO_SMTP_PASS
          and AO_SMTP_FROM. Keep passwords out of company files.
        </p>
      </details>
    </section>
  )
}

function Summary({ review, preview = false }: { review: Review; preview?: boolean }) {
  const { c } = useOffice()
  const owner = human(c).id
  return (
    <>
      <dl>
        {review.from && (
          <div>
            <dt>From</dt>
            <dd>
              <bdi>{review.from}</bdi>
            </dd>
          </div>
        )}
        <div>
          <dt>{targets[review.action]}</dt>
          <dd>
            <bdi>{review.target}</bdi>
          </dd>
        </div>
        {review.cents !== undefined && (
          <div>
            <dt>Amount</dt>
            <dd>{dollars(review.cents)}</dd>
          </div>
        )}
        {review.source && (
          <div>
            <dt>Draft from</dt>
            <dd>Mail · {review.source}</dd>
          </div>
        )}
      </dl>
      <strong>
        <bdi>{review.subject}</bdi>
      </strong>
      <pre>{review.body}</pre>
      <strong>Required approvals</strong>
      {review.approvers.map((vote) => {
        const e = c.employees.find((p) => p.id === vote.id)
        const person = vote.id === owner ? 'You' : e?.name
        const route =
          vote.id === owner ? '' : !e || e.revision !== vote.revision ? 'Earlier profile' : channel(e.model)
        return (
          <div className="approvalVote" key={vote.id}>
            <div className="row">
              <strong>
                {person} · {vote.id}
              </strong>
              {route && <small>{route}</small>}
            </div>
            {vote.decision ? (
              <span>
                {vote.decision === 'approve' ? 'Approved' : 'Rejected'}
                {vote.reason && ` · ${vote.reason}`}
              </span>
            ) : (
              !preview && <small>{vote.question ? 'Review requested' : 'No decision'}</small>
            )}
          </div>
        )
      })}
    </>
  )
}

function Scope({ action }: { action: Proposal['action'] }) {
  if (action === 'email') return <p>Once everyone approves, the company sends this email automatically.</p>
  return (
    <small>
      {action === 'payment'
        ? 'This records the decision only. Payment stays manual.'
        : 'This records the decision only. Start work separately.'}
    </small>
  )
}

function Compose({
  info,
  initial,
  submitted,
}: {
  info?: Info
  initial: string
  submitted: (id: string) => void
}) {
  const { c, error } = useOffice()
  const draft = c.memos.find((m) => m.id === initial && m.mail && m.replyTo && m.recipient === human(c).id)
  const [action, choose] = useState<Proposal['action']>(initial ? 'email' : 'task')
  const [target, to] = useState('')
  const [total, price] = useState('')
  const [subject, title] = useState(draft?.mail?.subject ?? '')
  const [body, write] = useState(draft?.body ?? '')
  const [review, show] = useState<Review>()
  const [busy, wait] = useState(false)
  const preview = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (review) preview.current?.closest('.inspectScroll')?.scrollTo(0, 0)
  }, [review])
  const email = action === 'email'
  const payment = action === 'payment'
  const cents = amount(total)
  const proposal: Proposal = {
    action,
    target: target.trim(),
    subject: subject.trim(),
    body,
    ...(payment ? { cents } : {}),
    ...(draft ? { source: draft.id } : {}),
  }
  async function submit() {
    if (busy) return
    wait(true)
    try {
      if (review) submitted(await requestApproval(c.id, proposal, review.binding))
      else show(await previewApproval(c.id, proposal))
    } catch (e) {
      show(undefined)
      error(e instanceof Error ? e.message : 'Check the approval rules and try again.')
    } finally {
      wait(false)
    }
  }
  if (review)
    return (
      <section className="approvalReview" ref={preview}>
        <Summary review={review} preview />
        {email && !review.approvers.some((a) => a.id === human(c).id) ? (
          <strong>
            Employee approval will send this email automatically, without another step from you.
          </strong>
        ) : (
          <Scope action={action} />
        )}
        {(c.paused || c.allHands) && <p>Resume work before requesting approval.</p>}
        <div className="row">
          <button
            type="button"
            className="primary"
            disabled={busy || c.paused || c.allHands}
            onClick={(ev) => {
              if (ev.detail < 2) void submit()
            }}
          >
            Request approval
          </button>
          <button type="button" disabled={busy} onClick={() => show(undefined)}>
            Edit
          </button>
        </div>
      </section>
    )
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault()
        void submit()
      }}
    >
      {!draft && (
        <label>
          Type
          <select
            value={action}
            disabled={busy}
            aria-label="Type"
            onChange={(ev) => {
              choose(ev.target.value as Proposal['action'])
              to('')
              price('')
            }}
          >
            {(['task', 'payment', 'email'] as const).map((value) => (
              <option value={value} key={value}>
                {labels[value]}
              </option>
            ))}
          </select>
        </label>
      )}
      {draft && <small>Draft from Mail · {draft.id}</small>}
      {email && (
        <small>
          {info?.from
            ? `From ${info.from}`
            : info
              ? 'Set up outside email below to continue.'
              : 'Checking the sending account…'}
        </small>
      )}
      <label>
        {targets[action]}
        <input
          type={email ? 'email' : 'text'}
          required
          value={target}
          disabled={busy}
          maxLength={254}
          onChange={(ev) => to(ev.target.value)}
        />
      </label>
      {payment && (
        <label>
          Amount (USD)
          <input
            inputMode="decimal"
            placeholder="48.00"
            maxLength={18}
            required
            value={total}
            disabled={busy}
            onChange={(ev) => price(ev.target.value)}
          />
        </label>
      )}
      {payment && total && !cents && <small>Enter a positive amount with up to two decimal places.</small>}
      <label>
        Subject
        <input
          required
          disabled={busy}
          maxLength={180}
          value={subject}
          onChange={(ev) => title(ev.target.value)}
        />
      </label>
      <label>
        {email ? 'Message' : 'Details'}
        <textarea
          rows={email ? 7 : 4}
          required
          disabled={busy}
          maxLength={4000}
          value={body}
          onChange={(ev) => write(ev.target.value)}
        />
      </label>
      {!email && <Scope action={action} />}
      <button
        type="submit"
        className="primary"
        disabled={
          busy ||
          !proposal.target ||
          !proposal.subject ||
          !proposal.body.trim() ||
          (payment && !cents) ||
          (email && !info?.from)
        }
      >
        Review <Glyph name="next" />
      </button>
    </form>
  )
}

export function ApprovalDecision({ item, editable }: { item: Entry; editable: boolean }) {
  const { c, error } = useOffice()
  const [pending, wait] = useState<'approve' | 'reject' | 'cancel'>()
  const mine = item.approvers.some((a) => a.id === human(c).id && !a.decision)
  const busy = pending === 'cancel' || (!!pending && mine)
  async function decide(decision: 'approve' | 'reject' | 'cancel', clicks: number) {
    if (busy || clicks >= 2) return
    wait(decision)
    try {
      await decideApproval(c.id, item.id, decision)
    } catch (e) {
      wait(undefined)
      error(e instanceof Error ? e.message : 'Check the current request.')
    }
  }
  return (
    <section className="approvalReview">
      <div className="row">
        <b>
          {item.id} · {labels[item.action]}
        </b>
        <strong role="status">{states[item.state]}</strong>
      </div>
      <small>{when(item.at)}</small>
      <Summary review={item} />
      {item.reason && <p>{item.reason}</p>}
      {item.state === 'unknown' && !item.reason && (
        <p>
          Check the sending account before requesting another delivery. This email will not retry
          automatically.
        </p>
      )}
      {item.staffing && (
        <p>
          {item.staffing.startsWith('S-') ? 'Employee request' : `Management decision ${item.staffing}`} ·
          Approval changes the team.
        </p>
      )}
      {!item.staffing && (item.action !== 'email' || (item.state === 'pending' && editable)) && (
        <Scope action={item.action} />
      )}
      {item.state === 'pending' && editable && mine && (c.paused || c.allHands) && (
        <small>Resume work to vote.</small>
      )}
      {item.state === 'pending' && editable && (
        <div className="row">
          {mine && (
            <>
              <button
                type="button"
                className="primary"
                disabled={busy || c.paused || c.allHands}
                onClick={(ev) => decide('approve', ev.detail)}
              >
                Approve
              </button>
              <button
                type="button"
                disabled={busy || c.paused || c.allHands}
                onClick={(ev) => decide('reject', ev.detail)}
              >
                Reject
              </button>
            </>
          )}
          <button type="button" disabled={busy} onClick={(ev) => decide('cancel', ev.detail)}>
            Cancel request
          </button>
        </div>
      )}
    </section>
  )
}

export function Approvals() {
  const { c, section } = useOffice()
  const editable = desktop && !c.reviewOnly && !c.example
  const [initial, preset] = useState(section.split(':')[1] ?? '')
  const [page, view] = useState(() =>
    c.approvals?.some((a) => a.id === initial) ? initial : initial && editable ? 'new' : 'list',
  )
  const [info, settings] = useState<Info>()
  const [issue, report] = useState('')
  const navigate = (next: string) => {
    preset('')
    view(next)
  }
  useEffect(() => {
    if (!editable) return
    let live = true
    approvalInfo(c.id)
      .then((result) => {
        if (live) settings(result)
      })
      .catch((e) => {
        if (live) {
          settings({})
          report(e instanceof Error ? e.message : 'Approval rules unavailable.')
        }
      })
    return () => {
      live = false
    }
  }, [c.id, editable])
  const current = c.approvals?.find((item) => item.id === page)
  return (
    <>
      <Heading>Approvals</Heading>
      {page === 'list' ? (
        <>
          {editable && (
            <div className="row mailBar">
              <button type="button" onClick={() => view('new')}>
                <Glyph name="add" /> New
              </button>
            </div>
          )}
          <div className="mailList">
            {!c.approvals?.length && (
              <section>
                {editable ? 'No requests yet.' : 'Use a working desktop company to request approvals.'}
              </section>
            )}
            {c.approvals
              ?.slice()
              .reverse()
              .map((item) => (
                <button
                  type="button"
                  key={item.id}
                  aria-label={`${item.id} · ${item.subject} · ${states[item.state]}`}
                  onClick={() => view(item.id)}
                >
                  <span className="row">
                    {item.id} · {labels[item.action]}
                    <strong>{states[item.state]}</strong>
                  </span>
                  <strong>{item.subject}</strong>
                  <small>
                    {item.target}
                    {item.cents !== undefined && ` · ${dollars(item.cents)}`}
                  </small>
                </button>
              ))}
          </div>
        </>
      ) : (
        <>
          <div className="row mailBar">
            <button type="button" onClick={() => navigate('list')}>
              <Glyph name="back" /> Back
            </button>
          </div>
          {page === 'new' && editable ? (
            <Compose info={info} initial={initial} submitted={view} />
          ) : current ? (
            <ApprovalDecision key={current.id} item={current} editable={editable} />
          ) : (
            <section role="status">Opening request…</section>
          )}
        </>
      )}
      {issue && <section role="alert">{issue}</section>}
      {editable && <Setup info={info} />}
    </>
  )
}
