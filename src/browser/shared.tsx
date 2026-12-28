import { createContext, type ReactNode, useContext, useState } from 'react'
import { hostedModel, planModel } from '../core/source'
import { offline } from '../core/team'
import type { Command, Company, Employee, Job } from '../core/types'
import { preference } from './client'

type Context = {
  c: Company
  e: Employee
  section: string
  send: (action: Command, saved?: (event: Company['events'][number]) => void) => Promise<boolean>
  open: (section: string) => void
  joinMeeting: (room: string, id: string) => void
  select: (id: string, destination?: string) => void
  switchEmployee: (id: string) => void
  error: (msg: string) => void
  group: string[]
  copies: boolean
}
export const OfficeContext = createContext<Context | null>(null)
export function useOffice() {
  const data = useContext(OfficeContext)
  if (!data) throw Error('Missing company context.')
  return data
}
export function Icon({ name }: { name: string }) {
  // Preserve the original pixel grid even where Fieldwork sizes title bar icons to 16px.
  if (name === 'chimera')
    return <img alt="" style={{ width: 24, height: 24, verticalAlign: 'middle' }} src="/icons/chimera.svg" />
  return <img alt="" height="16" width="16" src={`/icons/${name}.svg`} />
}
export function ClosePanel({ inOffice }: { inOffice: boolean }) {
  const { open } = useOffice()
  return inOffice ? (
    <span className="scene-close titlebar">
      <button
        type="button"
        aria-label="Close panel"
        title="Close"
        className="fw-close"
        onClick={() => open('canvas')}
      >
        ×
      </button>
    </span>
  ) : (
    <button type="button" className="mobileOnly" onClick={() => open('canvas')}>
      Back
    </button>
  )
}
export function Heading({ children }: { children: ReactNode }) {
  return <h2 className="fw-heading">{children}</h2>
}
export const stages: Record<Job['stage'], string> = {
  target: 'Needs a target',
  prepare: 'Preparing report',
  review: 'Awaiting review',
  complete: 'Figures checked',
  blocked: 'Blocked',
  vetoed: 'Vetoed',
  approval: 'Awaiting approval',
  ordered: 'Ordered',
  declined: 'Declined',
}
// A valid turn receipt does not attest to the factual accuracy of model prose.
export function turnLabel(turn: Company['turns'][number]) {
  if (turn.status !== 'verified') return turn.status
  return turn.model === offline ? 'completed' : 'response received'
}
export function jobStatus(j: Job) {
  if (j.lease) return 'Working'
  if (j.kind && j.stage === 'prepare') return 'Assigned'
  if (j.kind && j.stage === 'complete') return j.kind === 'task' ? 'Result returned' : 'Draft accepted by AI'
  return stages[j.stage]
}
export function workFor(c: Company, id: string) {
  return c.jobs.filter((j) => [j.owner, j.reviewer, ...j.collaborators].includes(id)).reverse()
}
export function escalations(c: Company) {
  return (c.dispatches ?? []).filter(
    (d) =>
      d.action === 'escalate' && d.state === 'complete' && !c.responses?.some((n) => n.dispatch === d.id),
  )
}
export function pending(c: Company) {
  return c.jobs.filter((j) => ['target', 'approval', 'blocked'].includes(j.stage))
}
export function briefingStatus(c: Company, e: Employee) {
  if (!c.initiative || c.paused || c.allHands || e.paused) return
  const briefing = c.memos.findLast((m) => m.recipient === e.id && m.context?.kind === 'briefing')
  if (briefing?.state === 'waiting') return 'Briefing queued'
  if (briefing?.state === 'running') return 'Planning work'
}
export function status(c: Company, e: Employee) {
  if (c.paused || e.paused) return 'Paused'
  if (c.allHands) return 'All hands'
  const briefing = briefingStatus(c, e)
  if (briefing) return briefing
  const handling = c.dispatches?.find((d) => d.employee === e.id && d.state === 'running')
  if (handling?.kind === 'interview') return 'Answering interview'
  if (handling) return handling.kind === 'analysis' ? 'Preparing analysis' : 'Reviewing team work'
  const j = workFor(c, e.id)[0]
  if (!j) return e.kind === 'human' ? 'Owner' : 'Available'
  return jobStatus(j)
}
export function modelName(s: string, connections?: string[]) {
  const plan = planModel(s)
  if (plan) {
    const [name, binding] = s.split('@')
    const ambiguous = connections?.some((m) => m !== s && m.startsWith(`${name}@`))
    return `${plan.source === 'codex' ? 'Codex' : 'Claude Code'} · ${plan.name} · plan${ambiguous ? ` · ${binding.slice(0, 6)}` : ''}`
  }
  const api = hostedModel(s)
  return api
    ? `${api.source === 'openai' ? 'OpenAI' : 'Anthropic'} · ${api.name} · ${api.session ? 'session' : 'env'} · ${s.split('@')[1].slice(0, 6)}`
    : s.split('@')[0]
}
export const when = (n: number) => new Date(n).toLocaleString()
export function useDraft(key: string, initial = '') {
  const { c } = useOffice()
  const name = `${c.id}/draft/${key}`
  const [value, set] = useState(() => preference(name) ?? initial)
  return [
    value,
    (s: string) => {
      preference(name, s)
      set(s)
    },
  ] as const
}
export async function attempt(fn: () => Promise<unknown>, error: (msg: string) => void) {
  try {
    await fn()
  } catch (err) {
    error(err instanceof Error ? err.message : 'Something went wrong.')
  }
}
