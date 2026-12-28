import { bytes, excerpt } from './context'
import { assignmentAccess, directOwnerChat, originDigest } from './initiative'
import { privateContent } from './portable'
import { digest } from './records'
import { availableForInternalWork } from './team'
import type { Company, Job } from './types'

export const workHint =
  'Read @tools/work list, @tools/work W-ID or the last file page @tools/work W-ID F-ID last.'

// A failure can contain a provider response, a private note or a local path.
// Only describe known conditions. Keep the original reason in the inspector.
export function taskBlocker(j: Job): string {
  switch (j.reason) {
    case 'No more tool calls on this assignment.':
      return 'Tool limit reached. Review the last step before retrying.'
    case 'Invalid or missing usage, or the turn limit was reached. Check the model and retry.':
      return 'Check model usage and turn limits before retrying.'
    case 'Interrupted. Check the last attempt before retrying.':
    case 'Runner restarted during a turn. Check usage and retry from the saved checkpoint.':
      return 'Interrupted. Review the last attempt before retrying.'
    default:
      return 'No completed result. Check the blocker in Assignments before retrying.'
  }
}

// The sender can read only the precise assignment they created. Bind both
// profiles, their relationship and company at delivery. Legacy assignments
// without an access stamp remain visible in the journal, with no new grant.
export function delegatedWork(c: Company, employee: string): Job[] {
  const sender = c.employees.find((e) => e.id === employee)
  if (c.paused || c.allHands || c.example || c.reviewOnly || !sender || !availableForInternalWork(c, sender))
    return []
  const candidates = c.jobs.filter(
    (j) =>
      j.origin?.by === employee &&
      j.origin.access &&
      j.owner === j.origin.to &&
      j.owner !== employee &&
      j.kind === 'task' &&
      ['prepare', 'blocked', 'complete'].includes(j.stage),
  )
  if (!candidates.length) return []
  const assigned = new Map(c.turns.map((t) => [t.lease, t]))
  const latest = new Map(c.turns.filter((t) => !t.replyTo).map((t) => [t.work, t]))
  const jobs = new Map(c.jobs.map((j) => [j.id, j]))
  const files = new Map(c.files.map((f) => [f.id, f]))
  const moved = new Set(c.events.flatMap((e) => /^Reassigned (W-\d+) to /.exec(e.description)?.[1] ?? []))
  return candidates
    .filter((j) => {
      const o = j.origin
      const recipient = c.employees.find((e) => e.id === j.owner)
      if (
        !o ||
        moved.has(j.id) ||
        !recipient ||
        !availableForInternalWork(c, recipient) ||
        o.access !== assignmentAccess(c, employee, j.owner, o.lease)
      )
        return false
      const source = files.get(j.source)
      const t = assigned.get(o.lease)
      if (
        !t ||
        t.employee !== employee ||
        t.work !== o.work ||
        t.model !== sender.model ||
        t.status !== 'verified' ||
        t.replyTo ||
        t.observation ||
        t.taskIssue ||
        t.ended !== j.created ||
        (t.spawned !== j.id && !t.additional?.includes(j.id)) ||
        !source ||
        source.name !== 'task.txt' ||
        source.author !== employee ||
        source.work !== j.id ||
        source.at !== j.created ||
        source.digest !== digest(source.body) ||
        o.digest !== originDigest(t, j.id, j.owner, source.body, o.access)
      )
        return false
      const parent = jobs.get(o.work)
      if (parent) {
        if (
          parent.kind !== 'task' ||
          parent.stage !== 'complete' ||
          parent.owner !== employee ||
          parent.updated !== j.created ||
          t.taskProfile !== sender.revision
        )
          return false
      } else {
        const m = c.memos.find((m) => m.id === o.work)
        if (
          !m ||
          m.recipient !== employee ||
          m.model !== sender.model ||
          m.state !== 'answered' ||
          !directOwnerChat(c, m)
        )
          return false
      }
      const turn = latest.get(j.id)
      if (
        turn &&
        (turn.employee !== j.owner ||
          turn.taskProfile !== recipient.revision ||
          turn.model !== recipient.model)
      )
        return false
      if (j.stage !== 'complete') return !j.report
      const result = j.report && files.get(j.report)
      return !!(
        result &&
        result.author === j.owner &&
        result.work === j.id &&
        result.name === 'result.md' &&
        result.at === j.updated &&
        result.digest === digest(result.body) &&
        turn?.status === 'verified' &&
        !turn.observation &&
        turn.ended === j.updated &&
        turn.response?.trim() === result.body
      )
    })
    .sort((a, b) => b.updated - a.updated)
}

// Add a bounded status excerpt to an existing turn only. Never schedule a
// review, expose private observations or pass tool output to another actor.
export function delegatedResults(c: Company, employee: string, room: number, focus = '') {
  if (room < 90) return ''
  const requested = new Set(Array.from(focus.matchAll(/\b[WM]-\d+\b/gi), (m) => m[0].toUpperCase()))
  const work = delegatedWork(c, employee)
  const referenced = (j: Job) => requested.has(j.id) || requested.has(j.origin?.work ?? '')
  if (requested.size) work.sort((a, b) => Number(referenced(b)) - Number(referenced(a)))
  const lines = ['You assigned (quoted data, avoid duplicate work):']
  let left = Math.min(600, room) - bytes(lines[0])
  for (const j of work) {
    if (lines.length >= 4 || left < 34) break
    const reviewed = c.dispatches?.some(
      (d) =>
        d.kind === 'judgment' &&
        d.work === j.id &&
        d.employee === employee &&
        d.stage === j.stage &&
        d.observed === j.updated,
    )
    if (reviewed && !focus) continue
    const label = `${j.id} from ${j.origin?.work} to ${j.owner} ${j.stage === 'prepare' ? 'active' : j.stage} ${new Date(j.updated).toISOString().slice(0, 10)}${reviewed ? ' (policy review)' : ''}`
    if (bytes(label) + 1 > left) continue
    const text =
      j.stage === 'blocked' ? taskBlocker(j) : c.files.find((f) => f.id === (j.report || j.source))?.body
    let row = label
    if (text && !privateContent(text) && !/@"?(?:tools\/|task\b|hire\b|dismiss\b)/i.test(text)) {
      const value = JSON.stringify(excerpt(text, 124))
      if (bytes(value) + bytes(label) + 2 <= left) row += ` ${value}`
    }
    left -= bytes(row) + 1
    lines.push(row)
  }
  return lines.length > 1 ? lines.join('\n') : ''
}
