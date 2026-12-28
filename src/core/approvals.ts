import { type Approval, ApprovalSchema, type ApprovalStep, DecisionSchema } from './approvalTypes'
import { ask, cancelQuestions } from './conversation'
import { check } from './inventory'
import { enactStaffing } from './staffing'
import { human, person } from './team'
import type { Company } from './types'

export const approved = (a: Approval) =>
  a.approvers.length > 0 && a.approvers.every((v) => v.decision === 'approve')
export function ownerReviews(c: Company) {
  return (c.approvals ?? []).filter(
    (a) => a.state === 'pending' && a.approvers.some((v) => v.id === human(c).id && !v.decision),
  )
}
export function cancelReview(c: Company, a: Approval, at: number, reason: string) {
  a.state = 'canceled'
  a.reason = reason.slice(0, 600)
  a.updated = at
  for (const v of a.approvers) if (v.question) cancelQuestions(c, at, v.id, v.question)
}
function processVotes(c: Company, a: Approval, at: number) {
  for (const v of a.approvers) {
    if (v.decision || !v.question) continue
    const q = c.memos.find((m) => m.id === v.question)
    if (q?.state === 'waiting' || q?.state === 'running') continue
    const answer = c.memos.find((m) => m.replyTo === v.question && m.review === a.id && m.author === v.id)
    const turn = c.turns.find((t) => t.work === v.question)
    let vote: { decision: 'approve' | 'reject'; reason: string } | undefined
    if (
      q?.state === 'answered' &&
      answer &&
      turn?.status === 'verified' &&
      turn.employee === v.id &&
      turn.response === answer.body
    ) {
      try {
        vote = DecisionSchema.parse(JSON.parse(answer.body))
      } catch {
        /* Never infer approval from free text. */
      }
    }
    if (!vote) {
      cancelReview(c, a, at, q?.failure || 'Missing or invalid reviewer decision. No action taken.')
      return
    }
    Object.assign(v, vote)
  }
  if (a.approvers.some((v) => v.decision === 'reject')) {
    cancelReview(c, a, at, 'A reviewer declined this request.')
    a.state = 'rejected'
    return
  }
  if (approved(a)) {
    if (a.staffing) a.reason = enactStaffing(c, a, at)
    if (a.action !== 'email') a.state = 'approved'
    return
  }
  // One independent, metered decision at a time. No reviewer sees another vote.
  const next = a.approvers.find((v) => !v.decision && v.id !== human(c).id)
  if (next && !next.question) {
    const message = JSON.stringify({
      action: a.action,
      from: a.from,
      target: a.target,
      amountUSDCents: a.cents,
      subject: a.subject,
      body: a.body,
    })
    ask(c, next.id, `Review ${a.id} · ${a.subject}`, at, false, undefined, a.id)
    const q = c.memos.at(-1)
    check(
      q && new TextEncoder().encode(message).length <= 6400,
      'Shorten the request for an employee review.',
    )
    next.question = q.id
  }
}
export function approvalStep(c: Company, x: ApprovalStep, at: number) {
  check(!c.example && !c.reviewOnly, 'Approvals need a working company.')
  c.approvals ??= []
  const items = c.approvals
  if (x.type === 'requestApproval') {
    const a = ApprovalSchema.parse({
      ...x.review,
      id: `A-${items.length + 1}`,
      at,
      updated: at,
      state: 'pending',
    })
    check(
      !c.paused &&
        !c.allHands &&
        a.approvers.every((v) => person(c, v.id).revision === v.revision && !v.decision && !v.question),
      'Reviewers changed. Preview the request again.',
    )
    check(
      !items.some((p) => p.state === 'pending' && p.binding === a.binding),
      'This request is already waiting for approval.',
    )
    items.push(a)
    processVotes(c, a, at)
    return `Requested ${a.action} approval · ${a.id}`
  }
  const a = items.find((r) => r.id === x.id)
  check(a, 'Unknown approval request.')
  a.updated = at
  if (x.type === 'acceptMail') {
    check(a.action === 'email' && a.state === 'unknown', 'No pending submission.')
    a.state = 'accepted'
    delete a.reason
    return `Mail service accepted ${a.id}`
  }
  check(a.state === 'pending', 'This request is already closed.')
  if (x.type === 'advanceApproval' && x.invalid) cancelReview(c, a, at, x.invalid)
  else if (x.type === 'vote' && x.decision === 'cancel') cancelReview(c, a, at, 'Canceled by owner.')
  else {
    check(!c.paused && !c.allHands, 'Work is paused.')
    if (x.type === 'submitMail') {
      check(a.action === 'email' && approved(a), 'All named reviewers must approve first.')
      a.state = 'unknown'
      a.reason =
        'Submission recorded. Check the sending account if acceptance remains unknown. No automatic retry.'
      return `Submitting email · ${a.id}`
    }
    if (x.type === 'vote') {
      const vote = a.approvers.find((v) => v.id === human(c).id)
      check(vote && !vote.decision && x.decision !== 'cancel', 'No pending owner decision.')
      vote.decision = x.decision
      vote.reason = 'Owner decision'
    }
    processVotes(c, a, at)
  }
  return `${a.id} · ${a.state}${x.type === 'vote' ? ` · Owner ${x.decision}` : ''}`
}
