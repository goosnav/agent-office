import { useLayoutEffect, useRef } from 'react'
import { supervisor } from '../core/organization'
import { ceo, roster } from '../core/team'
import type { Company, Employee } from '../core/types'
import { Glyph } from './Glyph'
import { status } from './shared'
import './orgChart.css'

type ChartProps = {
  company: Company
  selected: string
  select: (id: string) => void
  compact?: boolean
}

export function hierarchy(c: Company) {
  const children = new Map<string, Employee[]>()
  for (const employee of roster(c)) {
    const boss = supervisor(c, employee.id)
    const reports = children.get(boss) ?? []
    reports.push(employee)
    children.set(boss, reports)
  }
  const rows: { employee: Employee; path: string[] }[] = []
  function visit(employee: Employee, path: string[]) {
    rows.push({ employee, path })
    for (const report of children.get(employee.id) ?? []) visit(report, [...path, employee.id])
  }
  visit(ceo(c), [])
  return { children, rows }
}

export default function OrgChart({ company, selected, select, compact }: ChartProps) {
  const { children, rows } = hierarchy(company)
  const viewport = useRef<HTMLDivElement>(null)

  // Pan only the chart when the employee picker changes, leaving the editor in place.
  useLayoutEffect(() => {
    const frame = viewport.current
    if (!frame) return
    function reveal() {
      const el = frame?.querySelector<HTMLButtonElement>(`button[data-employee="${CSS.escape(selected)}"]`)
      if (!frame || !el) return
      const bounds = frame.getBoundingClientRect()
      const node = el.getBoundingClientRect()
      if (node.left < bounds.left || node.right > bounds.right)
        frame.scrollLeft += node.left + node.width / 2 - bounds.left - bounds.width / 2
      if (node.top < bounds.top || node.bottom > bounds.bottom)
        frame.scrollTop += node.bottom - bounds.bottom + 10
    }
    const resize = new ResizeObserver(reveal)
    resize.observe(frame)
    if (frame.firstElementChild) resize.observe(frame.firstElementChild)
    return () => resize.disconnect()
  }, [selected])

  function team(people: Employee[], manager?: Employee, adjacent = false) {
    const pair = people.length > (adjacent ? 2 : 3)
    const stack = adjacent && people.length > 1 && people.every((e) => !children.has(e.id))
    return (
      <ul
        aria-label={manager ? `Reports to ${manager.name} · ${manager.id}` : 'Reporting lines'}
        className={[pair && 'orgPairs', stack && 'orgStack'].filter(Boolean).join(' ')}
      >
        {people.map((e) => {
          const reports = children.get(e.id)
          const role = e.roles.join(' · ')
          const label = [e.name, e.id, role, e.paused && 'Paused'].filter(Boolean).join(' · ')
          return (
            <li key={e.id}>
              <button
                type="button"
                data-employee={e.id}
                aria-label={label}
                title={label}
                aria-pressed={e.id === selected}
                onClick={() => select(e.id)}
                onContextMenu={(ev) => {
                  ev.preventDefault()
                  select(e.id)
                }}
              >
                <span className="orgName">
                  <span className="shirt" style={{ backgroundColor: e.color }} />
                  <strong>{e.name}</strong>
                  {e.paused && <Glyph name="pause" />}
                </span>
                <span className="orgRole">{role}</span>
                <span className="orgInfo">
                  {e.id}
                  {!compact && (
                    <>
                      {' '}
                      · {e.kind === 'ai' && `${e.station} · `}
                      {status(company, e)}
                    </>
                  )}
                </span>
              </button>
              {reports && team(reports, e, people.length > 1)}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <div className={compact ? 'orgChart orgCompact' : 'orgChart'} ref={viewport}>
      {team([rows[0].employee])}
    </div>
  )
}
