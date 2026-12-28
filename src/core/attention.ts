import { bytes, excerpt } from './context'
import { privateContent, visibleName } from './portable'
import { check, digest } from './records'
import { availableForInternalWork, human, roster } from './team'
import type { Company, WorkerCommand } from './types'

type Pending = NonNullable<Company['attention']>[number]
type Message = Company['memos'][number]
type Context = NonNullable<Message['context']>
const limit = 3800
export const minimumInterval = 15 * 60_000

// Bind each recurring assessment to its predecessor. The goal can stay the
// same across many reviews, without relying on an in-memory clock or counter.
export function reflectionDigest(recipient: string, body: string, previous?: Message) {
  return digest(JSON.stringify([recipient, previous?.id, body]))
}

function availableDesk(c: Company, recipient: string) {
  const e = c.employees.find((p) => p.id === recipient)
  if (!c.paused && !c.example && !c.reviewOnly && e && availableForInternalWork(c, e)) return e
}

function readable(text: string) {
  return text.trim() && text.isWellFormed() && !/[^\P{Cc}\t\r\n]/u.test(text) && !privateContent(text)
}

// Resolve only what this employee received. Never include the manager's
// private observations, desk files, attachment contents or meeting evidence.
function delivered(c: Company, recipient: string, ctx: Context) {
  if (ctx.kind === 'message') {
    const m = c.memos.find((m) => m.id === ctx.source)
    if (!m || m.author !== human(c).id || m.state || m.replyTo || m.mail || m.context || m.review) return
    if (m.kind === 'message') return m.recipient === recipient ? m.body : undefined
    if (m.kind === 'board' && /^@decor(?:\s|$)/i.test(m.body.trim())) return
    return m.body
  }
  if (ctx.kind === 'decision') {
    const d = c.dispatches?.find((d) => d.id === ctx.source)
    if (
      d?.state === 'complete' &&
      d.action === 'message' &&
      d.recipient === recipient &&
      d.body &&
      !c.jobs.find((j) => j.id === d.work)?.origin
    )
      return `From ${d.employee}: ${d.body}`
  }
  if (ctx.kind === 'meeting') {
    const m = c.meetings?.find((m) => m.id === ctx.source)
    if (
      m?.state !== 'complete' ||
      !m.profiles.some((p) => p.employee === recipient) ||
      (m.work && c.jobs.find((j) => j.id === m.work)?.origin)
    )
      return
    const lines = m.lines.slice(-6).map((l) => `${l.employee}: ${excerpt(l.body, 350)}`)
    return [
      excerpt(m.agenda, 420),
      ...lines,
      ...(m.notes ?? []).slice(-2).map((n) => `Owner: ${excerpt(n.body, 300)}`),
    ].join('\n')
  }
}

// Queue references only at delivery. In particular, a manager's review
// of a self-assigned job cannot recursively start another assessment.
export function captureAttention(c: Company, before: Company, action: string, lease?: string) {
  // Retirement and approved dismissals do not pass through the pause path.
  // A successor or a revised profile must not receive a queued predecessor's work.
  if (c.attention?.length) {
    c.attention = c.attention.filter(({ recipient }) => {
      const e = availableDesk(c, recipient)
      return e && e.revision === before.employees.find((p) => p.id === recipient)?.revision
    })
  }
  if (c.paused || c.example || c.reviewOnly) return
  const queue = (kind: Pending['kind'], source: string, recipient: string) => {
    if (!availableDesk(c, recipient)) return
    const input = { kind, source, recipient }
    const text = delivered(c, recipient, input)
    if (!text || !readable(text)) return
    c.attention ??= []
    c.attention.push(input)
  }
  if (action === 'memo' || action === 'feedback') {
    const m = c.memos[before.memos.length]
    if (!m || (c.allHands && m.kind !== 'address')) return
    if (m.kind === 'message') {
      if (m.recipient) queue('message', m.id, m.recipient)
    } else for (const e of roster(c)) queue('message', m.id, e.id)
  }
  if (!lease || c.allHands) return
  const turn = c.turns.find((t) => t.lease === lease)
  if (turn?.status !== 'verified' || turn.observation) return
  const meeting = c.meetings?.find((m) => m.id === turn.work && m.state === 'complete')
  if (meeting) for (const p of meeting.profiles) queue('meeting', meeting.id, p.employee)
  const decision = c.dispatches?.find((d) => d.id === turn.work && d.action === 'message')
  if (decision?.recipient) queue('decision', decision.id, decision.recipient)
}

