import { check } from './records'
import { human, offline } from './team'
import type { Command, Company } from './types'
import { isOpen } from './work'

type Turn = Company['turns'][number]
export type Signal = {
  work: string
  at: number
  mood: NonNullable<Turn['mood']> | 'unknown'
  source: 'reported' | 'blocked'
  reason: string
  historical: boolean
  reviewed: boolean
}

export type PerformanceReport = {
  employee: string
  assignments: number
  completed: number
  open: number
  input: number
  output: number
  unknown: number
  activeMs: number
  signals: Signal[]
}

const week = 7 * 86_400_000

/** Count a busy interval once, even when work and a question overlap. */
function activeTime(intervals: [number, number][]) {
  let active = 0,
    through = 0
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    active += Math.max(0, end - Math.max(start, through))
    through = Math.max(through, end)
  }
  return active
}

/** Read only the selected company's records. No model calls, sentiment analysis or employee scores. */
export function performanceReport(c: Company, employee: string, at: number): PerformanceReport {
  const person = c.employees.find((e) => e.id === employee)
  check(person, 'Employee not found in this company.')
  const assigned = new Map(
    c.jobs
      .filter(
        (j) =>
          j.created <= at &&
          (j.kind === 'task'
            ? j.owner === employee
            : [j.owner, j.reviewer, ...j.collaborators].includes(employee)),
      )
      .map((j) => [j.id, j]),
  )
  const result: PerformanceReport = {
    employee,
    assignments: assigned.size,
    completed: 0,
    open: 0,
    input: 0,
    output: 0,
    unknown: 0,
    activeMs: 0,
    signals: [],
  }
  const latest = new Map<string, Signal>()
  for (const j of assigned.values()) {
    if (isOpen(j)) result.open++
    if (j.stage === 'complete' || j.stage === 'ordered') result.completed++
    if (
      person.kind === 'ai' &&
      j.stage === 'blocked' &&
      j.updated <= at &&
      (j.report ? j.reviewer : j.owner) === employee
    ) {
      result.signals.push({
        work: j.id,
        at: j.updated,
        source: 'blocked',
        mood: 'unknown',
        reason: j.reason,
        historical: false,
        reviewed: false,
      })
    }
  }
  if (person.kind === 'human') return result
  const intervals: [number, number][] = []
  const attempts = new Map<string, Turn>()
  for (const t of c.turns) {
    if (
      t.employee !== employee ||
      t.model === offline ||
      t.status === 'running' ||
      t.started > at ||
      (t.ended !== undefined && t.ended > at)
    )
      continue
    const earlier = attempts.get(t.lease)
    if (earlier?.input === undefined || earlier.output === undefined) attempts.set(t.lease, t)
  }
  for (const t of attempts.values()) {
    result.input += t.input ?? 0
    result.output += t.output ?? 0
    if (t.input === undefined || t.output === undefined) result.unknown++
    if (t.interrupted || t.status === 'unknown' || t.ended === undefined || t.ended < t.started) continue
    if (t.input !== undefined && t.output !== undefined) intervals.push([t.started, t.ended])
    const j = assigned.get(t.work)
    if (!j || !t.mood || t.status !== 'verified' || (j.kind === 'writing' && j.reviewer !== employee))
      continue
    const prior = latest.get(t.work)
    if (!prior || prior.at <= t.ended) {
      latest.set(t.work, {
        work: t.work,
        at: t.ended,
        source: 'reported',
        mood: t.mood,
        reason: `${j.title} · employee reported`,
        historical: at - t.ended >= week,
        reviewed: false,
      })
    }
  }
  result.activeMs = activeTime(intervals)
  result.signals.push(...latest.values())
  result.signals.sort((a, b) => b.at - a.at)
  const owner = human(c)
  const notes = (c.followUps ?? []).filter(
    (n) =>
      n.employee === employee && n.author === owner.id && n.at <= at && n.at >= n.observed && n.body.trim(),
  )
  for (const s of result.signals) {
    s.reviewed = notes.some((n) => n.work === s.work && n.source === s.source && n.observed === s.at)
  }
  return result
}

export function recordFollowUp(c: Company, x: Extract<Command, { type: 'followUp' }>, at: number): string {
  const author = human(c)
  check(!c.reviewOnly && !author.archived, 'A follow-up needs the active company owner.')
  const { employee, work, source, observed } = x
  const body = x.body.trim()
  check(body && body.length <= 400, 'Enter a follow-up note of up to 400 characters.')
  const observation = performanceReport(c, employee, at).signals.find(
    (s) => s.work === work && s.source === source,
  )
  check(
    observation && observation.at === observed && !observation.reviewed,
    'This observation has changed or was already reviewed. Refresh Performance.',
  )
  c.followUps ??= []
  c.followUps.push({ employee, work, source, observed, at, author: author.id, body })
  return `Recorded follow-up · ${employee} · ${work}`
}
