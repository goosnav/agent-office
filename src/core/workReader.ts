import { readReceipt } from './chatReads'
import { bytes, excerpt } from './context'
import { delegatedWork, taskBlocker } from './delegatedResults'
import { privateContent } from './portable'
import { taskProfileMatches } from './localResume'
import { profileJobs } from './profileHistory'
import { currentAttempts, outdatedAttempts } from './taskHistory'
import { check, digest, file } from './records'
import { evidencePage } from './reviewEvidence'
import { latestTaskFiles, taskFileReceipt } from './taskFiles'
import { availableForInternalWork, human } from './team'
import type { Company, Job } from './types'

const unavailable =
  'Unavailable. Choose a task from @tools/work list, then use @tools/work W-ID or @tools/work W-ID F-ID last.'
const changed = 'Work access changed. Check the assignment before continuing.'
type Turn = Company['turns'][number]
export const workCommand = (s: string) => /^@tools\/work(?: |$)/u.test(s.trim())

// Own ordinary tasks and explicit handoffs only. No review, consultation,
// meeting, inbox or unrelated employee record, even for a senior manager.
function visible(c: Company, employee: string) {
  const e = c.employees.find((p) => p.id === employee)
  if (!e || !availableForInternalWork(c, e) || c.paused || c.allHands || c.reviewOnly || c.example) return []
  const latest = new Map(c.turns.filter((t) => !t.replyTo).map((t) => [t.work, t]))
  const records = new Map(c.files.map((f) => [f.id, f]))
  const own = profileJobs(c, e).filter((j) => {
    if (j.kind !== 'task' || j.owner !== employee || !['prepare', 'blocked', 'complete'].includes(j.stage))
      return false
    if (j.stage !== 'complete' && outdatedAttempts(c, j)) return false
    const t = latest.get(j.id)
    if (!t) return j.stage !== 'complete'
    if (j.stage !== 'complete' && j.localResume?.profile === e.revision) return true
    if (t.employee !== employee || t.model !== e.model || t.taskProfile !== e.revision) return false
    if (j.stage !== 'complete') return true
    const result = j.report && records.get(j.report)
    return (
      result &&
      result.digest === digest(result.body) &&
      t.status === 'verified' &&
      !t.observation &&
      t.ended === j.updated &&
      result.work === j.id &&
      result.author === employee &&
      result.name === 'result.md' &&
      result.body === t.response?.trim()
    )
  })
  return [...own, ...delegatedWork(c, employee)].sort((a, b) => b.updated - a.updated)
}

function info(c: Company, j: Job, limit: number) {
  const source = file(c, j.source)
  check(
    source.work === j.id && source.name === 'task.txt' && source.author === (j.origin?.by ?? human(c).id),
    changed,
  )
  return {
    id: j.id,
    owner: j.owner,
    from: j.origin?.work,
    stage: j.stage,
    brief: privateContent(source.body) ? undefined : excerpt(source.body, limit),
  }
}

function delivery(c: Company, j: Job, reader: string, requested?: string) {
  // A writer can recover their own immutable draft during the task.
  // A sender can see only the final delivery, never private drafts.
  const own = reader === j.owner
  if (j.stage !== 'complete' && !own) return []
  const e = c.employees.find((p) => p.id === j.owner)
  const receipts = new Map(
    currentAttempts(c.turns, j)
      .filter(
        (t) =>
          t.work === j.id &&
          t.status === 'verified' &&
          !t.replyTo &&
          e &&
          taskProfileMatches(j, e, t) &&
          t.observation,
      )
      .map((t) => [t.observation, t.ended]),
  )
  // Keep an exact lookup valid after the writer appends a new revision.
  // Browsing the task still lists only the latest revision per filename.
  const copies =
    own && requested
      ? c.files.filter((f) => f.taskFile && f.work === j.id && f.author === reader && f.id === requested)
      : latestTaskFiles(c, j)
  return [
    ...(j.stage === 'complete' ? [file(c, j.report)] : []),
    ...copies.filter((f) => receipts.get(taskFileReceipt(f)) === f.at && f.digest === digest(f.body)),
  ]
}

// Read immutable records. A desk copy edited after delivery is intentionally
// different from the work record. A failed lookup never enumerates strangers.
export function workRead(c: Company, employee: string, line: string) {
  const match = /^@tools\/work(?: +(list|W-\d+)?(?:#([1-9]\d{0,4})| +(F-\d+)(?: +(.+))?)?)?$/u.exec(
    line.trim(),
  )
  if (!match || /\p{Cc}/u.test(line) || !line.isWellFormed() || privateContent(line)) return unavailable
  const [, id = 'list', n, fid, query = '1'] = match
  const page = Number(n ?? 1)
  const jobs = visible(c, employee)
  const start = (page - 1) * 4
  const next = (count: number) => (count > start + 4 ? `@tools/work ${id}#${page + 1}` : undefined)
  if (id === 'list') {
    if (fid || (start && start >= jobs.length)) return unavailable
    return JSON.stringify({
      tasks: jobs.slice(start, start + 4).map((j) => info(c, j, 96)),
      next: next(jobs.length),
    })
  }
  const j = jobs.find((job) => job.id === id)
  if (!j) return unavailable
  const records = delivery(c, j, employee, fid)
  if (fid) {
    const record = records.find((f) => f.id === fid)
    if (!record || bytes(query) > 160) return unavailable
    try {
      return JSON.stringify({ work: id, evidence: JSON.parse(evidencePage(record, query)) })
    } catch {
      return unavailable
    }
  }
  if (start && start >= records.length) return unavailable
  const result = j.stage === 'complete' ? records[0]?.body : undefined
  const summary = {
    ...info(c, j, 240),
    blocker: j.stage === 'blocked' ? taskBlocker(j) : undefined,
    files: records.slice(start, start + 4).map((f) => ({ id: f.id, name: f.taskFile ?? f.name })),
    next: next(records.length),
    result: result && !privateContent(result) ? excerpt(result, 400) : undefined,
  }
  return JSON.stringify(summary)
}

// A status can advance while someone is reading it. Recheck the actual IDs
// delivered, not today's first page (the sort order may have changed).
export const workPage = (t: Turn) =>
  workCommand(t.response ?? '') && !!t.readReceipt && t.observation?.startsWith('{')

export function verifyWorkReads(c: Company, employee: string, reads: Turn[]) {
  const allowed = new Set(visible(c, employee).map((j) => j.id))
  for (const t of reads) {
    check(t.employee === employee && t.readReceipt === readReceipt(t), changed)
    const data = JSON.parse(t.observation ?? '')
    const ids: string[] = data.tasks ? data.tasks.map((j: Job) => j.id) : [data.work ?? data.id]
    check(
      ids.every((id) => allowed.has(id)),
      changed,
    )
    if (data.evidence) check(t.observation === workRead(c, employee, t.response ?? ''), changed)
  }
}

// Keep the accounting history. A retry can proceed without reusing a revoked
// page or any subsequent plan or tool result that may have depended on it.
export function retryHistory(c: Company, j: Job, attempts: Turn[]) {
  const failure = attempts.findLastIndex((t) => t.status === 'unknown' || t.status === 'failed')
  if (failure < 0) return attempts
  const pages = attempts.slice(0, failure).filter((t) => t.employee === j.owner && workPage(t))
  if (!pages.length) return attempts
  try {
    verifyWorkReads(c, j.owner, pages)
    return attempts
  } catch (error) {
    if (!(error instanceof Error) || error.message !== changed) throw error
    return attempts.slice(failure + 1)
  }
}
