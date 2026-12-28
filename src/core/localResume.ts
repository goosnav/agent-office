import { recordedPlan } from './adaptivePlan'
import { supervisor } from './organization'
import { rankOf } from './ranks'
import { check, digest } from './records'
import { callType } from './source'
import { isTaskFileCommand, latestTaskFiles, taskFileReceipt } from './taskFiles'
import { human, offline, person } from './team'
import { currentAttempts } from './taskHistory'
import type { Company, Employee, Job } from './types'

type Turn = Company['turns'][number]
const local = (model: string) => model !== offline && callType(model) === 'local'

// An owner-selected replacement can inherit only receipts for this employee's
// own saved files and working plan. A model change does not replay lookups,
// colleague messages, native tool results, or an interrupted generation.
export function taskProfileMatches(j: Job, e: Employee, t: Turn) {
  if (t.employee !== j.owner || e.id !== j.owner || t.work !== j.id) return false
  if (t.model === e.model && t.taskProfile === e.revision) return true
  return !!(
    j.localResume?.profile === e.revision &&
    local(e.model) &&
    local(t.model) &&
    j.localResume.leases.includes(t.lease)
  )
}

function stamp(j: Job, revision: number, leases: string[], request: string) {
  return digest(JSON.stringify([j.id, j.source, j.owner, revision, leases, request]))
}

function transferable(t: Turn, receipts: Map<string, number>) {
  if (t.status !== 'verified' || t.replyTo || t.contact || !t.observation || !local(t.model)) return false
  if (recordedPlan(t)) return true
  return isTaskFileCommand(t.response ?? '') && receipts.get(t.observation) === t.ended
}

export function localModelChange(before: Company, after: Company, id: string) {
  const a = person(before, id)
  const b = person(after, id)
  return (
    a.kind === 'ai' &&
    local(a.model) &&
    local(b.model) &&
    a.model !== b.model &&
    a.revision + 1 === b.revision &&
    before.models.includes(a.model) &&
    after.models.includes(b.model) &&
    a.name === b.name &&
    a.charter === b.charter &&
    a.personality === b.personality &&
    a.color === b.color &&
    a.avatar === b.avatar &&
    JSON.stringify(a.roles) === JSON.stringify(b.roles) &&
    rankOf(before, id) === rankOf(after, id) &&
    supervisor(before, id) === supervisor(after, id) &&
    !!before.staffing?.includes(id) === !!after.staffing?.includes(id)
  )
}

export function carryLocalWork(before: Company, c: Company, id: string, request: string) {
  const previous = person(before, id)
  const profile = person(c, id).revision
  if (
    profile === previous.revision &&
    supervisor(before, id) === supervisor(c, id) &&
    !!before.staffing?.includes(id) === !!c.staffing?.includes(id)
  )
    return 0
  const compatible = localModelChange(before, c, id)
  const seq = c.revision + 1
  let count = 0
  for (const [index, j] of c.jobs.entries()) {
    if (j.owner !== id || j.kind !== 'task' || !['prepare', 'blocked'].includes(j.stage)) continue
    const prior = before.jobs[index]
    delete j.localResume
    if (!compatible || prior?.id !== j.id) continue
    const receipts = new Map(latestTaskFiles(c, j).map((f) => [taskFileReceipt(f), f.at]))
    const turns = currentAttempts(before.turns, prior).filter((t) => taskProfileMatches(prior, previous, t))
    const plan = turns.findLast((t) => t.status === 'verified' && t.observation && recordedPlan(t))
    const leases = turns
      .filter((t) => transferable(t, receipts) && (t === plan || !recordedPlan(t)))
      .map((t) => t.lease)
    if (leases.length) {
      j.localResume = { profile, seq, leases, binding: stamp(j, profile, leases, request) }
      count++
    }
  }
  return count
}

export function validateLocalResume(
  c: Company,
  j: Job,
  e: Employee,
  attempts: Turn[],
  files: Company['files'],
) {
  if (!j.localResume) return
  const { profile, seq, leases, binding } = j.localResume
  const event = c.events[seq - 1]
  const selected = currentAttempts(attempts, j).filter((t) => leases.includes(t.lease))
  const receipts = new Map(
    files.filter((f) => f.taskFile && f.author === e.id).map((f) => [taskFileReceipt(f), f.at]),
  )
  check(
    j.kind === 'task' &&
      event?.actor === human(c).id &&
      event.at >= j.created &&
      profile <= e.revision &&
      (profile < e.revision || local(e.model)) &&
      stamp(j, profile, leases, event.request) === binding &&
      selected.length === leases.length &&
      selected.every(
        (t, i) =>
          t.lease === leases[i] &&
          t.employee === e.id &&
          t.taskProfile &&
          t.taskProfile < profile &&
          t.ended !== undefined &&
          t.ended <= event.at &&
          transferable(t, receipts),
      ),
    'Invalid local task handoff.',
  )
}
