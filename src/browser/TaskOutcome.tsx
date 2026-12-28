import type { Job } from '../core/types'
import { jobStatus, useOffice } from './shared'

// Link the exact task from a verified turn, even after a reassignment.
// Draft text and the sender's description cannot create a work link.
export function TaskOutcome({ work, recipient }: { work: string; recipient?: string }) {
  const { c, select, open } = useOffice()
  const turn = c.turns.findLast((t) => t.work === work && (t.spawned || t.taskIssue || t.staffing))
  if (turn?.status !== 'verified') return null
  if (turn.staffing) {
    const proposal = c.approvals?.find((a) => a.staffing === `S-${turn.lease}`)
    const action = turn.staffing.action === 'hire' ? 'Hire' : 'Dismiss'
    if (turn.staffing.error || !proposal)
      return (
        <small role="alert">
          {action} request · {turn.staffing.error ?? 'No approval request was recorded.'}
        </small>
      )
    return (
      <button type="button" className="taskOutcome" onClick={() => open(`approvals:${proposal.id}`)}>
        {proposal.state === 'pending' ? 'Review' : 'View'} {proposal.id} · {proposal.subject} ·{' '}
        {proposal.state}
      </button>
    )
  }
  if (turn.taskIssue)
    return (
      <small role="alert">
        {recipient && `${recipient} · `}Task not created. {turn.taskIssue}
      </small>
    )
  return [turn.spawned, ...(turn.additional ?? [])].map((id) => {
    const job = c.jobs.find((j) => j.id === id)
    if (!job || job.origin?.lease !== turn.lease) return null
    const owner = c.employees.find((p) => p.id === job.owner)
    const section = `assignment:${job.id}`
    const label = `${work.startsWith('W-') ? 'Next task' : 'View task'} ${job.id} · ${owner?.name ?? job.owner} · ${jobStatus(job)}`
    return (
      <button
        key={job.id}
        type="button"
        className="taskOutcome"
        aria-label={label}
        title={job.title}
        onClick={() => (owner && !owner.archived ? select(owner.id, section) : open(section))}
      >
        {label}
        <small dir="auto">{job.title}</small>
      </button>
    )
  })
}

export function TaskOrigin({ origin }: { origin: NonNullable<Job['origin']> }) {
  const { c, open, select } = useOffice()
  const sender = c.employees.find((e) => e.id === origin.by)
  const source = c.memos.find((m) => m.id === origin.work)
  const parent = !source && c.jobs.find((j) => j.id === origin.work)
  const owner = parent && c.employees.find((e) => e.id === parent.owner && !e.archived)
  const mail = source?.triage ?? (source?.mail && source.id)
  const context = source?.context
  const label = context
    ? `${context.kind === 'desk' ? 'Desk file' : context.kind} · ${context.name ?? context.source}`
    : mail
      ? `Mail ${mail}`
      : `Message ${source?.id}`
  return (
    <div className="row">
      <small>Started by {sender?.name ?? origin.by}</small>
      {source ? (
        <small>· {label}</small>
      ) : (
        <button
          type="button"
          onClick={() => {
            const section = `assignment:${origin.work}`
            if (owner) select(owner.id, section)
            else open(section)
          }}
        >
          Previous task {origin.work}
        </button>
      )}
    </div>
  )
}
