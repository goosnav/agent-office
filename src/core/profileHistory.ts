import { check, digest } from './records'
import type { Company, Employee } from './types'

type Start = NonNullable<Employee['historyFrom']>
function counts(c: Company) {
  return { jobs: c.jobs.length, memos: c.memos.length, dispatches: c.dispatches?.length ?? 0 }
}

function binding(e: Employee, mark: Omit<Start, 'binding'>, request: string) {
  return digest(
    JSON.stringify([e.id, e.revision, e.model, mark.seq, mark.jobs, mark.memos, mark.dispatches, request]),
  )
}

// The owner keeps the entire journal. A new appointment starts its automatic
// recall at the next entry in each append-only collection. Clock times and
// display names cannot distinguish two transfers in the same millisecond.
export function startHistory(before: Company, c: Company, request: string) {
  for (const [i, e] of c.employees.entries()) {
    if (e.kind !== 'ai' || e.revision === 1 || e.archived) continue
    if (e.historyFrom && e.revision === before.employees[i]?.revision) continue
    const mark = { seq: c.revision + 1, ...counts(before) }
    e.historyFrom = { ...mark, binding: binding(e, mark, request) }
  }
}

export function validateHistory(c: Company) {
  for (const e of c.employees) {
    const mark = e.historyFrom
    if (!mark) continue
    const event = c.events[mark.seq - 1]
    check(
      e.kind === 'ai' &&
        e.revision > 1 &&
        event &&
        mark.jobs <= c.jobs.length &&
        mark.memos <= c.memos.length &&
        mark.dispatches <= (c.dispatches?.length ?? 0) &&
        mark.binding === binding(e, mark, event.request),
      'Invalid employee history boundary.',
    )
  }
}

// Older snapshots lack an explicit boundary. Retain records in the owner
// views, but do not guess which role received them. The first new commit
// starts a fresh history for an employee whose profile already changed.
export function historyFrom(c: Company, e: Employee) {
  return e.historyFrom ?? (e.revision === 1 ? { jobs: 0, memos: 0, dispatches: 0 } : counts(c))
}

export function profileJobs(c: Company, e: Employee) {
  const first = historyFrom(c, e).jobs
  const resumed = new Set<string>()
  if (first) {
    for (const t of c.turns)
      if (t.employee === e.id && t.taskProfile === e.revision && t.model === e.model && !t.replyTo)
        resumed.add(t.work)
  }
  return c.jobs.filter(
    (j, index) =>
      (j.owner === e.id || j.reviewer === e.id) &&
      (index >= first || resumed.has(j.id) || (j.localResume?.profile === e.revision && j.owner === e.id)),
  )
}
