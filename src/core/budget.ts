import { taskLimits } from './task'
import { chatWindow } from './context'
import { activePlanWaits, clearPlanWaits, planWaitFor, planWaitMessage } from './planWait'
import { check } from './records'
import { isHosted, isPlan } from './source'
import { offline, person } from './team'
import type { Command, Company, Job, WorkerCommand } from './types'
import { addReceipt, emptyReceipts } from './usage'
import { writingLimits } from './writing'

type Controls = Extract<Command, { type: 'budget' }>
type Limits = Omit<Controls, 'type'>
type Turn = Company['turns'][number]
const day = 86_400_000
const period = (limits: Limits) => limits.hours * 3_600_000
const ordinary = (limits: Limits) => limits.daily - limits.reserve
// Existing explicit policies without a scope apply to all models as before.
const defaults: Limits = { apiOnly: true, daily: 240_000, reserve: 40_000, burst: 32_768, hours: 8 }

// Reserve a full request and reply before starting each turn.
export const taskTokens = taskLimits.context + taskLimits.output
export const stockTokens = 2048 + 200
export const writingTokens = writingLimits.context + writingLimits.output
export function replyTokens(m?: Company['memos'][number]) {
  const window = chatWindow(m)
  return window ? window.context + window.output : writingTokens
}
export const sizeOf = (j?: Job, model = '') =>
  j?.kind === 'task' ? taskTokens : !j || j.kind || isPlan(model) ? writingTokens : stockTokens

// Only the local runner can attest that generation was never attempted. This
// marker is bound to the lease and cannot cross a JSON command or provider API.
const unsent = Symbol('unsent')
export function preflightFailure(lease: string, reason: string) {
  return {
    type: 'finish',
    lease,
    inputTokens: 0,
    outputTokens: 0,
    error: `No generation request sent. ${reason}`.slice(0, 400),
    [unsent]: lease,
  } as const
}

function bound(c: Company, turn: Turn) {
  return (
    turn.hold?.tokens ??
    sizeOf(
      c.jobs.find((j) => j.id === turn.work),
      turn.model,
    )
  )
}

function clock(c: Company, at: number) {
  const last = c.turns.at(-1)
  return Math.max(at, c.budget?.at(-1)?.at ?? 0, last?.hold?.at ?? last?.started ?? 0)
}

/**
 * Replay the same ledger that records attempts, including interrupted calls.
 * A late receipt replaces its original reservation at admission time. Refunding
 * an old hold at the current time could create an extra burst after a refill.
 * Policy changes retain existing debt and only change the rate going forward.
 */
export function budgetState(c: Company, at: number, employee?: string) {
  const now = clock(c, at)
  const start = now - (now % day)
  // The rate effective at each admission stays with the receipt, even if
  // today's planning rates have since changed. CLI plans are never priced as APIs.
  const usage = {
    ...emptyReceipts(),
    ownInput: 0,
    ownOutput: 0,
    apiHeld: 0,
  }
  let limits = defaults
  let last = 0,
    debt = 0,
    index = 0,
    spent = 0,
    pending = 0,
    essential = 0
  const unresolved: { work: string; lease: string; tokens: number; running: boolean; limited: boolean }[] = []
  function refill(time: number) {
    // Units are token-milliseconds per refill period. Keep sub-token credit.
    debt = Math.max(0, debt - Math.max(0, time - last) * ordinary(limits))
    last = Math.max(last, time)
  }
  const changes = c.budget ?? []
  // Project the current scope over the ledger, including unresolved usage.
  // Switching scope never resets API debt or erases a receipt.
  const apiOnly = !!(changes.at(-1) ?? defaults).apiOnly
  let charged = 0
  let held = 0
  let protectedHeld = 0
  for (let i = 0; i <= c.turns.length; i++) {
    while (changes[index]?.from === i) {
      const change = changes[index++]
      refill(change.at)
      if (change.hours !== limits.hours) debt = Math.ceil((debt / period(limits)) * period(change))
      limits = change
    }
    const t = c.turns[i]
    if (!t || t.model === offline) continue
    const time = t.hold?.at ?? t.started
    refill(time)
    const known = t.input !== undefined && t.output !== undefined
    const tokens = known ? (t.input ?? 0) + (t.output ?? 0) : bound(c, t)
    const protectedUse = Math.min(tokens, t.hold?.protected ?? 0)
    const limited = !apiOnly || isHosted(t.model)
    if (limited) debt += (tokens - protectedUse) * period(limits)
    if (known && time < start) continue
    if (limited) {
      essential += protectedUse
      if (known) charged += tokens
      else {
        held += tokens
        protectedHeld += protectedUse
      }
    }
    if (known) {
      spent += tokens
      addReceipt(usage, t.model, t.input ?? 0, t.output ?? 0, limits.apiRates)
      if (employee === t.employee) {
        usage.ownInput += t.input ?? 0
        usage.ownOutput += t.output ?? 0
      }
    } else {
      if (isHosted(t.model)) usage.apiHeld += tokens
      pending += tokens
      unresolved.push({ work: t.work, lease: t.lease, tokens, limited, running: t.status === 'running' })
    }
  }
  refill(now)
  const remaining = Math.max(0, limits.daily - charged - held)
  const reserve = Math.min(remaining, Math.max(0, limits.reserve - essential))
  const credit = limits.burst * period(limits) - debt
  const burst = Math.max(0, Math.floor(credit / period(limits)))
  const available = Math.min(remaining - reserve, burst)
  return {
    now,
    planWaits: activePlanWaits(c, at),
    usage,
    reset: start + day,
    limits,
    spent,
    pending,
    charged,
    held,
    protectedHeld,
    unresolved,
    remaining,
    reserve,
    available,
    credit,
    burst,
  }
}

