import { privateContent } from './portable'
import { callType } from './source'
import { availableForInternalWork, person, roster } from './team'
import type { Company, Employee } from './types'

type Contact = NonNullable<Company['turns'][number]['contact']>
type Route = { contact: Contact; reason?: never } | { contact?: never; reason: string }
const key = (s: string) => s.trim().normalize('NFC').toLowerCase()

// A local task stays local. A remote one stays on its selected connection.
export const sameChannel = (a: string, b: string) =>
  a === b || (callType(a) === 'local' && callType(b) === 'local')
export function canConsult(c: Company, from: Employee, to: Employee) {
  return from.id !== to.id && availableForInternalWork(c, to) && sameChannel(from.model, to.model)
}

// CEO authority is separate from an employee's ordinary primary role.
// The owner opts into questions by taking a business role. Defaults alone
// never put routine employee questions in My work.
export function roleAt(e: Employee, title: string) {
  const name = key(title)
  const roles = e.roles.map(key)
  if (!roles.includes(name)) return
  if (e.kind === 'human') return ['ceo', 'owner', 'advisor'].includes(name) ? undefined : 'human'
  return name === 'ceo' || name === roles.find((role) => role !== 'ceo') ? 'primary' : 'backup'
}

export function acceptsQuestions(e: Employee) {
  return e.kind === 'human' && !e.paused && e.roles.some((r) => roleAt(e, r) === 'human')
}

export function askLine(line: string) {
  const match = /^@tools\/ask +(?:(E-\d+)|"([^"\r\n]{1,180})") +([^\r\n]+)$/.exec(line.trim())
  if (!match || !line.isWellFormed() || privateContent(line) || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(line.trim()))
    return
  const [, id, role, input] = match
  const question = input.trim()
  if (!question || (!id && !role?.trim()) || new TextEncoder().encode(question).length > 1200) return
  return { id, role: role?.trim(), question }
}

function pin(e: Employee, role?: string): Route {
  const route = role && roleAt(e, role)
  return {
    contact: {
      recipient: e.id,
      profile: e.revision,
      model: e.model,
      ...(role && route ? { role, route } : {}),
    },
  }
}

export function questionSlot(c: Company, from: string, to: string) {
  if (from === to) return 'An employee cannot ask themselves.'
  const edges = c.jobs.filter((j) => j.consult)
  if (edges.some((j) => j.consult?.recipient === to)) return 'The colleague is answering another question.'
  const todo = [to]
  const seen = new Set<string>()
  for (const id of todo) {
    if (id === from) return 'That question would create a circular handoff.'
    if (seen.has(id)) continue
    seen.add(id)
    for (const j of edges) if (j.owner === id && j.consult) todo.push(j.consult.recipient)
  }
}

function gap(reason: string): Route {
  return { reason: `Question not delivered. ${reason}` }
}

// Resolve once from the claimed directory, check again at the commit and
// reserve via the parent job's existing consult field. A reservation is never
// rebalanced to a different employee when another task finishes.
export function resolveQuestion(c: Company, owner: string, line: string): Route {
  const parsed = askLine(line)
  if (!parsed)
    return gap('Use an employee ID or a quoted role and a short single-line question without credentials.')
  const from = person(c, owner)
  if (parsed.id) {
    const e = c.employees.find((p) => p.id === parsed.id)
    if (!e || !canConsult(c, from, e))
      return gap('Choose another active AI colleague on this connection. No substitute was selected.')
    const issue = questionSlot(c, owner, e.id)
    return issue ? gap(issue) : pin(e)
  }
  const role = parsed.role
  if (!role) return gap('Choose an exact role.')
  const staff = roster(c).filter((e) => roleAt(e, role))
  const primary = staff.filter((e) => roleAt(e, role) !== 'backup')
  if (primary.length > 1)
    return gap('Multiple employees hold this primary role. Check the Directory and choose a person by ID.')
  if (!staff.length) return gap('Nobody holds this exact role. Check the Directory.')
  const lead = primary[0]
  if (lead?.kind === 'human') {
    if (lead.paused) return gap('The human role holder is paused. No AI substitute was selected.')
    return pin(lead, role)
  }
  const eligible = staff.filter((e) => canConsult(c, from, e))
  const free = eligible.filter((e) => !questionSlot(c, owner, e.id))
  if (lead && free.includes(lead)) return pin(lead, role)
  if (!free.length)
    return gap(
      eligible.length
        ? 'Every eligible colleague is already answering a question or in this handoff chain.'
        : 'No other active colleague covers this role on this connection.',
    )
  // Backup pools share the same execution lane. Prefer the least committed
  // desk, breaking ties by stable employee number, never display name.
  const load = new Map<string, number>()
  for (const job of c.jobs) {
    if (!['prepare', 'review'].includes(job.stage)) continue
    const id = job.stage === 'review' ? job.reviewer : job.owner
    load.set(id, (load.get(id) ?? 0) + 1)
  }
  free.sort(
    (a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || Number(a.id.slice(2)) - Number(b.id.slice(2)),
  )
  return pin(free[0], role)
}
