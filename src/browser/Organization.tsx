import { useState } from 'react'
import { reportingIssue, supervisor } from '../core/organization'
import {
  canLead,
  canStaff,
  type Rank,
  rankLabel,
  rankOf,
  ranks,
  reportLimit,
  teamAllowance,
} from '../core/ranks'
import { isHosted, isPlan } from '../core/source'
import { offline, roster } from '../core/team'
import type { Company, Employee } from '../core/types'
import OrgChart, { hierarchy } from './OrgChart'
import { moveWarning } from './useReportingDrag'
import { Heading, modelName, useOffice } from './shared'

function saved(c: Company, employee: Employee) {
  const { id } = employee
  return {
    rank: rankOf(c, id),
    manager: supervisor(c, id),
    staffing: c.staffing?.includes(id) ?? false,
    model: employee.model,
  }
}

// Keep one draft for rank, supervisor and staffing. Never infer a promotion
// from a title, model or reporting change.
export function useSupervision(c: Company, employee: Employee) {
  const { id } = employee
  const current = saved(c, employee)
  const [initial] = useState(current)
  const [chosen, reportTo] = useState<string>()
  const manager = chosen ?? current.manager
  const [rank, setRank] = useState(initial.rank)
  const [staffing, grant] = useState(initial.staffing)
  const ai = employee.kind === 'ai'
  const people = roster(c)
  const leads = initial.manager ? people.filter((e) => !reportingIssue(c, id, e.id, rank)) : []
  const needsManager = !!initial.manager && !leads.some((e) => e.id === manager)
  const moveReports =
    ai && rank !== initial.rank
      ? people.filter(
          (e) =>
            supervisor(c, e.id) === id && !canLead(rank, e.kind === 'ai' ? rankOf(c, e.id) : 'specialist'),
        )
      : []
  const changed = manager !== current.manager || staffing !== initial.staffing || rank !== initial.rank
  const stale =
    (chosen !== undefined && current.manager !== initial.manager) ||
    current.rank !== initial.rank ||
    current.staffing !== initial.staffing ||
    current.model !== initial.model
  const blocked = c.reviewOnly || needsManager || !!moveReports.length || stale
  function changeRank(next: Rank) {
    setRank(next)
    // Present staffing as an explicit, editable choice when promoting.
    // Lowering rank clears the grant unless the owner opts in again.
    grant(
      next === initial.rank
        ? initial.staffing
        : canStaff(next) && ranks.indexOf(next) < ranks.indexOf(initial.rank),
    )
  }
  return {
    initial,
    leads,
    needsManager,
    moveReports,
    changed,
    blocked,
    stale,
    rank,
    changeRank,
    reportTo,
    grant,
    fields: { manager, staffing, ...(ai && initial.manager ? { rank } : {}) },
  }
}

export function EmployeeModel({ value, change }: { value: string; change: (model: string) => void }) {
  const { c } = useOffice()
  const disconnected = value !== offline && !c.models.includes(value)
  return (
    <>
      <label>
        Model
        <select
          aria-label="Model"
          disabled={c.reviewOnly}
          value={value}
          onChange={(ev) => change(ev.target.value)}
        >
          {disconnected && (
            <option disabled value={value}>
              {modelName(value)} · Disconnected
            </option>
          )}
          {[offline, ...c.models].map((m) => (
            <option key={m} value={m}>
              {modelName(m, c.models)}
            </option>
          ))}
        </select>
      </label>
      <small>
        {disconnected
          ? 'Reconnect in Server Rack or choose a different model.'
          : value === offline
            ? 'Local rules use no AI.'
            : isPlan(value)
              ? 'CLI plan · Task context goes to the provider.'
              : isHosted(value)
                ? 'Billed API · Task context goes to the provider.'
                : 'Local Ollama · Runs on this computer.'}
      </small>
    </>
  )
}

