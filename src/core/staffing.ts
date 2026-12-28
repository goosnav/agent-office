import type { Review } from './approvalTypes'
import { check, digest } from './inventory'
import type { Dispatch } from './managementTypes'
import { currentMandate, retireReporting, supervisor } from './organization'
import { routePRL } from './prl'
import { names, options } from './rosterTemplates'
import { available } from './seats'
import { hireAllowance } from './staffingBudget'
import { ceo, colors, hire, offline, person, roster } from './team'
import type { Company } from './types'

const roles = new Map(options.map((p) => [p.roles[0].toLowerCase().replace(/[^a-z0-9]+/g, '-'), p]))
export function staffChoices(c: Company, manager: string, at = Date.now(), reconsider?: string) {
  if (!c.staffing?.includes(manager)) return { hire: [], dismiss: [] }
  return {
    hire: hireAllowance(c, at, person(c, manager).model, reconsider).capacity
      ? [...roles].filter(([, p]) => available(c, p.roles).length).map(([key]) => key)
      : [],
    dismiss: roster(c)
      .filter((e) => e.kind === 'ai' && supervisor(c, e.id) === manager && !busy(c, e.id))
      .map((e) => e.id),
  }
}
function busy(c: Company, id: string) {
  return (
    c.jobs.some(
      (j) =>
        !['complete', 'vetoed', 'ordered', 'declined'].includes(j.stage) &&
        [j.owner, j.reviewer, ...j.collaborators].includes(id),
    ) ||
    c.workflows.slice(-1).some((w) => [w.owner, w.reviewer].includes(id)) ||
    c.turns.some((t) => t.employee === id && t.status === 'running') ||
    c.meetings?.some(
      (m) => ['waiting', 'running'].includes(m.state) && m.profiles.some((p) => p.employee === id),
    ) ||
    c.memos.some((m) => m.recipient === id && (m.state === 'waiting' || m.state === 'running')) ||
    c.dispatches?.some(
      (d) => [d.employee, d.recipient].includes(id) && ['waiting', 'running'].includes(d.state),
    ) ||
    c.approvals?.some((a) => a.state === 'pending' && a.approvers.some((v) => v.id === id))
  )
}
function plan(c: Company, d: Dispatch, at: number) {
  const lead = person(c, d.employee)
  const policy = currentMandate(c, d)
  const target = d.recipient
  check(
    d.kind === 'judgment' &&
      d.state === 'complete' &&
      (d.action === 'hire' || d.action === 'dismiss') &&
      target &&
      d.body &&
      policy?.enabled &&
      policy.revision === d.policy &&
      policy.manager === lead.id &&
      policy.profile === lead.revision &&
      !lead.paused &&
      c.models.includes(lead.model),
    'Review the manager and standing objective again.',
  )
  if (d.action === 'hire') {
    const allowance = hireAllowance(c, at, lead.model, d.id)
    check(allowance.capacity > 0, allowance.reason)
  }
  check(
    staffChoices(c, lead.id, at, d.id)[d.action].includes(target),
    'Manager lacks authority, the employee has pending duties or no desk is free.',
  )
  const head = `${lead.name} (${lead.id}) · ${d.work}\n${d.body}`
  if (d.action === 'dismiss') {
    const e = person(c, target)
    return {
      action: d.action,
      target,
      subject: `Dismiss ${e.name.slice(0, 90)} · ${e.id}`,
      body: `${head}\nArchive this direct report. Their team moves to ${lead.id}. Keep all desk files and history.`,
      revision: e.revision,
    }
  }
  const role = roles.get(target)
  check(role, 'Choose a job template.')
  const { charter, personality } = role
  const name =
    names.find((n) => !c.employees.some((e) => e.name.toLowerCase() === n.toLowerCase())) ??
    `Ben ${c.employees.length + 1}`
  const color =
    colors.find((color) => !roster(c).some((e) => e.color === color)) ??
    colors[c.employees.length % colors.length]
  const candidate = { name, color, roles: [...role.roles], charter, personality, model: lead.model }
  return {
    action: d.action,
    target,
    subject: `Hire ${name} · ${role.roles[0]}`,
    body: `${head}\n${charter}\n${personality}\nReports to ${lead.id}. Uses the manager’s connected model. Uses one company hire slot and shares the ordinary token budget. No tool or staffing grants.`,
    candidate,
  }
}
export function staffingReview(c: Company, d: Dispatch, csv: string, at = Date.now()): Review {
  const result = plan(c, d, at)
  const ids = routePRL(c, csv, result)
  check(
    !ids.includes(d.employee) && !ids.includes(result.target),
    'Use independent reviewers for staffing in PRL.csv.',
  )
  const approvers = ids.map((id) => {
    const e = person(c, id)
    check(
      !e.paused && (e.kind === 'human' || (e.model !== offline && c.models.includes(e.model))),
      'Connect and resume the staffing reviewer.',
    )
    return { id, revision: e.revision }
  })
  // plan() rechecks this manager's grant and eligible direct reports.
  // Unrelated reporting lines cannot invalidate an independent review.
  // Reconstruct the admitted order. Schema validation can reorder the
  // same settings when loading a company from SQLite.
  const limit = result.action === 'hire' ? c.budget?.at(-1) : undefined
  const policyBudget = limit && {
    daily: limit.daily,
    reserve: limit.reserve,
    burst: limit.burst,
    hours: limit.hours,
    managerHires: limit.managerHires,
    apiRates: limit.apiRates && { input: limit.apiRates.input, output: limit.apiRates.output },
    from: limit.from,
    at: limit.at,
  }
  const binding = digest(JSON.stringify([c.id, d.id, d.digest, result, digest(csv), approvers, policyBudget]))
  return {
    action: 'task',
    staffing: d.id,
    target: result.action,
    subject: result.subject,
    body: result.body,
    binding,
    approvers,
  }
}
export function enactStaffing(c: Company, a: Review, at: number) {
  const d = c.dispatches?.find((d) => d.id === a.staffing)
  check(d, 'Unknown staffing decision.')
  const result = plan(c, d, at)
  check(
    result.subject === a.subject && result.body === a.body && result.action === a.target,
    'Staffing proposal changed.',
  )
  if (result.action === 'dismiss') {
    retireReporting(c, result.target)
    person(c, result.target).archived = true
    return `Archived ${result.target}`
  }
  const employee = hire(c, result.candidate, `E-${100 + c.employees.length}`)
  if (d.employee !== ceo(c).id) {
    c.reporting ??= {}
    c.reporting[employee.id] = d.employee
  }
  return `Hired ${employee.name} · ${employee.id}`
}
