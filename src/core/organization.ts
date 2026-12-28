import { check } from './records'
import { assignedRank, canStaff, canSupervise, type Rank, rankOf, rankLabel } from './ranks'
import type { Dispatch, Policy } from './managementTypes'
import { ceo, person, roster } from './team'
import type { Command, Company } from './types'

// The CEO is the default for every unassigned seat, including new hires.
export function supervisor(c: Company, id: string): string {
  const lead = ceo(c).id
  if (person(c, id).id === lead) return ''
  return c.reporting && Object.hasOwn(c.reporting, id) ? c.reporting[id] : lead
}

// Both the org chart and the editor check the proposed reporting line.
// A branch moves as a unit, so none of its descendants can be its new head.
export function reportingIssue(c: Company, id: string, manager: string, rank: Rank = rankOf(c, id)) {
  if (id === ceo(c).id) return 'The CEO has no supervisor.'
  const report = person(c, id).kind === 'human' ? 'specialist' : rank
  if (!canSupervise(c, manager, report))
    return report === 'executive'
      ? 'Executives report to the owner or another executive.'
      : 'Choose a manager or executive.'
  const seen = new Set([id])
  for (let boss = manager; boss; boss = supervisor(c, boss)) {
    if (seen.has(boss)) return 'An employee cannot report to themselves or one of their reports.'
    seen.add(boss)
  }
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

  check(
    staffing.every((id) => canStaff(rankOf(c, id))),
    'Only managers and executives can receive staffing permission.',
  )
  const reporting = c.reporting ?? {}
  for (const [id, boss] of Object.entries(reporting)) {
    check(id !== lead, 'The CEO has no supervisor.')
    check(active.has(id) && active.has(boss), 'Choose a current employee and supervisor.')
    check(
      canSupervise(c, boss, active.get(id)?.kind === 'human' ? 'specialist' : rankOf(c, id)),
      'Choose a manager or executive. Executives can report only to the owner or another executive.',
    )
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
  check(
    !x.rank || (employee.kind === 'ai' && (id !== lead || x.rank === 'executive')),
    'The owner and CEO keep executive authority.',
  )
  const reporting = { ...c.reporting }
  if (manager && manager !== lead) reporting[id] = manager
  else delete reporting[id]
  const allowed = new Set(c.staffing)
  if (staffing) allowed.add(id)
  else allowed.delete(id)
  // Resolve unranked historical employees before applying any changes. Setting
  // a grant or a reporting line cannot itself promote a specialist.
  const rank = x.rank ?? rankOf(c, id)
  const change = { reporting, staffing: [...allowed] }
  const employees = c.employees.map((p) => (p === employee && p.kind === 'ai' ? { ...p, rank } : p))
  if (manager) {
    const issue = reportingIssue(c, id, manager, rank)
    if (issue) throw Error(issue)
  }
  checkOrganization({ ...c, ...change, employees })
  preserveSupervisor(c, id)
  if (employee.kind === 'ai') {
    // Saving CEO staffing can echo the effective rank. Keep the underlying appointment.
    if (id === lead) employee.rank ??= assignedRank(c, employee)
    else employee.rank = rank
  }
  Object.assign(c, change)
  const role = manager ? `reports to ${manager}` : 'CEO'
  return `${employee.name} · ${id} · ${rankLabel[rank]} · ${role} · staffing proposals ${staffing ? 'enabled' : 'off'}`
}

// In legacy companies the last report may be the sole record of a
// manager's rank. Moving that report must not silently demote the manager.
function preserveSupervisor(c: Company, id: string) {
  const manager = c.reporting?.[id]
  if (!manager) return
  const boss = person(c, manager)
  if (boss.kind === 'ai') boss.rank ??= assignedRank(c, boss)
}

// After the role change, the former CEO and their direct reports default
// to the successor. Keep grants only where the employee's rank still allows them.
export function transferReporting(c: Company, previousCEO: string, nextCEO: string): void {
  if (c.staffing && !canStaff(rankOf(c, previousCEO)))
    c.staffing = c.staffing.filter((id) => id !== previousCEO)
  if (!c.reporting) return
  preserveSupervisor(c, nextCEO)
  delete c.reporting[nextCEO]
  for (const [id, boss] of Object.entries(c.reporting))
    if (boss === previousCEO || boss === nextCEO) delete c.reporting[id]
}

export function retireReporting(c: Company, id: string): void {
  const boss = supervisor(c, id)
  check(boss && person(c, id).kind === 'ai', 'The human owner and CEO cannot be retired.')
  preserveSupervisor(c, id)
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

// Team policies are independent by manager. Older records without a scope
// share the one company policy with explicitly company-wide records.
export function policySlot(p: { scope?: 'company' | 'team'; manager: string }) {
  return p.scope === 'team' ? p.manager : ''
}

export function mandates(c: Company) {
  const latest = new Map<string, Policy>()
  for (const p of c.management ?? []) latest.set(policySlot(p), p)
  return latest
}

export function policyFor(c: Company, owner: string) {
  const latest = mandates(c)
  if (!latest.size || !roster(c).some((e) => e.id === owner)) return
  // Start one level above the owner, including when the owner manages a team.
  for (let boss = supervisor(c, owner); boss; boss = supervisor(c, boss)) {
    const team = latest.get(boss)
    if (team?.enabled) return team
  }
  const company = latest.get('')
  if (company?.enabled) return company
}

export function currentMandate(c: Company, d: Dispatch) {
  const job = c.jobs.find((j) => j.id === d.work)
  if (!job || (d.subject && d.subject !== job.owner)) return
  const p = policyFor(c, job.owner)
  if (p?.revision === d.policy) return p
}