export function SupervisionFields({
  employee,
  draft,
  model,
}: {
  employee: Employee
  draft: ReturnType<typeof useSupervision>
  model: string
}) {
  const { c } = useOffice()
  const { initial, rank, changeRank, leads, needsManager, reportTo, moveReports, grant, stale } = draft
  const { manager, staffing } = draft.fields
  const ai = employee.kind === 'ai'
  const { used, pending } = teamAllowance(c, employee.id)
  const warning =
    manager && !needsManager && manager !== supervisor(c, employee.id) && moveWarning(c, employee.id, manager)
  if (!initial.manager && !ai) return <small>The owner is CEO and heads the company.</small>
  return (
    <>
      {stale && <small role="alert">This employee changed. Reopen their profile before saving.</small>}
      {initial.manager ? (
        <div className="reportingFields">
          {ai && (
            <label>
              Rank
              <select
                aria-label="Rank"
                disabled={c.reviewOnly}
                value={rank}
                onChange={(ev) => changeRank(ev.target.value as Rank)}
              >
                {ranks.map((r) => (
                  <option key={r} value={r}>
                    {rankLabel[r]}
                  </option>
                ))}
              </select>
            </label>
          )}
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
                  {e.kind === 'human'
                    ? 'Owner'
                    : e.roles.includes('CEO')
                      ? 'CEO'
                      : rankLabel[rankOf(c, e.id)]}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <small>CEO · {rankLabel[rank]}</small>
      )}
      {warning && <small role="alert">{warning}</small>}
      {ai && (
        <>
          <label>
            <input
              type="checkbox"
              disabled={c.reviewOnly || !canStaff(rank)}
              checked={staffing}
              onChange={(ev) => grant(ev.target.checked)}
            />{' '}
            Allow staffing proposals
          </label>
          {moveReports.length ? (
            <small role="alert">
              Reassign {moveReports.map((e) => e.name).join(', ')} before lowering this rank.
            </small>
          ) : canStaff(rank) ? (
            <>
              <small>
                {used} direct AI report{used === 1 ? '' : 's'}. {pending ? `${pending} pending hires. ` : ''}
                Agent hiring stops at {reportLimit[rank]}.
                {rank === 'executive' && ' Only the owner can dismiss an executive.'}
              </small>
              {staffing ? (
                <small>
                  May propose hiring or dismissing{' '}
                  {rank === 'executive' ? 'managers, specialists and operators' : 'specialists and operators'}{' '}
                  on this team. Approval rules and hiring limits apply.
                </small>
              ) : (
                <small>
                  Staffing is off. Check the box and save to allow hire and dismissal requests in chat.
                </small>
              )}
            </>
          ) : (
            <small>
              {rank === 'specialist'
                ? 'Can review work under a Company objective.'
                : 'Works on assigned tasks.'}{' '}
              No direct reports or staffing authority.
            </small>
          )}
          {(rank !== initial.rank || model !== initial.model) && (
            <small role="status">
              Saving stops active work. Review any standing objective again.
              {rank !== initial.rank && ` Shared access changes to permissions/${rank}.txt.`}
            </small>
          )}
        </>
      )}
    </>
  )
}

function Edit({ employee }: { employee: Employee }) {
  const { c, send } = useOffice()
  const draft = useSupervision(c, employee)
  const [model, select] = useState(employee.model)
  const disabled = draft.blocked || (!draft.changed && model === employee.model)
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault()
        if (disabled) return
        void send({
          type: 'supervision',
          id: employee.id,
          ...draft.fields,
          ...(model !== employee.model ? { model } : {}),
        })
      }}
    >
      <SupervisionFields employee={employee} draft={draft} model={model} />
      {employee.kind === 'ai' && <EmployeeModel value={model} change={select} />}
      {!c.reviewOnly && (draft.initial.manager || employee.kind === 'ai') && (
        <button type="submit" disabled={disabled}>
          Save
        </button>
      )}
    </form>
  )
}

export default function Organization() {
  const { c } = useOffice()
  const { rows } = hierarchy(c)
  const [selected, select] = useState(() => roster(c).find((e) => e.kind === 'ai')?.id ?? '')
  const employee = rows.find((e) => e.id === selected) ?? rows.find((e) => e.kind === 'ai') ?? rows[0]
  return (
    <>
      <Heading>Organization</Heading>
      <section>
        <OrgChart compact company={c} selected={employee.id} select={select} />
        <label>
          Employee
          <select aria-label="Employee" value={employee.id} onChange={(ev) => select(ev.target.value)}>
            {rows.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} · {e.id} · {e.roles[0]}
              </option>
            ))}
          </select>
        </label>
        <Edit key={JSON.stringify([c.id, employee.id, saved(c, employee)])} employee={employee} />
      </section>
    </>
  )
}
