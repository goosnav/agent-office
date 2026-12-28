import { planModel } from './source'
import type { Company, Job } from './types'

// Claude eligibility is resolved after the signed-in account check.
export type ShellAccess = boolean | 'conditional'

export type NativeUse = {
  nativeSteps?: number
  workspaceActivity?: 'library' | 'tools'
}

// Native CLI counters include every internal model call, including cached
// context. Never compare that total to the final answer's single-call window.
export function withinTurn(
  t: NativeUse & { model: string; input?: number; output?: number },
  outputLimit: number,
) {
  if (
    !t.input ||
    !t.output ||
    t.input < 1 ||
    t.output < 1 ||
    !Number.isSafeInteger(t.input) ||
    !Number.isSafeInteger(t.output)
  )
    return false
  if (t.nativeSteps === undefined) return !t.workspaceActivity && t.input <= 8192 && t.output <= outputLimit
  return (
    !!planModel(t.model) &&
    Number.isSafeInteger(t.nativeSteps) &&
    t.nativeSteps >= 0 &&
    (!t.workspaceActivity || t.nativeSteps > 0) &&
    t.nativeSteps <= 128 &&
    t.input <= 262144 &&
    t.output <= 16384
  )
}

export function nativeAllowed(c: Company) {
  const last = c.budget?.at(-1)
  return !last || !!last.apiOnly
}

// The same boundary applies to new claims and reopened receipts. Reviews,
// connectors and consultations keep their separate evidence contracts.
export function nativeRequest(job?: Job, memo?: Company['memos'][number]) {
  if (job) return job.kind === 'task' && !job.occurrence.startsWith('event/')
  return !!memo && !!memo.state && !memo.review && !memo.profile
}
