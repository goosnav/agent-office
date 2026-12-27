import { useEffect, useMemo, useState } from 'react'
import { interviews } from '../core/interview'
import { performanceReport, type PerformanceReport, type Signal } from '../core/performance'
import type { Company, Employee } from '../core/types'
import { download } from './backup'
import { Interviews, interviewText } from './Interviews'
import { Heading, useOffice, when } from './shared'

function useReportTime() {
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    const interval = setInterval(() => setClock(Date.now()), 60_000)
    return () => clearInterval(interval)
  }, [])
  return Math.max(clock, Date.now())
}
const label = (s: Signal) => (s.source === 'blocked' ? 'Blocked' : s.mood[0].toUpperCase() + s.mood.slice(1))
function digest(r: PerformanceReport) {
  const current = r.signals.filter((s) => !s.historical)
  return [...new Set(current.map(label))].join(' · ') || (r.signals.length ? 'Historical only' : '')
}
export function ReportLink() {
  const { c, e, open } = useOffice()
  const at = useReportTime()
  const data = performanceReport(c, e.id, at)
  const summary = digest(data)
  return (
    <div className="row">
      <button type="button" onClick={() => open(`staff:${e.id}`)}>
        Performance
      </button>
      {summary && <small>{summary}</small>}
    </div>
  )
}
function Note({ employee, signal: s }: { employee: Employee; signal: Signal }) {
  const { c, send, open } = useOffice()
  const job = c.jobs.find((j) => j.id === s.work)
  return (
    <section>
      <strong>{s.source === 'blocked' ? 'Observed blocker' : `Reported · ${label(s)}`}</strong>
      <p>
        {when(s.at)}
        {s.reviewed ? ' · Follow-up recorded' : ''}
      </p>
      <button type="button" onClick={() => open(`assignment:${s.work}`)}>
        {s.work} · {job?.title}
      </button>
      {s.source === 'blocked' && <p>{s.reason}</p>}
      {!c.reviewOnly && !s.reviewed && !employee.archived && (
        <details>
          <summary>Add a note</summary>
          <form
            onSubmit={async (ev) => {
              ev.preventDefault()
              const body = String(new FormData(ev.currentTarget).get('body'))
              await send({
                type: 'followUp',
                employee: employee.id,
                work: s.work,
                observed: s.at,
                source: s.source,
                body,
              })
            }}
          >
            <label>
              Internal follow-up
              <textarea name="body" rows={3} required maxLength={400} />
            </label>
            <small>Saved here. No message will be sent.</small>
            <button type="submit">Save note</button>
          </form>
        </details>
      )}
    </section>
  )
}
function measures(r: PerformanceReport) {
  return [
    ['Assigned', r.assignments],
    ['Open', r.open],
    ['Completed', r.completed],
    ['Metered model time', `${(r.activeMs / 1000).toFixed(1)} s`],
    ['Input tokens', r.input],
    ['Output tokens', r.output],
    ['Unknown receipts', r.unknown],
  ] as const
}
function exportText(c: Company, e: Employee, r: PerformanceReport, at: number) {
  const name = (id: string) => c.employees.find((p) => p.id === id)?.name ?? id
  return `${[
    c.name,
    `${e.name} · ${e.id} · ${e.roles.join(', ')}`,
    when(at),
    ...measures(r).map(([k, v]) => `${k} · ${v}`),
    '',
    'Task observations · latest per assignment, past seven days unless marked historical',
    ...r.signals.map((s) =>
      [
        when(s.at),
        s.work,
        s.source === 'blocked' ? 'Observed blocker' : `Reported · ${label(s)}`,
        s.reason,
        s.historical ? 'Historical' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    ),
    ...(!r.signals.some((s) => s.source === 'reported' && !s.historical) ? ['No recent check-in.'] : []),
    '',
    'Interviews',
    ...interviewText(c, interviews(c, e.id)),
    '',
    'Internal notes',
    ...(c.followUps ?? [])
      .filter((n) => n.employee === e.id)
      .map((n) => [when(n.at), name(n.author), n.work, n.body].join(' · ')),
  ].join('\n')}\n`
}

