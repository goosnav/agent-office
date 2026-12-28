import { personnelSource } from '../core/personnel'
import { join } from 'node:path'
import { z } from 'zod'
import { approved } from '../core/approvals'
import { type Approval, type Proposal, ProposalSchema, type Review } from '../core/approvalTypes'
import { check, digest } from '../core/records'
import { routePRL } from '../core/prl'
import { staffingReview } from '../core/staffing'
import { human, offline, person } from '../core/team'
import type { Company } from '../core/types'
import { SMTP, SMTPInput } from './smtp'
import type { Store } from './store'

const changed = 'Approval rules, request, account or reviewers changed. Start a fresh review.'
const vote = z.strictObject({
  id: z.string().regex(/^A-\d+$/),
  decision: z.enum(['approve', 'reject', 'cancel']),
})
const request = z.strictObject({ proposal: ProposalSchema, binding: z.string().regex(/^[a-f0-9]{64}$/) })
const denied = 'Open a working desktop company.'
const invalid = 'Review the action, target, subject and text.'
function proposal(a: Approval): Proposal {
  const { action, target, cents, body, subject, source } = a
  return { action, target, cents, body, subject, source }
}
const sameMessage = (a: Approval, p: Proposal) =>
  a.action === 'email' &&
  a.target.toLowerCase() === p.target.toLowerCase() &&
  a.subject === p.subject &&
  a.body === p.body
// The backing file and sender are local. A saved company has historical decisions,
// never a transferable permission to dispatch a proposal on another machine.
export class Approvals {
  private sending = new Map<string, number>()
  isBusy(id: string) {
    return this.sending.has(id)
  }
  constructor(
    private store: Store,
    private smtp = new SMTP(),
  ) {}
  info(id: string) {
    const c = this.store.get(id)
    check(!c.example && !c.reviewOnly, denied)
    const path = this.store.workspace(id).path
    return { path: path ? join(path, 'PRL.csv') : undefined, from: this.smtp.status(id)?.from }
  }
  preview(id: string, input: unknown): Review {
    const result = ProposalSchema.safeParse(input)
    check(result.success, invalid)
    const p = result.data
    const c = this.store.get(id)
    check(!c.example && !c.reviewOnly, denied)
    check(!c.paused && !c.allHands && !human(c).paused, 'Resume work before requesting a decision.')
    const csv = this.store.policy(id)
    const ids = routePRL(c, csv, p)
    let from: string | undefined, service: string | undefined
    if (p.source) {
      const source = c.memos.find((m) => m.id === p.source)
      check(
        p.action === 'email' && source?.mail && source.replyTo && source.recipient === human(c).id,
        'Choose an employee email as the draft.',
      )
      check(
        !ids.includes(source.author),
        'The author cannot review their own email. Choose an independent reviewer in PRL.csv.',
      )
    }
    if (p.action === 'email') {
      const config = this.smtp.status(id)
      check(config, 'Configure the sending account for this company first.')
      check(SMTPInput.safeParse({ to: p.target, subject: p.subject, body: p.body }).success, invalid)
      from = config.from
      service = config.service
      check(
        !c.approvals?.some((a) => sameMessage(a, p) && ['unknown', 'accepted'].includes(a.state)),
        'This message was already submitted. Check its receipt.',
      )
    }
    const approvers = ids.map((key) => {
      const e = person(c, key)
      check(
        !e.paused && (e.kind === 'human' || (e.model !== offline && c.models.includes(e.model))),
        `Connect and resume ${e.name} before requesting approval.`,
      )
      return { id: key, revision: e.revision }
    })
    const binding = digest(
      JSON.stringify([id, digest(csv), p, from, service, approvers, ids.map((key) => person(c, key).model)]),
    )
    return { ...p, from, approvers, binding }
  }
  submit(id: string, input: unknown) {
    const parsed = request.safeParse(input)
    check(parsed.success, invalid)
    const review = this.preview(id, parsed.data.proposal)
    check(review.binding === parsed.data.binding, changed)
    const c = this.store.get(id)
    check(
      !c.approvals?.some((a) => a.state === 'pending' && a.action === 'email' && sameMessage(a, review)),
      'This message is awaiting review.',
    )
    return this.store.step(id, { type: 'requestApproval', review }).approvals?.at(-1)?.id
  }
  private current(c: Company, a: Approval) {
    const now = Date.now()
    check(now >= a.at && now - a.at < 86400000, 'Review expired. Start another request.')
    if (a.staffing) {
      const d = personnelSource(c, a.staffing)
      check(d && staffingReview(c, d, this.store.policy(c.id)).binding === a.binding, changed)
    } else check(this.preview(c.id, proposal(a)).binding === a.binding, changed)
  }
  decide(id: string, input: unknown) {
    const parsed = vote.safeParse(input)
    check(parsed.success, invalid)
    const c = this.store.get(id)
    const a = c.approvals?.find((item) => item.id === parsed.data.id)
    check(a?.state === 'pending', 'This request is closed.')
    if (parsed.data.decision === 'approve') this.current(c, a)
    this.store.step(id, { type: 'vote', ...parsed.data })
  }
  private cancel(id: string, a: Approval, reason: string) {
    this.store.step(id, { type: 'advanceApproval', id: a.id, invalid: reason })
  }
  // Called synchronously before starting other turns. No network work begins
  // until the single attempt is durably fenced, even across tabs or restarts.
  poll(c: Company) {
    for (const a of c.approvals ?? []) {
      if (a.state !== 'pending') continue
      try {
        this.current(c, a)
        if (a.action === 'email' && approved(a)) {
          const item = this.smtp.prepare(c.id, a.id, { to: a.target, subject: a.subject, body: a.body })
          const delivery = this.smtp
            .send(c.id, a.id, item.token, (mail) => {
              const latest = this.store.get(c.id)
              this.current(latest, a)
              check(
                latest === c &&
                  mail.from === a.from &&
                  mail.to === a.target &&
                  mail.body === a.body &&
                  mail.subject === a.subject,
                changed,
              )
              this.store.step(c.id, { type: 'submitMail', id: a.id })
            })
            .then(() => this.store.step(c.id, { type: 'acceptMail', id: a.id }))
            .catch(() => {
              // The durable unknown status is the only safe outcome after a lost response.
              if (
                this.store.get(c.id).approvals?.some((item) => item.id === a.id && item.state === 'pending')
              )
                this.cancel(c.id, a, changed)
            })
            .catch(() => {})
          this.sending.set(c.id, (this.sending.get(c.id) ?? 0) + 1)
          void delivery.finally(() => {
            const left = (this.sending.get(c.id) ?? 1) - 1
            if (left) this.sending.set(c.id, left)
            else this.sending.delete(c.id)
          })
          return this.store.get(c.id)
        }
        const ready = a.approvers.some(
          (v) =>
            v.question &&
            !v.decision &&
            !c.memos.some((m) => m.id === v.question && (m.state === 'waiting' || m.state === 'running')),
        )
        if (ready) return this.store.step(c.id, { type: 'advanceApproval', id: a.id })
      } catch (error) {
        this.cancel(c.id, a, error instanceof Error && !('code' in error) ? error.message : changed)
        return this.store.get(c.id)
      }
    }
    return c
  }
}
