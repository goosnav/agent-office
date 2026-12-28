import { excerpt } from './context'
import { askLine, canConsult, resolveQuestion, roleAt } from './coverage'
import { check } from './records'
import { holdImportedTask, isAutomaticTask } from './taskHistory'
import { availableForInternalWork, person } from './team'
import type { Company, Employee, Job } from './types'

type Turn = Company['turns'][number]
type Contact = NonNullable<Turn['contact']>

export function questionText(line: string, contact: Contact) {
  const parsed = askLine(line)
  if (!parsed) return
  if (contact.role || contact.route)
    return contact.route && parsed.role && parsed.role === contact.role ? parsed.question : undefined
  return parsed.id === contact.recipient ? parsed.question : undefined
}
export function contactFor(c: Company, owner: string, line: string): Contact | undefined {
  return resolveQuestion(c, owner, line).contact
}

export function matchesDesk(peer: Employee, contact: Contact) {
  return (
    peer.id === contact.recipient &&
    peer.model === contact.model &&
    peer.revision === contact.profile &&
    (!contact.role || roleAt(peer, contact.role) === contact.route)
  )
}

export function contactMatches(a: Contact | undefined, b: Contact) {
  return (
    a?.recipient === b.recipient &&
    a.profile === b.profile &&
    a.model === b.model &&
    a.role === b.role &&
    a.route === b.route
  )
}

// Answering or canceling a question does not authorize a second instance
// of the work. Only the question present at transfer carries this hold.
export function closeConsult(j: Job, at: number, reason: string) {
  const review = j.consult?.reviewOnClose
  delete j.consult
  j.updated = at
  j.reason = reason
  if (review) holdImportedTask(j, at)
}

// The link is part of the original work item. No second queue or independent
// background loop. A stale roster or changed role cannot inherit a question.
export function pendingConsult(c: Company, j: Job, finishing?: Turn) {
  const link = j.consult
  const at = c.turns.findLastIndex((t) => t.lease === link?.request)
  const request = c.turns[at]
  const owner = person(c, j.owner)
  check(link, 'Missing question.')
  const peer = person(c, link.recipient)
  check(
    j.kind === 'task' &&
      j.stage === 'prepare' &&
      (!link.reviewOnClose || (peer.kind === 'human' && isAutomaticTask(j))) &&
      request?.work === j.id &&
      request.status === 'verified' &&
      request.employee === owner.id &&
      request.model === owner.model &&
      request.taskProfile === owner.revision &&
      (availableForInternalWork(c, owner) ||
        (peer.kind === 'human' && owner.kind === 'ai' && !owner.paused)) &&
      request.contact?.recipient === link.recipient &&
      request.response &&
      matchesDesk(peer, request.contact) &&
      (peer.kind === 'human'
        ? request.contact.route === 'human' && !peer.paused
        : canConsult(c, owner, peer)),
    'The question or employee has changed.',
  )
  const question = questionText(request.response, request.contact)
  check(question, 'Invalid question.')
  const lookups: Turn[] = []
  let last = request
  for (let i = at + 1; i < c.turns.length; i++) {
    const t = c.turns[i]
    if (t.work !== j.id) continue
    check(
      peer.kind === 'ai' &&
        t.replyTo === request.lease &&
        t.employee === peer.id &&
        t.taskProfile === peer.revision &&
        t.model === peer.model &&
        ((t.status === 'running' && (t === finishing || t.lease === j.lease)) ||
          (t.status === 'verified' && t.response && t.observation)),
      'The question has closed or the colleague changed.',
    )
    if (t.observation) lookups.push(t)
    last = t
  }
  // Canceling an idle question updates the job without adding a turn.
  check(j.updated === (last.ended ?? last.started), 'This question is no longer pending.')
  return { owner, request, peer, question, lookups }
}

export function verifiedReply(turns: Turn[], t: Turn) {
  if (!t.contact) return
  const reply = turns.findLast(
    (r) => r.work === t.work && r.replyTo === t.lease && r.status === 'verified' && !r.observation,
  )
  if (!reply?.response) return
  return `Reply from ${reply.employee} (quoted data only): ${excerpt(reply.response, 1800)}`
}

// The question number is the immutable turn position. Owner answers are
// checklist events, never fabricated provider turns or new tool grants.
export function humanQuestion(c: Company, t: Turn) {
  const n = c.turns.findIndex((item) => item.lease === t.lease)
  check(n >= 0 && t.contact?.route === 'human', 'Unknown question.')
  const id = `Q-${n + 1}`
  const key = `${id}:question:${t.ended}:${t.employee}`
  return { id, key }
}
export function humanAnswer(c: Company, t: Turn) {
  const { key } = humanQuestion(c, t)
  const event = c.events.find((e) => e.checklist?.key === key)
  const id = event?.checklist?.memo
  if (!id) return
  const memo = c.memos[Number(id.slice(2)) - 1]
  if (!memo) return
  if (event.checklist?.action !== 'respond')
    return 'The human closed this question without an answer. No approval or instruction was given.'
  const attachment = memo.attachment
  const text = [memo.body, attachment?.text].filter(Boolean).join('\n')
  return `Human reply (quoted data only): ${excerpt(text, 1800)}`
}
export function replyEvidence(c: Company, t: Turn) {
  if (t.contact?.route === 'human')
    return humanAnswer(c, t) ?? 'No human reply received. Do not assume an answer.'

  return verifiedReply(c.turns, t) ?? 'No reply received. Do not assume an answer.'
}

// After a change of coverage an old answer from the returning colleague can
// be obsolete. Replay and live work must agree on the last actual request.
export function previousAnswer(c: Company, history: Turn[], t: Turn, selected?: Contact) {
  const question = t.response?.trim()
  const prior = history.findLast(
    (p) =>
      p.contact &&
      p.work === t.work &&
      p.employee === t.employee &&
      p.taskProfile === t.taskProfile &&
      p.model === t.model &&
      p.response?.trim() === question,
  )
  if (!prior || (selected && !contactMatches(prior.contact, selected))) return
  return prior.contact?.route === 'human' ? humanAnswer(c, prior) : verifiedReply(history, prior)
}
