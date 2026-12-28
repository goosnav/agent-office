import { check } from './inventory'
import { ceo, person, roster } from './team'
import type { Command, Company } from './types'

// The CEO is the default for every unassigned seat, including new hires.
export function supervisor(c: Company, id: string): string {
  const lead = ceo(c).id
  if (person(c, id).id === lead) return ''
  return c.reporting && Object.hasOwn(c.reporting, id) ? c.reporting[id] : lead
}

export function checkOrganization(c: Company): void {
  const people = roster(c)
  const active = new Map(people.map((e) => [e.id, e]))
  check(active.size === people.length, 'Duplicate employee ID.')
  const lead = ceo(c).id
  const staffing = c.staffing ?? []
  check(new Set(staffing).size === staffing.length, 'Duplicate staffing permission.')
  check(
    staffing.every((id) => active.get(id)?.kind === 'ai'),
    'Only current AI employees can receive staffing permission.',
  )

  const reporting = c.reporting ?? {}
  for (const [id, boss] of Object.entries(reporting)) {
    check(id !== lead, 'The CEO has no supervisor.')
    check(active.has(id) && active.has(boss), 'Choose a current employee and supervisor.')
  }
  // Every explicit chain must end at an implicit CEO link.
  for (const id of Object.keys(reporting)) {
    const seen = new Set<string>()
    let cursor = id
    while (Object.hasOwn(reporting, cursor)) {
      check(!seen.has(cursor), 'An employee cannot report to themselves or one of their reports.')
      seen.add(cursor)
      cursor = reporting[cursor]
    }
  }
}

export function configureSupervision(c: Company, x: Extract<Command, { type: 'supervision' }>): string {
  const { id, manager, staffing } = x
  const employee = person(c, id)
  const lead = ceo(c).id
  check(id === lead ? !manager : !!manager, 'Choose a supervisor for everyone except the CEO.')
  const reporting = { ...c.reporting }
  if (manager && manager !== lead) reporting[id] = manager
  else delete reporting[id]
  const allowed = new Set(c.staffing)
  if (staffing) allowed.add(id)
  else allowed.delete(id)
  const change = { reporting, staffing: [...allowed] }
  checkOrganization({ ...c, ...change })
  Object.assign(c, change)
  const role = manager ? `reports to ${manager}` : 'CEO'
  return `${employee.name} · ${id} · ${role} · staffing proposals ${staffing ? 'enabled' : 'off'}`
}

// After the role change, the former CEO and their direct reports default
// to the successor. Existing teams and personal grants stay with their IDs.
export function transferReporting(c: Company, previousCEO: string, nextCEO: string): void {
  if (!c.reporting) return
  delete c.reporting[nextCEO]
  for (const [id, boss] of Object.entries(c.reporting))
    if (boss === previousCEO || boss === nextCEO) delete c.reporting[id]
}

export function retireReporting(c: Company, id: string): void {
  const boss = supervisor(c, id)
  check(boss && person(c, id).kind === 'ai', 'The human owner and CEO cannot be retired.')
  if (c.staffing) c.staffing = c.staffing.filter((entry) => entry !== id)
  if (!c.reporting) return
  delete c.reporting[id]
  const lead = ceo(c).id
  for (const [report, manager] of Object.entries(c.reporting)) {
    if (manager !== id) continue
    if (boss === lead) delete c.reporting[report]
    else c.reporting[report] = boss
  }
}