export function Performance() {
  const { c, section, open } = useOffice()
  const at = useReportTime()
  const employee = c.employees.find((p) => section === `staff:${p.id}` && p.kind === 'ai')
  const records = useMemo(() => interviews(c, employee?.id), [c, employee?.id])
  const team = c.employees.filter((p) => p.kind === 'ai')
  if (!employee)
    return (
      <>
        <Heading>Company · Performance</Heading>
        <section>
          <p>
            Recent task check-ins and current blockers. Select an employee for their report and interviews.
          </p>
          {!team.length && <p>No AI employees yet.</p>}
          {team.map((p) => {
            const r = performanceReport(c, p.id, at)
            return (
              <button className="entry" type="button" key={p.id} onClick={() => open(`staff:${p.id}`)}>
                <span className="shirt" style={{ backgroundColor: p.color }} />
                <span>
                  {p.name} · {p.id}
                  {p.archived ? ' · Archived' : ''}
                  <br />
                  <small>
                    {r.open} open · {r.completed} completed · {digest(r) || 'No recent check-in'}
                    {records.some((record) => record.employee === p.id) && ' · Interview available'}
                  </small>
                </span>
              </button>
            )
          })}
        </section>
      </>
    )
  const r = performanceReport(c, employee.id, at)
  const current = r.signals.filter((s) => !s.historical)
  const older = r.signals.filter((s) => s.historical)
  const notes = (c.followUps ?? []).filter((n) => n.employee === employee.id).reverse()
  const dispatches = c.dispatches ?? []
  const answered = new Set(
    dispatches.filter((d) => d.kind === 'interview' && d.state === 'complete').map((d) => d.parent),
  )
  const inbox = dispatches
    .filter((d) => d.recipient === employee.id && d.state === 'complete' && !answered.has(d.id))
    .reverse()
  const show = (s: Signal) => <Note key={s.source + s.work + s.at} employee={employee} signal={s} />
  return (
    <>
      <Heading>{employee.name} · Performance</Heading>
      <section>
        <p>
          {employee.id} · {employee.roles.join(', ')}
          {employee.archived ? ' · Archived' : ''}
        </p>
        <dl>
          {measures(r).map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>
          <small>All assignments · {when(at)}. Usage includes questions.</small>
        </p>
        <div className="row">
          <button type="button" onClick={() => open('performance')}>
            Team reports
          </button>
          <button
            type="button"
            onClick={() => download(`${employee.id}-report.txt`, exportText(c, employee, r, at))}
          >
            Download report
          </button>
        </div>
      </section>
      <Interviews records={records} />
      {inbox.length > 0 && (
        <details>
          <summary>Internal requests and reports</summary>
          {inbox.map((d) => (
            <section key={d.id}>
              <strong>
                {c.employees.find((p) => p.id === d.employee)?.name} · {d.work}
                {d.action === 'interview' && ' · Interview question'}
                {d.kind === 'interview' && ' · Interview answer'}
              </strong>
              <p>{when(d.updated)}</p>
              <pre>{d.body}</pre>
              <button type="button" onClick={() => open('management')}>
                Decision history
              </button>
            </section>
          ))}
        </details>
      )}
      <Heading>Task check-ins</Heading>
      <section>
        <small>
          Latest per task in the past seven days. A check-in is the AI’s own description. Blockers come from
          work records.
        </small>
        {!current.some((s) => s.source === 'reported') && <p>No recent check-in.</p>}
      </section>
      {current.map(show)}
      {!!older.length && (
        <details>
          <summary>Historical · {older.length}</summary>
          {older.map(show)}
        </details>
      )}
      {!!notes.length && (
        <>
          <Heading>Internal notes</Heading>
          {notes.map((n) => (
            <section key={n.work + n.observed + n.source}>
              <strong>
                {n.work} · {c.employees.find((p) => p.id === n.author)?.name}
              </strong>
              <p>
                {when(n.at)} · {n.body}
              </p>
            </section>
          ))}
        </>
      )}
    </>
  )
}
