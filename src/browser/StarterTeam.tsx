import { useState } from 'react'
import { analysts, colors, offline } from '../core/team'
import type { Profile } from '../core/types'

export const templates: { name: string; description: string; purpose: string; people: Profile[] }[] = [
  {
    name: 'Blank company',
    description: 'Start with your own desk. Add employees now or hire later.',
    purpose: '',
    people: [],
  },
  {
    name: 'Inventory team',
    description: 'Miles checks stock and Julian reviews the figures. Works with local rules.',
    purpose: 'Track stock against targets and flag shortages after accounting for incoming orders.',
    people: analysts,
  },
  {
    name: 'Writing team',
    description: 'Marco writes and Julian edits. Writing requires a connected local model.',
    purpose: 'Prepare clear staff announcements and check each draft against the original brief.',
    people: [
      {
        ...analysts[0],
        name: 'Marco',
        roles: ['Writer'],
        charter: 'Write internal communications for the team.',
        personality: 'Friendly, concise and warm.',
      },
      {
        ...analysts[1],
        roles: ['Editor'],
        charter: 'Check staff communications against the supplied facts.',
        personality: 'Practical and concise.',
      },
    ],
  },
]

const defaults = [
  ['Ben', 'Assistant', 'Summarize requests and identify the next step.', 'Calm, helpful and direct.'],
  ['Noah', 'Reviewer', 'Verify claims against the source and flag gaps.', 'Careful and fair.'],
  ['Arthur', 'Coordinator', 'Turn a brief into a plan with clear handoffs.', 'Organized and encouraging.'],
  ['Oscar', 'Analyst', 'Compare figures and explain what changed.', 'Curious and precise.'],
  ['Daniel', 'Writer', 'Draft updates for colleagues in plain language.', 'Warm and conversational.'],
  ['Felix', 'Editor', 'Check drafts for accuracy, tone and clarity.', 'Diplomatic and thorough.'],
  ['Theo', 'Planner', 'Identify dependencies and suggest an order of work.', 'Patient and practical.'],
  ['Hugo', 'Researcher', 'Compare the supplied sources and note uncertainties.', 'Inquisitive and candid.'],
  ['Simon', 'Support specialist', 'Draft clear replies to common questions.', 'Friendly and reassuring.'],
  ['Ethan', 'Stock clerk', 'Check quantities against inventory records.', 'Methodical and observant.'],
  ['Victor', 'Technical writer', 'Turn process notes into step-by-step guides.', 'Logical and specific.'],
  ['Lucas', 'Proofreader', 'Check names, dates and wording before review.', 'Attentive and tactful.'],
]
const shirts = [...colors.slice(1), '#894b32', '#555fa1', '#a64455', '#4097ab', '#687275']

function newEmployee(people: Profile[]): Profile {
  const taken = new Set(people.map((p) => p.name.trim().toLowerCase()))
  const [name, role, charter, personality] =
    defaults.find(([n]) => !taken.has(n.toLowerCase())) ?? defaults[0]
  const color = shirts.find((shade) => people.every((p) => p.color.toLowerCase() !== shade)) ?? shirts[0]
  return { name, roles: [role], charter, personality, color, model: offline }
}

export function StarterTeam({
  people,
  onChange,
}: {
  people: Profile[]
  onChange: (people: Profile[]) => void
}) {
  const [selected, select] = useState(0)
  const index = Math.min(selected, people.length - 1)
  const person = people[index]
  const choices = people.map((p, i) => {
    const label = `${i + 1}. ${p.name.trim() || 'Unnamed'} · ${p.roles[0]?.trim() || 'No role'}`
    return p.charter.trim() && p.personality.trim() ? label : `${label} (incomplete)`
  })
  function edit(change: Partial<Profile>) {
    onChange(people.map((p, i) => (i === index ? { ...p, ...change } : p)))
  }
  return (
    <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      {!person && <p>You can start on your own and hire later.</p>}
      <div className="row" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
        {person && (
          <label style={{ minWidth: 0, flex: '1 1 185px' }}>
            Employee
            <select aria-label="Employee" value={index} onChange={(ev) => select(Number(ev.target.value))}>
              {choices.map((label, i) => (
                <option key={label} value={i}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row">
          <button
            type="button"
            disabled={people.length >= 12}
            onClick={() => {
              select(people.length)
              onChange([...people, newEmployee(people)])
            }}
          >
            Add employee
          </button>
          {person && (
            <button
              type="button"
              onClick={() => {
                select(Math.max(0, Math.min(index, people.length - 2)))
                onChange(people.filter((_, i) => i !== index))
              }}
            >
              Remove
            </button>
          )}
        </div>
      </div>
      {person && (
        <>
          <div
            style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr) 50px', gap: 7 }}
          >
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
                onChange={(ev) => edit({ roles: [ev.target.value] })}
              />
            </label>
            <label>
              Shirt
              <input type="color" value={person.color} onChange={(ev) => edit({ color: ev.target.value })} />
            </label>
          </div>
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
