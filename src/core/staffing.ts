import type { Review } from './approvalTypes'
import { check, digest } from './records'
import { type PersonnelRequest, personnelSource } from './personnel'
import { excerpt } from './context'
import { currentMandate, retireReporting, supervisor } from './organization'
import { routePRL } from './prl'
import { canStaff, canAppoint, teamAllowance, teamSize, rankOf, rankLabel } from './ranks'
import { names, options } from './rosterTemplates'
import { schedules } from './schedule'
import { available } from './seats'
import { hireAllowance } from './staffingBudget'
import { ceo, colors, hire, offline, person, roster } from './team'
import type { Company } from './types'

const roles = new Map(options.map((p) => [p.roles[0].toLowerCase().replace(/[^a-z0-9]+/g, '-'), p]))
export function staffChoices(c: Company, manager: string, at = Date.now(), reconsider?: string) {
  if (!c.staffing?.includes(manager) || !canStaff(rankOf(c, manager))) return { hire: [], dismiss: [] }
  const team = teamAllowance(c, manager, reconsider)
  return {
    hire:
      team.free > 0 && hireAllowance(c, at, person(c, manager).model, reconsider).capacity
        ? [...roles]
            .filter(([, p]) => canAppoint(team.rank, p.rank ?? 'specialist') && available(c, p.roles).length)
            .map(([key]) => key)
        : [],
    dismiss: roster(c)
      .filter(
        (e) =>
          e.kind === 'ai' &&
          supervisor(c, e.id) === manager &&
          canAppoint(team.rank, rankOf(c, e.id)) &&
          teamSize(c, e.id) <= Math.max(0, team.free + 1) &&
          !busy(c, e.id),
      )
      .map((e) => e.id),
  }
}
function busy(c: Company, id: string) {
  return (
    c.jobs.some(
      (j) =>
        !['complete', 'vetoed', 'ordered', 'declined'].includes(j.stage) &&
        [j.owner, j.reviewer, j.consult?.recipient, ...j.collaborators].includes(id),
    ) ||
    schedules(c).some((s) => s.owner === id) ||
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
function plan(c: Company, d: PersonnelRequest, at: number) {
  const lead = person(c, d.employee)
  const policy = d.kind === 'direct' ? undefined : currentMandate(c, d)
  const target = d.recipient
  check(
    (d.kind === 'judgment' || d.kind === 'direct') &&
      d.state === 'complete' &&
      (d.action === 'hire' || d.action === 'dismiss') &&
      target &&
      d.body &&
      (d.kind === 'direct'
        ? personnelSource(c, d.id)?.digest === d.digest &&
          d.profile === lead.revision &&
          d.model === lead.model
        : policy?.enabled &&
          policy.revision === d.policy &&
          policy.manager === lead.id &&
          policy.profile === lead.revision) &&
      !lead.paused &&
      c.models.includes(lead.model),
    'Review the manager and standing objective again.',
  )
  const team = teamAllowance(c, lead.id, d.id)
  if (d.action === 'hire') {
    check(team.free > 0, 'Team limit reached. Review the current reports and pending hires.')
    const allowance = hireAllowance(c, at, lead.model, d.id)
    check(allowance.capacity > 0, allowance.reason)
  }
  check(
    staffChoices(c, lead.id, at, d.id)[d.action].includes(target),
    'Manager lacks authority, the employee has pending duties or no desk is free.',
  )
  const head = `${lead.name} (${lead.id}) · ${rankLabel[team.rank]} · ${d.work}\n${d.body}`
  if (d.action === 'dismiss') {
    check(
      !c.approvals?.some(
        (a) =>
          a.state === 'pending' &&
          a.target === 'dismiss' &&
          a.staffing &&
          a.staffing !== d.id &&
          personnelSource(c, a.staffing)?.recipient === target,
      ),
      'Already awaiting dismissal review.',
    )
    const e = person(c, target)
    check(
      e.kind === 'ai' && canAppoint(team.rank, rankOf(c, e.id)),
      'Only the owner can dismiss an executive. Choose a lower-ranking direct report.',
    )
    return {
      action: d.action,
      target,
      subject: `Dismiss ${e.name.slice(0, 90)} · ${e.id}`,
      body: `${head}\nArchive this direct report (${rankLabel[rankOf(c, target)]}). Their team moves to ${lead.id}. Keep all desk files and history.`,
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
  const rank = role.rank ?? 'specialist'
  const candidate = { name, color, rank, roles: [...role.roles], charter, personality, model: lead.model }
  return {
    action: d.action,
    target,
    subject: `Hire ${name} · ${role.roles[0]}`,
    body: `${head}\n${charter}\n${personality}\n${rankLabel[rank]} reporting to ${lead.id}. Uses the manager’s connected model. Uses one company hire slot and shares the ordinary token budget. No personal grants. Check any shared grants in permissions/${rank}.txt.`,
    candidate,
  }
}
export function staffingReview(c: Company, d: PersonnelRequest, csv: string, at = Date.now()): Review {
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
    apiOnly: limit.apiOnly,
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
  const d = a.staffing && personnelSource(c, a.staffing)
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

export function staffingHint(c: Company, id: string, at: number) {
  const rank = rankOf(c, id)
  if (!canStaff(rank)) return ''
  if (!c.staffing?.includes(id)) return 'Staffing is off. The owner can enable staffing in Manage.'
  const choices = staffChoices(c, id, at)
  const reports = roster(c).filter((e) => e.kind === 'ai' && supervisor(c, e.id) === id)
  return [
    'You can submit staffing proposals for approval. On a clear staffing request choose the employee or role yourself. Return one command alone. Never claim completion.',
    choices.dismiss.length && '@dismiss E-ID short reason',
    reports.length
      ? 'Reports: ' +
        reports
          .map(
            (e) =>
              e.id +
              ' ' +
              excerpt(e.name, 26) +
              ' ' +
              excerpt(e.roles[0], 24) +
              (choices.dismiss.includes(e.id) ? '' : ' (unavailable)'),
          )
          .join(', ')
      : 'No direct reports to dismiss.',
    choices.hire.length
      ? `@hire ROLE short reason. ROLE: ${choices.hire.join(', ')}`
      : 'No hire slot available.',
    'Executives are owner-only. Unavailable reports have protected rank, pending duties or team limits.',
  ]
    .filter(Boolean)
    .join('\n')
}
