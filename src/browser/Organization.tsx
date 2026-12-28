import { useState } from 'react'
import { supervisor } from '../core/organization'
import {
  canLead,
  canStaff,
  canSupervise,
  type Rank,
  rankLabel,
  rankOf,
  ranks,
  reportLimit,
  teamSize,
} from '../core/ranks'
import { roster } from '../core/team'
import type { Employee } from '../core/types'
import OrgChart, { hierarchy } from './OrgChart'
import { Heading, useOffice } from './shared'

function Edit({
  employee,
  choices,
  reports,
}: {
  employee: Employee
  choices: Employee[]
  reports: Employee[]
}) {
  const { c, send } = useOffice()
  const { id } = employee
  const current = supervisor(c, id)
  const savedRank = rankOf(c, id)
  const allowed = c.staffing?.includes(id) ?? false
  const [manager, reportTo] = useState(current)
  const [rank, setRank] = useState<Rank>(savedRank)
  const [staffing, grant] = useState(allowed)
  const ai = employee.kind === 'ai'
  if (!current && !ai) return <small>The CEO heads the company.</small>
  const leads = choices.filter((e) => canSupervise(c, e.id, ai ? rank : 'specialist'))
  const needsManager = !!current && !leads.some((e) => e.id === manager)
  const staffingEligible = canStaff(rank)
  const permission = staffingEligible && staffing
  const count = teamSize(c, id)
  const moveReports =
    ai &&
    !!current &&
    rank !== savedRank &&
    reports.some((e) => !canLead(rank, e.kind === 'ai' ? rankOf(c, e.id) : 'specialist'))
  const changed = manager !== current || permission !== allowed || rank !== savedRank
  const disabled = c.reviewOnly || needsManager || moveReports || !changed
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault()
        if (disabled) return
        void send({
          type: 'supervision',
          id,
          manager,
          staffing: permission,
          ...(ai && current ? { rank } : {}),
        })
      }}
    >
      {ai && current && (
        <label>
          Rank
          <select
            aria-label="Rank"
            disabled={c.reviewOnly}
            value={rank}
            onChange={(ev) => setRank(ev.target.value as Rank)}
          >
            {ranks.map((r) => (
              <option key={r} value={r}>
                {rankLabel[r]}
              </option>
            ))}
          </select>
        </label>
      )}
      {current ? (
        <label>
          Reports to
          <select
            aria-label="Reports to"
            disabled={c.reviewOnly}
            required
            value={needsManager ? '' : manager}
            onChange={(ev) => reportTo(ev.target.value)}
          >
            {needsManager && (
              <option disabled value="">
                Choose a supervisor…
              </option>
            )}
            {leads.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.id} ·{' '}
                {e.kind === 'human' ? 'Owner' : e.roles.includes('CEO') ? 'CEO' : rankLabel[rankOf(c, e.id)]}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <small>CEO · {rankLabel[rank]}</small>
      )}
      {ai && (
        <>
          <label>
            <input
              type="checkbox"
              disabled={c.reviewOnly || !staffingEligible}
              checked={permission}
              onChange={(ev) => grant(ev.target.checked)}
            />{' '}
            Allow staffing proposals
          </label>
          {rank !== savedRank && !moveReports && (
            <small>
              Changing rank stops this employee’s active work and switches shared tool access to permissions/
              {rank}.txt. Review any standing objective again.
            </small>
          )}
          {moveReports ? (
            <small role="alert">
              Reassign {staffingEligible ? 'executive' : 'direct'} reports before changing this rank.
            </small>
          ) : (
            <small>
              {staffingEligible
                ? `${count} direct AI report${count === 1 ? '' : 's'}. Agent hiring stops at ${reportLimit[rank]}.`
                : 'Only managers and executives can supervise or propose staffing changes.'}
              {rank === 'executive' && ' Only the owner can dismiss an executive.'}
              {permission &&
                ' May propose dismissing lower-ranked direct reports. Approval rules and budgets apply.'}
            </small>
          )}
        </>
      )}
      {!c.reviewOnly && (
        <button type="submit" disabled={disabled}>
          Save
        </button>
      )}
    </form>
  )
}

export default function Organization() {
  const { c } = useOffice()
  const { rows, children } = hierarchy(c)
  const [selected, select] = useState(() => roster(c).find((e) => e.kind === 'ai')?.id ?? '')
  const employee =
    rows.find((r) => r.employee.id === selected)?.employee ??
    rows.find((r) => r.employee.kind === 'ai')?.employee ??
    rows[0].employee
  const choices = rows
    .filter((r) => r.employee !== employee && !r.path.includes(employee.id))
    .map((r) => r.employee)
  const key = [
    c.id,
    employee.id,
    rankOf(c, employee.id),
    supervisor(c, employee.id),
    c.staffing?.includes(employee.id),
  ].join('/')
  return (
    <>
      <Heading>Organization</Heading>
      <section>
        <OrgChart compact company={c} selected={employee.id} select={select} />
        <label>
          Employee
          <select aria-label="Employee" value={employee.id} onChange={(ev) => select(ev.target.value)}>
            {rows.map(({ employee: e }) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.id} · {e.roles[0]}
              </option>
            ))}
          </select>
        </label>
        <Edit key={key} employee={employee} choices={choices} reports={children.get(employee.id) ?? []} />
      </section>
    </>
  )
}
