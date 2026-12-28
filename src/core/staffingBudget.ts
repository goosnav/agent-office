import { personnelSource } from './personnel'
import { budgetState, taskTokens } from './budget'
import { isHosted } from './source'
import { offline } from './team'
import type { Company } from './types'

type State = ReturnType<typeof budgetState>
export function estimate(s: State) {
  const { estimatedUSD, unpriced, plan, apiHeld } = s.usage
  const amount = estimatedUSD > 0 && estimatedUSD < 0.0001 ? '<$0.0001' : `$${estimatedUSD.toFixed(4)}`
  return [
    unpriced ? `unknown (${unpriced} unpriced tokens, ${amount} priced)` : amount,
    apiHeld ? `${apiHeld} API tokens pending` : '',
    plan ? `${plan} plan tokens excluded` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

export function budgetBrief(c: Company, employee: string, at: number) {
  const s = budgetState(c, at, employee)
  const { input, output, ownInput, ownOutput } = s.usage
  return [
    s.limits.apiOnly
      ? `Billed API daily token limit: ${s.limits.daily} (UTC). Local and CLI plan usage tracked without office limits.`
      : `Company daily token limit: ${s.limits.daily} tokens (UTC).`,
    `Tokens in/out today: you ${ownInput}/${ownOutput}, company ${input}/${output}.`,
    `${s.limits.apiOnly ? 'API ordinary' : 'Ordinary'} tokens left: ${s.remaining - s.reserve} (${s.available} now). Review reserve left: ${s.reserve}. Held: ${s.held}. Pending receipts: ${s.unresolved.length} (all models).`,
    `API estimate: ${s.usage.estimatedUSD || s.usage.apiHeld || s.usage.unpriced || s.usage.plan ? estimate(s) : 'no metered API cost'}.`,
  ].join('\n')
}

// Count across all managers and all UTC days. Firing, changing supervisor or
// restarting cannot refund an approved hire. Pending approvals hold a slot
// until canceled or decided. Revalidate a pending request without double counting it.
export function hireAllowance(c: Company, at: number, model = '', reconsider?: string) {
  const s = budgetState(c, at)
  const limit = s.limits.managerHires ?? 1
  const hires = (c.approvals ?? []).filter((a) => a.staffing && a.target === 'hire')
  const used = hires.filter((a) => a.state === 'approved').length
  const pending = hires.filter((a) => a.state === 'pending' && a.staffing !== reconsider).length
  const metered = !s.limits.apiOnly || isHosted(model)
  const active = c.employees.filter((e) => !e.archived && e.kind === 'ai' && e.model !== offline)
  const staffed = s.limits.apiOnly ? active.filter((e) => isHosted(e.model)).length : active.length
  const meteredPending = s.limits.apiOnly
    ? hires.filter(
        (a) =>
          a.state === 'pending' &&
          a.staffing !== reconsider &&
          isHosted(personnelSource(c, a.staffing ?? '')?.model ?? ''),
      ).length
    : pending
  const rates = s.limits.apiRates
  // A feasibility check, not a grant of individual tokens. Every actual turn
  // still requires normal admission. Do not take independent review capacity.
  const funded = Math.floor((s.limits.daily - s.limits.reserve) / taskTokens)
  const free = !metered
    ? Math.max(0, limit - used - pending)
    : Math.max(
        0,
        Math.min(
          limit - used - pending,
          funded - staffed - meteredPending,
          Math.floor((s.remaining - s.reserve) / taskTokens) - meteredPending,
        ),
      )
  const reason =
    used + pending >= limit
      ? 'Company manager hire limit reached.'
      : isHosted(model) && !rates
        ? 'Set API planning rates before hiring a billed employee.'
        : (metered && s.limits.burst < taskTokens) || !free
          ? 'Insufficient ordinary token capacity for another employee.'
          : ''
  const capacity = reason ? 0 : free
  const room = metered
    ? `${capacity} more affordable at ${taskTokens} ordinary tokens each.`
    : `${capacity} slots left for this model.`
  const brief =
    `Company manager hires: ${used} used + ${pending} pending of ${limit} total. ${active.length} model employees. ${room} ${reason}`.trim()
  const pricing =
    isHosted(model) && rates
      ? ` API planning USD per million tokens in/out: ${rates.input}/${rates.output}.`
      : ''
  return { limit, used, pending, capacity, reason, brief: brief + pricing }
}