type Decision = {
  ok: boolean
  reason: string
  protected: number
  eligibleAt?: number
}

/** Protected capacity pays for required independent reviews only. */
export function admission(
  s: ReturnType<typeof budgetState>,
  tokens: number,
  review = false,
  model?: string,
): Decision {
  check(Number.isSafeInteger(tokens) && tokens > 0, 'A bounded token reservation is required.')
  const wait = model && planWaitFor(s, model)
  if (wait) return { ok: false, protected: 0, reason: planWaitMessage(wait), eligibleAt: wait.until }
  const { limits } = s
  if (s.limits.apiOnly && model && !isHosted(model))
    return { ok: true, protected: 0, reason: 'Usage tracked' }
  const draw = review ? Math.min(tokens, s.reserve) : 0
  const cost = tokens - draw
  if (cost <= s.available) return { ok: true, protected: draw, reason: 'Ready' }
  const minimum = tokens - (review ? limits.reserve : 0)
  if (minimum > Math.min(limits.burst, ordinary(limits))) {
    return {
      ok: false,
      protected: 0,
      reason: `Cannot fit. Allow at least ${tokens} daily tokens and ${minimum} in both the ordinary allocation and burst, or adjust the review reserve.`,
    }
  }
  // Unknown usage survives a UTC rollover. Avoid promising a refill that
  // cannot release a hold, even after all confirmed usage has aged out.
  const room = Math.max(0, limits.daily - s.held)
  const protectedRoom = Math.min(room, Math.max(0, limits.reserve - s.protectedHeld))
  const afterReset = Math.min(limits.burst, room - protectedRoom) + (review ? protectedRoom : 0)
  if (tokens > afterReset)
    return {
      ok: false,
      protected: 0,
      reason: 'Pending receipts block this turn across midnight. Wait for usage or adjust the limits.',
    }
  const insufficient = cost > s.remaining - s.reserve
  const needed = cost * period(limits) - s.credit
  const rate = ordinary(limits)
  const refill = needed > 0 && rate > 0 ? s.now + Math.ceil(needed / rate) : s.now
  // Midnight changes the reserve and daily room. Re-evaluate then instead of
  // promising a start while an unresolved provider charge could still block it.
  const eligibleAt = insufficient ? s.reset : Math.min(refill, s.reset)
  const reason = insufficient ? 'Daily allowance unavailable.' : 'Waiting for burst refill.'
  return { ok: false, protected: 0, reason, eligibleAt }
}

export function allowsWork(c: Company, j: Job, budget: () => ReturnType<typeof budgetState>) {
  const review = j.stage === 'review'
  const employee = person(c, j.consult?.recipient ?? (review ? j.reviewer : j.owner))
  return (
    employee.model === offline || admission(budget(), sizeOf(j, employee.model), review, employee.model).ok
  )
}

export function configureBudget(c: Company, x: Controls, at: number) {
  check(!c.example, 'Northstar is offline.')
  const { daily, reserve, burst, hours } = x
  check(reserve <= daily, 'The review reserve cannot exceed the daily limit.')
  const previous = c.budget?.at(-1)
  const managerHires = x.managerHires ?? previous?.managerHires ?? 1
  const apiRates = x.apiRates === undefined ? previous?.apiRates : x.apiRates
  const change = {
    daily,
    reserve,
    burst,
    hours,
    managerHires,
    ...(x.apiOnly && { apiOnly: true }),
    ...(apiRates && { apiRates }),
    from: c.turns.length,
    at: clock(c, at),
  }
  c.budget ??= []
  c.budget.push(change)
  return `Token limits · ${x.apiOnly ? 'billed APIs' : 'all models'} · ${daily} per UTC day · ${reserve} for review · ${burst} burst · ${hours}h refill · ${managerHires} manager hires total`
}

/** Called after advance(), before the same transaction stores the new turn. */
export function applyBudget(c: Company, x: WorkerCommand, at: number) {
  if (x.type === 'finish') {
    for (const n of [x.inputTokens, x.outputTokens]) {
      check(n === undefined || (Number.isSafeInteger(n) && n >= 0), 'Invalid token receipt.')
    }
    check((x.inputTokens === undefined) === (x.outputTokens === undefined), 'Incomplete token receipt.')
    if (x.inputTokens === 0 && x.outputTokens === 0) {
      const t = c.turns.find((t) => t.lease === x.lease)
      check(
        unsent in x && x[unsent] === x.lease && t?.status === 'failed' && t.hold && x.error && !x.output,
        'Unconfirmed zero usage. The reservation is still pending.',
      )
      // Waiting for a local model check is not employee execution time.
      t.interrupted = true
    }
    return
  }
  if (x.type !== 'claim' && x.type !== 'answer' && x.type !== 'dispatch' && x.type !== 'speak') return
  const t = c.turns.at(-1)
  // A failed preflight can block a job without creating a turn.
  if (!t || t.lease !== x.lease || t.model === offline) return
  check(t.status === 'running' && !t.hold, 'Attempt already reserved.')
  const j = c.jobs.find((job) => job.id === t.work)
  const tokens = x.type === 'answer' ? replyTokens(c.memos.find((m) => m.id === t.work)) : sizeOf(j, t.model)
  const state = budgetState({ ...c, turns: c.turns.slice(0, -1) }, at)
  const result = admission(state, tokens, j?.stage === 'review', t.model)
  check(result.ok, result.reason)
  clearPlanWaits(c, [t.model])
  t.hold = { tokens, protected: result.protected, at: state.now }
}
