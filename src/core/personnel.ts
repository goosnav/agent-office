import { privateContent } from './portable'
import { check, digest } from './records'
import { human, person } from './team'
import type { Company } from './types'
import type { Dispatch } from './managementTypes'

type Turn = Company['turns'][number]
type Request = NonNullable<Turn['staffing']>
type Direct = {
  id: string
  work: string
  model: string
  employee: string
  digest: string
  kind: 'direct'
  state: 'complete'
  profile: number
  action: Request['action']
  recipient: string
  body: string
}
export type PersonnelRequest = Dispatch | Direct

// Preserve the metered turn as the source. Never manufacture a management
// policy, act on text from tools, or parse a historical reply as a command.
export function directRequest(output?: string) {
  if (!output || /^@"?tools\//u.test(output.trimStart()) || /^Local tool · /m.test(output)) return
  const match = /(?:^|\n)@(hire|dismiss) +([a-zA-Z0-9_-]{1,80}) +([^\r\n]{1,900})$/u.exec(output.trimEnd())
  if (
    !match ||
    /(?:^|\n)@(task|hire|dismiss) /.test(output.slice(0, match.index)) ||
    privateContent(match[3])
  )
    return
  const body = match[3].trim()
  if (!body?.isWellFormed() || /\p{Cc}/u.test(body)) return
  return { action: match[1] as Request['action'], target: match[2], body }
}

export function recordStaffing(c: Company, t: Turn, request: ReturnType<typeof directRequest>) {
  if (request && t.status === 'verified' && !t.observation && !t.replyTo && !t.spawned)
    t.staffing = { ...request, profile: person(c, t.employee).revision }
}

export function personnelSource(c: Company, id: string): PersonnelRequest | undefined {
  if (!id.startsWith('S-')) return c.dispatches?.find((d) => d.id === id)
  const t = c.turns.find((t) => t.lease === id.slice(2))
  const s = t?.staffing
  if (
    !t ||
    !s ||
    s.error ||
    t.status !== 'verified' ||
    !t.ended ||
    !t.input ||
    !t.output ||
    t.spawned ||
    t.observation ||
    t.replyTo
  )
    return
  const m = c.memos.find((m) => m.id === t.work)
  const j = c.jobs.find((j) => j.id === t.work)
  if (m) {
    if (
      m.author !== human(c).id ||
      m.recipient !== t.employee ||
      m.profile ||
      m.review ||
      m.triage ||
      m.context ||
      m.state !== 'answered' ||
      m.model !== t.model
    )
      return
  } else if (
    j?.kind !== 'task' ||
    j.origin ||
    /^(schedule|event)\//.test(j.occurrence) ||
    j.owner !== t.employee ||
    j.stage !== 'complete' ||
    t.taskProfile !== s.profile
  )
    return
  const binding = digest(
    JSON.stringify([id, t.employee, t.work, t.model, t.ended, s.profile, s.action, s.target, s.body]),
  )
  return {
    id,
    work: t.work,
    kind: 'direct',
    state: 'complete',
    model: t.model,
    employee: t.employee,
    profile: s.profile,
    action: s.action,
    recipient: s.target,
    body: s.body,
    digest: binding,
  }
}

export function checkPersonnel(c: Company) {
  for (const t of c.turns) {
    if (!t.staffing) continue
    const id = `S-${t.lease}`
    const matches = c.approvals?.filter((a) => a.staffing === id) ?? []
    const e = c.employees.find((e) => e.id === t.employee)
    check(
      t.status === 'verified' &&
        !t.spawned &&
        !t.replyTo &&
        !t.observation &&
        e &&
        t.staffing.profile > 0 &&
        t.staffing.profile <= e.revision &&
        (t.staffing.error
          ? !matches.length
          : !!personnelSource(c, id) &&
            matches.length === 1 &&
            matches[0].at === t.ended &&
            matches[0].body.includes(t.staffing.body)),
      'Invalid staffing receipt.',
    )
  }
}
