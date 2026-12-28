import { minimumInterval, reflectionDigest } from '../core/attention'
import { excerpt } from '../core/context'
import { availableForInternalWork } from '../core/team'
import type { Company, Employee } from '../core/types'
import type { DeskDisk } from './disk'
import { checkReference } from './referenceText'

const hour = 60 * 60_000
const name = 'initiative.md'
const hint =
  '<!-- Add a recurring goal below, optionally starting with "every 60 minutes" (15–10080). Idle reviews use model allowance. Write "off" to stop this desk’s recurring reviews. -->'
export const initiativeTemplate = `${hint}\n\n`

function goal(disk: DeskDisk, folder: string, c: Company, employee: Employee) {
  let text = ''
  try {
    text = disk.read([folder, 'desks', employee.id, name], 8192, true).trim()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return
  }
  const marked = text.startsWith(hint)
  if (marked) text = text.slice(hint.length).trim()
  if (/^off$/i.test(text)) return
  const header = /^every +([1-9]\d{0,4}) +minutes\s*?\r?\n/i.exec(text)
  const interval = header ? Number(header[1]) * 60_000 : hour
  if (interval < minimumInterval || interval > 168 * hour || (!header && /^every +\d/i.test(text))) return
  // Existing unmarked files in older companies do not opt a desk into usage.
  if (!c.initiative && !marked && !header) return
  if (header) text = text.slice(header[0].length).trim()
  if (!text && c.initiative) {
    text = excerpt(
      checkReference([c.purpose, employee.roles.join(', '), employee.charter].filter(Boolean).join('\n')),
      3800,
    )
  }
  if (!text || Buffer.byteLength(text) > 3800) return
  return { body: checkReference(text), interval }
}

// The saved memo is the clock, including failed and interrupted attempts.
// No catch-up burst after downtime, and no second queue for a busy desk.
export function nextReflection(
  disk: DeskDisk,
  folder: string,
  c: Company,
  at: number,
  pending?: Company['memos'][number],
) {
  if (c.example || c.reviewOnly || c.paused || c.allHands || c.initiative === false) return
  for (const e of c.employees) {
    if (pending && e.id !== pending.recipient) continue
    if (!availableForInternalWork(c, e)) continue
    const recipient = e.id
    if (
      c.memos.some(
        (m) => m !== pending && m.recipient === recipient && (m.state === 'waiting' || m.state === 'running'),
      )
    )
      continue
    const jobs = c.jobs.filter((j) => j.owner === recipient || j.consult?.recipient === recipient)
    if (jobs.some((j) => j.stage === 'prepare' || j.stage === 'review')) continue
    try {
      const previous = c.memos.findLast(
        (m) => m !== pending && m.recipient === recipient && m.context?.kind === 'reflection',
      )
      const briefing = c.memos.findLast((m) => m.recipient === recipient && m.context?.kind === 'briefing')
      // Use the completion time when a request waited behind a budget or
      // model limit. Reopening the office must not trigger catch-up calls.
      const completed = (m: Company['memos'][number]) =>
        c.turns.findLast((t) => t.work === m.id)?.ended ?? m.at
      const last = previous ? completed(previous) : undefined
      const start = briefing ? completed(briefing) : c.events[0].at
      const first = last === undefined || start > last
      const recent = jobs.reduce((latest, j) => Math.max(latest, j.updated), start)
      if (
        (last !== undefined && at - last < minimumInterval) ||
        (c.initiative && at - recent < (first ? hour : minimumInterval))
      )
        continue
      const config = goal(disk, folder, c, e)
      if (!config) continue
      const wait = first ? Math.max(hour, config.interval) : config.interval
      if ((last !== undefined && at - last < config.interval) || (c.initiative && at - recent < wait))
        continue
      if (disk.read([folder, '.company-id'], 64).trim() !== c.id) return
      return {
        kind: 'reflection' as const,
        recipient,
        name,
        body: config.body,
        digest: reflectionDigest(recipient, config.body, previous),
      }
    } catch {
      // A malformed or private file never enables automatic work.
    }
  }
}
