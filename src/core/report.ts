import { observations } from './guidance'
import { interviews } from './interview'
import { meetingTranscript } from './meetings'
import type { PerformanceReport } from './performance'
import { human } from './team'
import type { Company, Employee } from './types'

const when = (at: number) => new Date(at).toISOString()

export function exportText(c: Company, e: Employee, r: PerformanceReport, at: number) {
  const people = new Map(c.employees.map((p) => [p.id, `${p.name} (${p.id})`]))
  const person = (id: string) => people.get(id) ?? id
  const jobs = new Map(c.jobs.map((j) => [j.id, `${j.id} · ${j.title}`]))
  const job = (id: string) => jobs.get(id) ?? id
  const lines = [
    c.name,
    `${e.name} · ${e.id} · ${e.roles.join(', ')}`,
    when(at),
    '',
    `Assigned · ${r.assignments}`,
    `Open · ${r.open}`,
    `Completed · ${r.completed}`,
    `Metered model time · ${(r.activeMs / 1000).toFixed(1)} s`,
    `Input tokens · ${r.input}`,
    `Output tokens · ${r.output}`,
    `Unknown receipts · ${r.unknown}`,
    '',
    'Task observations · latest per assignment, past seven days unless marked historical',
  ]
  for (const s of r.signals) {
    lines.push(
      [
        when(s.at),
        job(s.work),
        s.source === 'blocked' ? `Observed blocker · ${s.reason}` : `Reported · ${s.mood}`,
        s.historical ? 'Historical' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    )
  }
  if (!r.signals.some((s) => s.source === 'reported' && !s.historical)) lines.push('No recent check-in.')

  const notes = observations(c, e.id).filter((n) => n.at <= at)
  if (notes.length) lines.push('', 'Private manager observations')
  for (const n of notes) {
    lines.push(`${when(n.at)} · ${job(n.work)} · ${n.id} · ${person(n.manager)}`, n.body)
  }
  const replies = interviews(c, e.id).filter((a) => a.at <= at)
  const dispatches = new Map((c.dispatches ?? []).map((d) => [d.id, d]))
  if (replies.length) lines.push('', 'Interviews')
  for (const a of replies) {
    const parent = dispatches.get(a.id)?.parent
    const asked = parent ? dispatches.get(parent)?.updated : undefined
    lines.push(
      '',
      `${job(a.work)} · ${a.id}`,
      [asked === undefined ? '' : when(asked), `${person(a.manager)} asked`].filter(Boolean).join(' · '),
      a.question,
      `${when(a.at)} · ${person(a.employee)} answered`,
      a.answer.body,
    )
    if (a.answer.report) lines.push(`Personal account · ${person(a.employee)}`, a.answer.report)
  }
  const reviews =
    c.meetings?.filter(
      (m) => m.guests.length === 1 && m.guests[0] === e.id && m.state === 'complete' && m.updated <= at,
    ) ?? []
  if (reviews.length) lines.push('', 'One-on-one meetings')
  for (const m of reviews) {
    lines.push('', [when(m.created), m.id, m.work && job(m.work), m.agenda].filter(Boolean).join(' · '))
    for (const line of meetingTranscript(m)) {
      if (line === m.lines.at(-1)) lines.push('Draft minutes · AI')
      const author = line.employee === 'owner' ? human(c).id : line.employee
      lines.push(`${when(line.at)} · ${person(author)} · ${line.body}`)
    }
  }
  const followUps = (c.followUps ?? []).filter((n) => n.employee === e.id && n.at <= at)
  if (followUps.length) lines.push('', 'Internal notes')
  for (const n of followUps) {
    lines.push(`${when(n.at)} · ${job(n.work)} · ${person(n.author)}`, n.body)
  }
  return `${lines.join('\n')}\n`
}