function material(c: Company, recipient: string, ctx: Context, body: string, at: number, previous?: Message) {
  if (ctx.kind === 'briefing') {
    const employee = c.employees.find((e) => e.id === recipient && e.kind === 'ai')
    const revision = Number(/profile ([1-9]\d*)$/.exec(body)?.[1])
    check(
      !ctx.name &&
        employee &&
        revision <= employee.revision &&
        body === `Start work · ${recipient} · profile ${revision}` &&
        ctx.source === digest(body),
      'Invalid startup briefing.',
    )
    return body
  }
  if (ctx.kind === 'desk' || ctx.kind === 'reflection') {
    check(
      ctx.name &&
        ctx.name.length <= 120 &&
        visibleName(ctx.name) &&
        !privateContent(ctx.name) &&
        /\.(md|txt)$/i.test(ctx.name) &&
        bytes(body) <= limit &&
        body.trim() === body &&
        readable(body),
      'Invalid desk input.',
    )
    if (ctx.kind === 'desk') check(digest(body) === ctx.source, 'Changed desk input.')
    else
      check(
        ctx.name === 'initiative.md' &&
          (!previous || at - previous.at >= minimumInterval) &&
          reflectionDigest(recipient, body, previous) === ctx.source,
        'Invalid recurring assessment.',
      )
    return body
  }
  const text = delivered(c, recipient, ctx)
  check(!ctx.name && text && readable(text), 'Missing or invalid context.')
  return excerpt(text, limit)
}

export function assess(c: Company, x: Extract<WorkerCommand, { type: 'assess' }>, at: number) {
  if (x.withdraw) {
    const m = c.memos.find((m) => m.id === x.withdraw)
    check(!x.input && m?.context?.kind === 'reflection' && m.state === 'waiting', 'No pending review.')
    m.state = 'canceled'
    return `Canceled outdated idle review · ${m.id}`
  }
  const pending = c.attention?.[0]
  const recipient = x.input?.recipient ?? pending?.recipient
  check(recipient && !c.allHands, 'Missing recipient or work suspended.')
  const e = availableDesk(c, recipient)
  check(e, 'Employee unavailable for context.')
  let context: Context
  if (x.input) context = { kind: x.input.kind ?? 'desk', source: x.input.digest, name: x.input.name }
  else {
    check(pending, 'Missing pending context.')
    context = { kind: pending.kind, source: pending.source }
  }
  const previous = c.memos.findLast((m) => m.recipient === recipient && m.context?.kind === 'reflection')
  const body = material(c, recipient, context, x.input?.body ?? '', at, previous)
  check(
    !c.memos.some(
      (m) =>
        m.recipient === recipient && m.context?.source === context.source && m.context.kind === context.kind,
    ),
    'Already reviewed.',
  )
  if (!x.input) c.attention?.shift()
  c.memos.push({
    id: `M-${c.memos.length + 1}`,
    author: human(c).id,
    recipient,
    at,
    model: e.model,
    kind: 'message',
    state: 'waiting',
    body,
    context,
  })
  return `New ${context.kind} context · ${recipient} · ${context.name ?? context.source}`
}

export function checkAttention(c: Company) {
  const seen = new Set<string>()
  const previous = new Map<string, Message>()
  function verify(recipient: string, ctx: Context, record?: Message) {
    const key = [recipient, ctx.kind, ctx.source].join('/')
    check(!seen.has(key), 'Repeated context.')
    // A stopped briefing can be reconsidered on reconnect. Completed and
    // failed attempts still count, even after a restart.
    if (ctx.kind !== 'briefing' || record?.state !== 'canceled') seen.add(key)
    const text = material(c, recipient, ctx, record?.body ?? '', record?.at ?? 0, previous.get(recipient))
    if (record) {
      check(record.body === text, 'Changed context.')
      if (ctx.kind === 'reflection') previous.set(recipient, record)
    }
  }
  for (const m of c.memos) {
    if (!m.context) continue
    check(
      m.state &&
        m.recipient &&
        m.kind === 'message' &&
        m.author === human(c).id &&
        c.employees.some((e) => e.id === m.recipient && e.kind === 'ai') &&
        !m.mail &&
        !m.triage &&
        !m.profile &&
        !m.review &&
        !m.replyTo &&
        !m.attachment &&
        !m.evidence &&
        !m.pin,
      'Invalid context.',
    )
    verify(m.recipient, m.context, m)
  }
  for (const p of c.attention ?? []) {
    check(availableDesk(c, p.recipient), 'Inactive context recipient.')
    verify(p.recipient, p)
  }
}
