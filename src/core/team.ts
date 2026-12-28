import type { Company, Employee, Profile } from './types'
import { available, seats } from './seats'
import { check } from './records'
import { canStaff } from './ranks'

export const colors = ['#417692', '#b75132', '#438465', '#bd8829', '#785491', '#955074', '#31878d', '#536439']
export const offline = 'Local rules'
export const exampleOwner = 'Adam'
export const analysts: Profile[] = [
  {
    name: 'Miles',
    roles: ['Inventory analyst'],
    color: colors[1],
    personality: 'Methodical and curious. Points out missing evidence before drawing a conclusion.',
    charter: 'Compare available and incoming units to the target. Prepare a sourced report.',
    model: offline,
  },
  {
    name: 'Julian',
    roles: ['Operations reviewer'],
    color: colors[2],
    personality: 'Skeptical and concise. Double-checks assumptions and explains the exception first.',
    charter: 'Read the source independently and check every figure before accepting a handoff.',
    model: offline,
  },
]
// Only untouched Northstar profiles use the current sample cast. Leave authored text as written.
export function refreshExampleNames(c: Company) {
  if (!c.example || c.reviewOnly) return
  for (const e of c.employees) {
    if (e.revision !== 1) continue
    if (e.id === 'E-01' && e.name === 'Alex') e.name = exampleOwner
    if (e.id === 'E-17' && e.name === 'Mina') e.name = analysts[0].name
    if (e.id === 'E-02' && e.name === 'Jules') e.name = analysts[1].name
  }
}
export function person(c: Company, id: string) {
  const e = c.employees.find((e) => !e.archived && e.id === id)
  check(e, 'This employee is no longer active.')
  return e
}
export function human(c: Company) {
  const owner = c.employees.find((e) => e.kind === 'human')
  check(owner, 'Missing company owner.')
  return owner
}
export function ceo(c: Company) {
  const lead = roster(c).find((e) => e.roles.includes('CEO'))
  check(lead, 'Missing company CEO.')
  return lead
}
export function roster(c: Company) {
  return c.employees.filter((e) => !e.archived)
}
export function availableForInternalWork(c: Company, e: Employee) {
  return e.kind === 'ai' && !e.archived && !e.paused && e.model !== offline && c.models.includes(e.model)
}
export function directory(c: Company, query: string) {
  const q = query.trim().toLowerCase()
  const staff = roster(c)
  if (!q) return staff
  // An exact ID must not match another employee who mentions it in a charter.
  if (/^e-\d+$/.test(q)) {
    return staff.filter((e) => e.id.toLowerCase() === q)
  }
  const labels = new Map(seats(c.positions).map((s) => [s.id, s.label]))
  return staff.filter((e) =>
    [e.name, e.id, e.station, e.charter, ...e.roles, labels.get(e.station) ?? ''].some((v) =>
      v.toLowerCase().includes(q),
    ),
  )
}
export function hire(c: Company, candidate: Profile & { station?: string; staffing?: boolean }, id: string) {
  const { staffing, ...p } = candidate
  check(
    !staffing || canStaff(p.rank ?? 'specialist'),
    'Only managers and executives may propose staffing changes.',
  )
  check(!p.roles.some((r) => r.toUpperCase() === 'CEO'), 'Transfer leadership from Manage.')
  check(p.model === offline || c.models.includes(p.model), 'Connect this model first.')
  const options = available(c, p.roles)
  const station = p.station ?? options[0]?.id
  check(
    station && options.some((s) => s.id === station),
    'Needs space. Reassign a desk, release a reservation or change the plan.',
  )
  const e: Employee = {
    ...p,
    rank: p.rank ?? 'specialist',
    id,
    kind: 'ai',
    station,
    paused: false,
    archived: false,
    revision: 1,
  }
  c.employees.push(e)
  // Only owner-created hires can explicitly carry a grant. Delegated hires
  // and older templates do not supply one. Never store it on the profile.
  if (staffing) {
    c.staffing ??= []
    c.staffing.push(id)
  }
  return e
}
// Before the walking view the account owner occupied a physical station.
// Preserve their identity, roles and desk files, and release only their old seat.
export function walkingOwner(c: Company) {
  const owner = human(c)
  if (owner.station !== 'visitor') {
    check(
      seats(c.positions).some((s) => s.id === owner.station) &&
        !roster(c).some((e) => e.kind === 'ai' && e.station === owner.station),
      'Invalid former owner station.',
    )
    owner.station = 'visitor'
  }
  delete owner.avatar
}
export function checkTeam(c: Company) {
  const active = roster(c)
  check(
    active.filter((e) => e.kind === 'human').length === 1 &&
      active.filter((e) => e.roles.includes('CEO')).length === 1,
    'The company needs one human and one CEO.',
  )
  const plan = new Set(seats(c.positions).map((s) => s.id))
  for (const e of active) {
    if (e.kind === 'human')
      check(e.station === 'visitor' && !e.avatar, 'The owner walks the office without a desk or character.')
    else check(plan.delete(e.station), 'Every AI employee must have a unique station on this plan.')
  }
  check(new Set(c.employees.map((e) => e.id)).size === c.employees.length, 'Duplicate employee ID.')
}
