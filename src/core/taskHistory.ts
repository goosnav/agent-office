import { check, digest } from './records'
import { human, person } from './team'
import { taskFileReceipt } from './taskFiles'
import type { Company, Job } from './types'

export const isAutomaticTask = (j: Job) =>
  !!j.origin || j.occurrence.startsWith('schedule/') || j.occurrence.startsWith('event/')

// A copied automatic assignment needs its own retry. Preserve a pending
// human question and its original timestamp until the owner closes it.
export function holdImportedTask(j: Job, at: number) {
  if (j.stage !== 'prepare' || !isAutomaticTask(j)) return
  if (j.consult) {
    j.consult.reviewOnClose = true
    return
  }
  j.stage = 'blocked'
  j.updated = at
  j.reason = j.origin
    ? 'Review this employee assignment and retry to run it here.'
    : j.occurrence.startsWith('event/')
      ? 'Review this imported event task and retry to run it here.'
      : 'Review this imported scheduled task and retry to run it here.'
}

type Boundary = NonNullable<Job['contextBreaks']>[number]
function stamp(j: Job, mark: Omit<Boundary, 'binding'>, request: string) {
  return digest(JSON.stringify([j.id, j.source, mark.seq, mark.after, mark.files, request]))
}

// A reassignment never makes the previous assignment's drafts a starting
// point, even if the same desk is chosen again. Keep all receipts for usage,
// tool limits and owner inspection. An unchanged boundary needs no new entry.
export function separateWork(c: Company, j: Job, request: string) {
  delete j.localResume
  if (j.kind !== 'task' || !j.attempts || j.contextBreaks?.at(-1)?.after === j.attempts) return
  const files = c.files.filter((f) => f.work === j.id && f.taskFile).length
  const mark = { seq: c.revision + 1, after: j.attempts, files }
  j.contextBreaks ??= []
  j.contextBreaks.push({ ...mark, binding: stamp(j, mark, request) })
}

export function currentAttempts(turns: Company['turns'], j: Job) {
  return turns.filter((t) => t.work === j.id).slice(j.contextBreaks?.at(-1)?.after ?? 0)
}

// Earlier versions could leave a different appointment's work queued.
// Fence it before claiming a turn. The owner's Retry records the boundary
// using the same transition as a new role change, without editing history.
export function outdatedAttempts(c: Company, j: Job) {
  if (j.kind !== 'task' || !j.attempts) return false
  const e = person(c, j.owner)
  if (j.localResume?.profile === e.revision) return false
  return currentAttempts(c.turns, j).some(
    (t) => !t.replyTo && (t.employee !== e.id || t.taskProfile !== e.revision || t.model !== e.model),
  )
}

export function validateBreaks(c: Company, j: Job, turns: Company['turns'], files: Company['files']) {
  if (!j.contextBreaks) return
  let after = 0,
    seq = 0,
    count = 0
  const owner = human(c).id
  const error = 'Invalid assignment history boundary.'
  for (const boundary of j.contextBreaks) {
    const event = c.events[boundary.seq - 1]
    check(
      j.kind === 'task' &&
        event?.actor === owner &&
        boundary.seq > seq &&
        boundary.after > after &&
        boundary.after <= turns.length &&
        boundary.binding === stamp(j, boundary, event.request),
      error,
    )
    for (; after < boundary.after; after++) {
      const t = turns[after]
      check(t.ended !== undefined && t.ended <= event.at, error)
      const f = files[count]
      if (
        f?.taskFile &&
        t.status === 'verified' &&
        !t.replyTo &&
        t.ended === f.at &&
        t.employee === f.author &&
        t.observation === taskFileReceipt(f)
      )
        count++
    }
    check(boundary.files === count && count <= files.length, error)
    seq = boundary.seq
  }
  check(!j.localResume || j.localResume.seq > seq, error)
}
