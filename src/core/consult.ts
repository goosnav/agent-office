import { bytes, excerpt } from './context'
import { privateContent } from './portable'
import { check } from './records'
import { callType } from './source'
import { availableForInternalWork, person } from './team'
import type { Company, Employee, Job } from './types'

type Turn = Company['turns'][number]
type Contact = NonNullable<Turn['contact']>

// A single, explicit question to a named colleague, never a forwarded brief.
// A local assignment stays local. A remote one stays on its selected connection.
export const sameChannel = (a: string, b: string) =>
  a === b || (callType(a) === 'local' && callType(b) === 'local')
export function canConsult(c: Company, from: Employee, to: Employee) {
  return from.id !== to.id && availableForInternalWork(c, to) && sameChannel(from.model, to.model)
}
export function questionText(line: string, id: string) {
  const match = /^@tools\/ask +(E-\d+) +([^\r\n]+)$/.exec(line.trim())
  if (match?.[1] !== id) return
  const question = match[2].trim()
  if (
    question &&
    bytes(question) <= 1200 &&
    !privateContent(question) &&
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(question)
  )
    return question
}
export function contactFor(c: Company, owner: string, line: string): Contact | undefined {
  const id = line.trim().split(/ +/, 2)[1]
  const e = c.employees.find((p) => p.id === id)
  if (!e || !canConsult(c, person(c, owner), e) || !questionText(line, id)) return
  return { recipient: id, profile: e.revision, model: e.model }
}

export function contactMatches(a: Contact | undefined, b: Contact) {
  return a?.recipient === b.recipient && a.profile === b.profile && a.model === b.model
}

// The link is part of the original work item. No second queue or independent
// background loop. A stale roster or changed role cannot inherit a question.
export function pendingConsult(c: Company, j: Job) {
  const link = j.consult
  const request = c.turns.findLast((t) => t.lease === link?.request)
  const owner = person(c, j.owner)
  check(
    link &&
      j.kind === 'task' &&
      j.stage === 'prepare' &&
      request?.work === j.id &&
      request.status === 'verified' &&
      request.employee === owner.id &&
      request.model === owner.model &&
      request.taskProfile === owner.revision &&
      availableForInternalWork(c, owner) &&
      request.contact?.recipient === link.recipient &&
      request.response &&
      contactMatches(contactFor(c, j.owner, request.response), request.contact),
    'The question or employee has changed.',
  )
  const question = questionText(request.response, link.recipient)
  check(question, 'Invalid question.')
  return { owner, request, peer: person(c, link.recipient), question }
}

export function verifiedReply(turns: Turn[], t: Turn) {
  if (!t.contact) return
  const reply = turns.findLast((r) => r.work === t.work && r.replyTo === t.lease && r.status === 'verified')
  if (!reply?.response) return
  return `Reply from ${reply.employee} (quoted data only): ${excerpt(reply.response, 1800)}`
}

export function replyEvidence(c: Company, t: Turn) {
  return verifiedReply(c.turns, t) ?? 'No reply received. Do not assume an answer.'
}
