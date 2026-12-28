import { addFile, check, file, sameObservation, stockLifetime } from './inventory'
import { item, sameItem, savedTarget } from './targets'
import { human } from './team'
import type { Company, Job } from './types'
import { createJob, dueDate, isOpen } from './work'

type Workflow = Company['workflows'][number]
type Event = Pick<Company['events'][number], 'description' | 'unchanged'>

// Supplied only by the desktop store. Neither commands nor backups may supply
// a timestamp for a live read. Each job keeps the bytes it actually saw.
export type StockRead = { csv: string; modified: number }
export function sourceProblem(expected: string, read: StockRead | undefined, at: number) {
  if (!read)
    return 'Check the Library CSV path, size and permissions. Use a regular file outside repositories.'
  if (read.modified > at || at - read.modified > stockLifetime)
    return 'Supply a current Library export. Its file time must be within the last 24 hours.'
  const scope = item(expected)
  const seen = item(read.csv)
  if (!seen) return 'Correct the Library CSV. Check the available count, incoming quantities and order IDs.'
  if (!scope || !sameItem(scope, seen)) return 'The Library CSV must match the published item and location.'
}

function reusable(c: Company, w: Workflow, csv: string) {
  const prior = c.jobs.findLast((j) => j.workflow === w.revision)
  if (prior?.stage !== 'complete' || prior.owner !== w.owner || prior.reviewer !== w.reviewer) return
  const target = w.target === undefined ? savedTarget(c, csv) : undefined
  if (prior.target !== (w.target ?? target?.units) || prior.targetVersion !== target?.version) return
  if (sameObservation(file(c, prior.source).body, csv)) return prior
}

export function runStock(
  c: Company,
  at: number,
  run: { date: string } | { revision: number; request: string },
  read?: StockRead,
): Event {
  const w = c.workflows.at(-1)
  check(w && !w.detached, 'Publish the Library source again on this computer.')
  const scheduled = 'date' in run
  if (scheduled) check(dueDate(c, at) === run.date, 'This check is no longer due.')
  else check(w.revision === run.revision, 'Refresh this workflow before running.')
  const occurrence = scheduled ? `weekday-${run.date}` : run.request
  const title = w.title ?? (scheduled ? 'Weekday stock check' : 'Stock check')
  let source = file(c, w.source)
  let problem: string | undefined
  if (w.library) {
    check(!c.example && !c.paused && !c.allHands, 'Resume the company to read the Library source.')
    check(!c.jobs.some((j) => j.workflow === w.revision && isOpen(j)), 'Finish the open check first.')
    problem = sourceProblem(source.body, read, at)
    if (read && !problem) {
      source = addFile(c, 'inventory.csv', read.csv, human(c).id, read.modified)
      const prior = scheduled && reusable(c, w, read.csv)
      if (prior) {
        return {
          description: `Stock unchanged · ${run.date} · ${source.id} matches ${prior.id} · No new review`,
          unchanged: { date: run.date, source: source.id, work: prior.id },
        }
      }
    } else {
      // Keep a failed intake separate from the old preview. Never infer a count
      // or store unexpected data from a file outside the approved item scope.
      source = addFile(c, 'inventory.csv', '', human(c).id, at)
    }
  }
  const job = createJob(c, { ...w, source: source.id }, at, occurrence, title, [], w.revision)
  if (w.library) source.work = job.id
  if (problem) {
    job.stage = 'blocked'
    job.awaitingSource = true
    job.reason = problem
    return { description: `${job.id} blocked · ${problem}` }
  }
  return { description: scheduled ? `Scheduled stock check · ${run.date}` : `Started ${job.id}` }
}

export function acceptSource(c: Company, job: Job, read: StockRead, at: number) {
  const w = c.workflows.find((w) => w.revision === job.workflow)
  check(w?.library && job.awaitingSource && job.stage === 'blocked', 'This job is not waiting for a file.')
  const problem = sourceProblem(file(c, w.source).body, read, at)
  check(!problem, problem ?? 'Check the Library CSV.')
  job.source = addFile(c, 'inventory.csv', read.csv, human(c).id, read.modified, job.id).id
  delete job.awaitingSource
  const target = job.target === undefined ? savedTarget(c, read.csv) : undefined
  job.target ??= target?.units
  job.targetVersion = target?.version
  job.stage = job.target === undefined ? 'target' : 'prepare'
  job.reason = job.stage === 'target' ? 'Set the inventory target in My work.' : ''
  job.updated = at
  return `Received corrected inventory · ${job.id} · ${job.source}`
}
