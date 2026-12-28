import { useState } from 'react'
import { canLead, canStaff, type Rank, rankLabel, ranks, rankSchema } from '../core/ranks'
import { type Job, jobs, newEmployee, options } from '../core/rosterTemplates'
import { removeStarter, type Starter } from '../core/starter'
import type { Positions } from '../core/types'
import { EmployeePicker } from './EmployeePicker'
import { Glyph } from './Glyph'

export { freeColor, newEmployee, templates } from '../core/rosterTemplates'

export function RankPicker({
  value,
  change,
  allowed,
}: {
  value: Rank
  change: (rank: Rank) => void
  allowed?: (rank: Rank) => boolean
}) {
  return (
    <label>
      Rank
      <select aria-label="Rank" value={value} onChange={(ev) => change(rankSchema.parse(ev.target.value))}>
        {ranks.map((rank) => (
          <option key={rank} value={rank} disabled={allowed && !allowed(rank)}>
            {rankLabel[rank]}
          </option>
        ))}
      </select>
    </label>
  )
}

export function StaffingChoice({ enabled, change }: { enabled: boolean; change: (grant: boolean) => void }) {
  return (
    <label className="row profileChoice">
      <input type="checkbox" checked={enabled} onChange={(ev) => change(ev.target.checked)} />
      Allow staffing proposals
    </label>
  )
}

export function RoleTemplate({ profile, apply }: { profile: Job; apply: (job: Job) => void }) {
  const { roles, charter, personality } = profile
  const main = roles[0] === 'CEO' ? 1 : 0
  const current = jobs.find(
    (p) => p.roles[0] === roles[main] && p.charter === charter && p.personality === personality,
  )
  return (
    <label className="space" style={{ minWidth: 0 }}>
      Role template
      <select
        aria-label="Role template"
        value={current?.roles[0] ?? ''}
        onChange={(ev) => {
          const next = options.find((p) => p.roles[0] === ev.target.value)
          if (
            !next ||
            (!current &&
              (charter.trim() || personality.trim()) &&
              !confirm('Replace the role, job description and personality with this template?'))
          )
            return
          const updated = [...roles]
          updated[main] = next.roles[0]
          apply({ roles: updated, charter: next.charter, personality: next.personality })
        }}
      >
        <option value="" disabled>
          Custom
        </option>
        {options.map((p) => (
          <option key={p.roles[0]}>{p.roles[0]}</option>
        ))}
      </select>
    </label>
  )
}

export function StarterTeam({
  people,
  onChange,
  size,
}: {
  people: Starter[]
  onChange: (people: Starter[]) => void
  size: Positions
}) {
  const [selected, select] = useState(0)
  const index = Math.min(selected, people.length - 1)
  const person = people[index]
  const lead = people.find((p) => person?.reportsTo && p.station === person.reportsTo)
  const reports = people.filter((p) => person?.station && p.reportsTo === person.station)
  const rank = person?.rank ?? (reports.length ? 'manager' : 'specialist')
  function edit(change: Partial<Starter>) {
    onChange(people.map((p, i) => (i === index ? { ...p, ...change } : p)))
  }
  return (
    <div className="starterTeam">
      {!person && <p>You can start on your own and hire later.</p>}
      <div className="employeeNav">
        {person && <EmployeePicker people={people} index={index} pick={select} />}
        <div className="row">
          <button
            type="button"
            disabled={people.length >= size}
            onClick={() => {
              select(people.length)
              const addition = newEmployee(people)
              onChange([...people, { ...addition, staffing: canStaff(addition.rank ?? 'specialist') }])
            }}
          >
            <Glyph name="add" /> Add employee
          </button>
          {person && (
            <button
              type="button"
              onClick={() => {
                select(Math.max(0, Math.min(index, people.length - 2)))
                onChange(removeStarter(people, index))
              }}
            >
              <Glyph name="remove" /> Remove
            </button>
          )}
        </div>
      </div>
      {person && (
        <>
          {people.some((p) => p.reportsTo || p.objective) && (
            <small>Reports to {lead?.name ?? 'CEO'} · Edit in Management → Organization</small>
          )}
          <div className="row">
            <RoleTemplate profile={person} apply={(job) => edit({ ...job, objective: undefined })} />
            <RankPicker
              value={rank}
              change={(next) => edit({ rank: next, staffing: canStaff(next) })}
              allowed={(rank) =>
                (!lead || canLead(lead.rank ?? 'manager', rank)) &&
                reports.every((p) => canLead(rank, p.rank ?? 'specialist'))
              }
            />
          </div>
          {canStaff(rank) && (
            <StaffingChoice enabled={!!person.staffing} change={(staffing) => edit({ staffing })} />
          )}
          <div className="employeeFields">
            <label>
              Name
              <input
                required
                maxLength={180}
                value={person.name}
                onChange={(ev) => edit({ name: ev.target.value })}
              />
            </label>
            <label>
              Role
              <input
                required
                maxLength={180}
                value={person.roles[0]}
                onChange={(ev) => edit({ roles: [ev.target.value, ...person.roles.slice(1)] })}
              />
            </label>
            <label>
              Shirt
              <input type="color" value={person.color} onChange={(ev) => edit({ color: ev.target.value })} />
            </label>
          </div>
          {person.objective !== undefined && (
            <label>
              Team objective
              <textarea
                rows={3}
                maxLength={600}
                value={person.objective}
                required
                onChange={(ev) => edit({ objective: ev.target.value })}
              />
            </label>
          )}
          {person.roles.length > 1 && <small>Also assigned to {person.roles.slice(1).join(', ')}</small>}
          <label>
            Job description
            <textarea
              aria-label="Job description"
              required
              rows={2}
              maxLength={4000}
              value={person.charter}
              onChange={(ev) => edit({ charter: ev.target.value })}
            />
          </label>
          <label>
            Personality
            <textarea
              aria-label="Personality"
              required
              rows={2}
              maxLength={4000}
              value={person.personality}
              onChange={(ev) => edit({ personality: ev.target.value })}
            />
          </label>
        </>
      )}
    </div>
  )
}
