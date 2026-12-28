import { useState } from 'react'
import { supervisor } from '../core/organization'
import { ceo, roster } from '../core/team'
import type { Company, Employee } from '../core/types'
import { Heading, useOffice } from './shared'

function hierarchy(c: Company) {
  const children = new Map<string, Employee[]>()
  for (const employee of roster(c)) {
    const boss = supervisor(c, employee.id)
    const team = children.get(boss) ?? []
    team.push(employee)
    children.set(boss, team)
  }
  const rows: { employee: Employee; path: string[] }[] = []
  function visit(employee: Employee, path: string[]) {
    rows.push({ employee, path })
    for (const report of children.get(employee.id) ?? []) visit(report, [...path, employee.id])
  }
  visit(ceo(c), [])
  return rows
}

function Edit({ employee, choices }: { employee: Employee; choices: Employee[] }) {
  const { c, send } = useOffice()
  const { id } = employee
  const current = supervisor(c, id)
  const allowed = c.staffing?.includes(id) ?? false
  const [manager, reportTo] = useState(current)
  const [staffing, grant] = useState(allowed)
  if (!current && employee.kind === 'human') return <small>The CEO heads the company.</small>
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault()
        void send({ type: 'supervision', id, manager, staffing })
      }}
    >
      {current ? (
        <label>
          Reports to
          <select
            aria-label="Reports to"
            disabled={c.reviewOnly}
            value={manager}
            onChange={(ev) => reportTo(ev.target.value)}
          >
            {choices.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.id} · {e.roles[0]}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <small>The CEO heads the company.</small>
      )}
      {employee.kind === 'ai' && (
        <>
          <label>
            <input
              type="checkbox"
              disabled={c.reviewOnly}
              checked={staffing}
              onChange={(ev) => grant(ev.target.checked)}
            />{' '}
            Allow staffing proposals
          </label>
          <small>
            May propose hires for this team and dismissals of direct AI reports. Approval rules and the Server
            Rack hiring limit apply.
          </small>
        </>
      )}
      {!c.reviewOnly && (
        <button type="submit" disabled={manager === current && staffing === allowed}>
          Save
        </button>
      )}
    </form>
  )
}

export default function Organization() {
  const { c } = useOffice()
  const rows = hierarchy(c)
  const [selected, select] = useState(() => roster(c).find((e) => e.kind === 'ai')?.id ?? '')
  const employee =
    rows.find((r) => r.employee.id === selected)?.employee ??
    rows.find((r) => r.employee.kind === 'ai')?.employee ??
    rows[0].employee
  const choices = rows
    .filter((r) => r.employee !== employee && !r.path.includes(employee.id))
    .map((r) => r.employee)
  const key = [c.id, employee.id, supervisor(c, employee.id), c.staffing?.includes(employee.id)].join('/')
  return (
    <>
      <Heading>Organization</Heading>
      <section>
        <label>
          Employee
          <select
            aria-label="Employee"
            size={Math.min(rows.length, 5)}
            value={employee.id}
            onChange={(ev) => select(ev.target.value)}
          >
            {rows.map(({ employee: e, path }) => (
              <option key={e.id} value={e.id}>
                {path.length ? `${'\u00a0\u00a0'.repeat(Math.min(path.length, 5))}↳ ` : 'CEO · '}
                {e.name} · {e.id}
              </option>
            ))}
          </select>
        </label>
        <Edit key={key} employee={employee} choices={choices} />
      </section>
    </>
  )
}
