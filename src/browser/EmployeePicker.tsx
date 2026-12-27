import type { Profile } from '../core/types'
import { Icon } from './shared'
import './employees.css'

// A negative index is the unsaved hire, outside the existing roster.
export function EmployeePicker({
  people,
  index,
  pick,
  disabled,
  allowHire,
}: {
  people: Profile[]
  index: number
  pick: (index: number) => void
  disabled?: boolean
  allowHire?: boolean
}) {
  function arrow(direction: -1 | 1) {
    const next = index + direction
    const title = direction < 0 ? 'Previous employee' : 'Next employee'
    return (
      <button
        type="button"
        title={title}
        aria-label={title}
        disabled={disabled || next < 0 || next >= people.length}
        onClick={() => pick(next)}
      >
        <Icon name={direction < 0 ? 'back' : 'forward'} />
      </button>
    )
  }
  return (
    <div className="employeePicker">
      {arrow(-1)}
      <label>
        {index < 0 ? 'Employee' : `Employee · ${index + 1} of ${people.length}`}
        <select
          aria-label="Employee"
          value={index}
          disabled={disabled}
          onChange={(ev) => pick(Number(ev.target.value))}
        >
          {people.map((p, i) => {
            const name = p.name.trim() || 'Unnamed'
            const roles = p.roles.join(', ').trim() || 'No role'
            const complete = p.name.trim() && p.roles[0]?.trim() && p.charter.trim() && p.personality.trim()
            const choice = `${i + 1}. ${name} · ${roles}${complete ? '' : ' (incomplete)'}`
            return (
              <option value={i} key={choice}>
                {choice}
              </option>
            )
          })}
          {allowHire && <option value={-1}>New employee…</option>}
        </select>
      </label>
      {arrow(1)}
    </div>
  )
}
