import { performanceReport, type Signal } from '../core/performance'
import { exportText } from '../core/report'
import type { Employee } from '../core/types'
import { download } from './backup'
import { Heading, useOffice, when } from './shared'

export function ReportLink() {
  const { e, open } = useOffice()
  return (
    <button type="button" onClick={() => open(`staff:${e.id}`)}>
      Performance
    </button>
  )
}

function Note({ employee, signal: s }: { employee: Employee; signal: Signal }) {
  const { c, send, open } = useOffice()
  const job = c.jobs.find((j) => j.id === s.work)
  return (
    <section>
      <strong>{s.source === 'blocked' ? 'Observed blocker' : 'Task check-in'}</strong>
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

export function Performance() {
  const { c, section, open } = useOffice()
  const team = c.employees.filter((p) => p.kind === 'ai')
  const employee = team.find((p) => section === `staff:${p.id}`)
  if (!employee)
    return (
      <>
        <Heading>Team reports</Heading>
        <section>
          {team.length ? (
            <p>Choose an employee to download their report or add a note.</p>
          ) : (
            <p>No AI employees yet.</p>
          )}
          {team.map((p) => (
            <button className="entry" type="button" key={p.id} onClick={() => open(`staff:${p.id}`)}>
              <span className="shirt" style={{ backgroundColor: p.color }} />
              <span>
                {p.name} · {p.id}
                {p.archived ? ' · Archived' : ''}
              </span>
            </button>
          ))}
        </section>
      </>
    )

  const at = Date.now()
  const report = performanceReport(c, employee.id, at)
  const current = report.signals.filter((s) => !s.historical)
  const older = report.signals.filter((s) => s.historical)
  const notes = (c.followUps ?? []).filter((n) => n.employee === employee.id).reverse()
  const inbox = (c.dispatches ?? [])
    .filter((d) => d.recipient === employee.id && d.state === 'complete')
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
        <div className="row">
          <button
            type="button"
            className="primary"
            onClick={() => download(`${employee.id}-report.txt`, exportText(c, employee, report, at))}
          >
            Download report
          </button>
          <button type="button" onClick={() => open('performance')}>
            Team reports
          </button>
        </div>
        {!current.some((s) => s.source === 'reported') && <small>No recent check-in.</small>}
      </section>
      {current.map(show)}
      {older.length > 0 && (
        <details>
          <summary>Earlier check-ins</summary>
          {older.map(show)}
        </details>
      )}
      {notes.length > 0 && (
        <details>
          <summary>Internal notes</summary>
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
        </details>
      )}
      {inbox.length > 0 && (
        <details>
          <summary>Internal requests and reports</summary>
          {inbox.map((d) => (
            <section key={d.id}>
              <strong>
                {c.employees.find((p) => p.id === d.employee)?.name} · {d.work}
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
    </>
  )
}
