import { formatRejection } from '../core/adaptivePlan'
import type { Company } from '../core/types'

type Turn = Company['turns'][number]
type Section = 'library' | 'tools' | 'connections'
export type Visit = { employee: string; section: Section; lease: string; at: number }

// Show the activity only after the company acknowledges it. A proposed
// command, a failed attempt, or an example quoted in prose is not a visit.
// The renderer needs the destination, never a path, query or result.
export function visitSection(c: Company, t: Turn): Section | undefined {
  if (t.status !== 'verified') return
  if (t.workspaceActivity) return t.workspaceActivity
  const line = t.response?.trim() ?? ''
  const result = t.observation
  if (result) {
    if (
      result === formatRejection ||
      result.startsWith('Unavailable.') ||
      result.startsWith('File not saved.')
    )
      return
    if (/^@tools\/(?:reference|files)(?: |$)/.test(line)) {
      const path = line.replace(/^@tools\/\w+\s*(?:(?:list|read|find|search) +)?["']?/i, '')
      if (/^(?:desk|desks)(?:\/|["'# ]|$)/.test(path)) return
      return /^(?:tools|guide)(?:\/|["'# ]|$)/.test(path) ? 'tools' : 'library'
    }
    if (line.startsWith('@tools/shopify ') && result.startsWith('Shopify · ')) return 'connections'
    if (
      /^@tools\/(?:plugin|help)(?: |$)/.test(line) ||
      result.startsWith('{"tool":') ||
      result.startsWith('{"saved":')
    )
      return 'tools'
    return
  }
  // A direct assignment can include a source without a separate tool turn.
  // Only the assignee's own model receives the original citations.
  if (!t.replyTo && t.contextDigest && t.work.startsWith('W-')) {
    const job = c.jobs?.find((j) => j.id === t.work)
    if (job?.kind !== 'task' || job.origin) return
    const brief = c.files?.find((f) => f.id === job.source)?.body ?? ''
    const root = /(?:^|[\s(])@(?:"(library|guide)\/[^"\r\n]+"|(library|guide)\/[^\s"<>]+)/.exec(brief)
    if (root) return (root[1] || root[2]) === 'library' ? 'library' : 'tools'
  }
}

export function recentVisits(c: Company, now: number) {
  const visits = new Map<string, Visit>()
  if (c.allHands || c.paused || c.reviewOnly || c.example) return []
  const turns = c.turns ?? []
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]
    if (t.ended === undefined) continue
    if (now - t.ended > 20_000) break
    if (t.ended > now) continue
    const section = visitSection(c, t)
    if (!section) continue
    // A fast read followed by a save can arrive in the same snapshot.
    const key = `${t.employee}/${section}`
    if (!visits.has(key)) visits.set(key, { employee: t.employee, section, lease: t.lease, at: t.ended })
  }
  return [...visits.values()].reverse()
}
