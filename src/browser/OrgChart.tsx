import { useLayoutEffect } from 'react'
import { supervisor } from '../core/organization'
import { rankLabel, rankOf } from '../core/ranks'
import { ceo, roster } from '../core/team'
import type { Company, Employee } from '../core/types'
import { Glyph } from './Glyph'
import { modelName, status } from './shared'
import { type SaveMove, useReportingDrag } from './useReportingDrag'
import './orgChart.css'

type ChartProps = {
  company: Company
  selected: string
  select: (id: string) => void
  compact?: boolean
  move?: SaveMove
}

export function hierarchy(c: Company) {
  const children = new Map<string, Employee[]>()
  for (const employee of roster(c)) {
    const boss = supervisor(c, employee.id)
    const reports = children.get(boss) ?? []
    reports.push(employee)
    children.set(boss, reports)
  }
  const rows: Employee[] = []
  function visit(employee: Employee) {
    rows.push(employee)
    for (const report of children.get(employee.id) ?? []) visit(report)
  }
  visit(ceo(c))
  return { children, rows }
}

export default function OrgChart({ company, selected, select, compact, move }: ChartProps) {
  const { children, rows } = hierarchy(company)
  const drag = useReportingDrag(company, move)
  const { viewport } = drag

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
  }, [selected, viewport])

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
          const rank = e.kind === 'human' ? 'Owner' : rankLabel[rankOf(company, e.id)]
          const model = e.kind === 'ai' ? modelName(e.model, company.models) : ''
          const state = status(company, e)
          const label = [e.name, e.id, role, rank, model, e.kind === 'ai' && e.station, state]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={e.id}>
              <button
                type="button"
                data-employee={e.id}
                data-move={drag.state(e.id)}
                {...drag.bind(e.id)}
                aria-label={label}
                title={label}
                aria-pressed={e.id === selected}
                onClick={(ev) => {
                  if (ev.detail === 0 || !drag.suppressClick.current) select(e.id)
                  drag.suppressClick.current = false
                }}
                onContextMenu={(ev) => {
                  ev.preventDefault()
                  if (!drag.suppressClick.current) select(e.id)
                }}
              >
                <span className="orgName">
                  <span className="shirt" style={{ backgroundColor: e.color }} />
                  <strong>{e.name}</strong>
                  {e.paused && <Glyph name="pause" />}
                </span>
                <span className="orgRole">{compact ? rank : `${rank} · ${role}`}</span>
                {!compact && (
                  <span className="orgModel">
                    {model || `${reports?.length ?? 0} direct report${reports?.length === 1 ? '' : 's'}`}
                  </span>
                )}
                <span className="orgInfo">
                  {e.id}
                  {!compact && e.kind === 'ai' && ` · ${e.station}`}
                  {!compact && state !== rank && ` · ${state}`}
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
    <>
      {move && (
        <div role="status" className="orgGuide">
          {drag.note ||
            (company.reviewOnly
              ? 'Select an employee to inspect their profile.'
              : 'Drag an employee onto a new supervisor. Select a name to edit rank, reporting or model.')}
        </div>
      )}
      {drag.source && (
        <span className="orgDragName" ref={drag.badge} aria-hidden="true">
          {drag.source.name}
        </span>
      )}
      <div className={compact ? 'orgChart orgCompact' : 'orgChart'} ref={viewport}>
        {team([rows[0]])}
      </div>
    </>
  )
}
