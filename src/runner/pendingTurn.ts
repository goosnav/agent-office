import { randomUUID } from 'node:crypto'
import { preflightFailure } from '../core/budget'
import { commit } from '../core/company'
import { check } from '../core/records'
import type { Company } from '../core/types'

export const pendingMessage =
  'An employee result is waiting to save. Check free space and permissions. Keep the runner open while it retries.'

// The proposed snapshot has already passed the company transition. Keep at
// most one per company and retry only the transaction, never the provider,
// tool, approval or any external operation. No uncommitted state is visible.
export class PendingTurn {
  private delay = 1000
  private after: number
  constructor(
    private before: Company,
    private proposed: Company,
    private lease: string,
    now: number,
  ) {
    this.after = now + this.delay
  }
  due(now: number) {
    return now >= this.after || now < this.after - this.delay
  }
  backoff(now: number) {
    this.delay = Math.min(this.delay * 2, 30_000)
    this.after = now + this.delay
  }
  // A stop, veto, policy change or later owner command always wins. Do not
  // rebase generated actions onto a newer revision. Interrupt only that
  // attempt if still running, then account for any known usage exactly once.
  reconcile(current: Company, now: number) {
    if (current === this.before) return this.proposed
    const lease = this.lease
    const prior = current.turns.find((t) => t.lease === lease)
    const result = this.proposed.turns.find((t) => t.lease === lease)
    check(
      prior && result && prior.work === result.work && prior.employee === result.employee,
      'Unable to reconcile the employee turn.',
    )
    if (prior.status !== 'running' && prior.status !== 'unknown') return current
    const at = Math.max(now, current.events.at(-1)?.at ?? 0)
    const next =
      prior.status === 'running'
        ? commit(
            current,
            current.id,
            {
              type: 'interrupt',
              lease,
              reason: 'The company changed while saving. Check this attempt before retrying.',
            },
            at,
            randomUUID(),
          )
        : current
    if (result.input === undefined || result.output === undefined || prior.input !== undefined) return next
    const usage =
      result.input === 0 && result.output === 0
        ? preflightFailure(lease, 'Storage was unavailable.')
        : { type: 'finish' as const, lease, inputTokens: result.input, outputTokens: result.output }
    return commit(next, current.id, usage, at, randomUUID())
  }
}
