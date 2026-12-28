import { isHosted, isPlan } from './source'
import { offline } from './team'
import type { Company } from './types'

type Rates = NonNullable<Company['budget']>[number]['apiRates']

// Only applyBudget can settle a reserved turn at 0/0 with the lease-bound
// preflight attestation. Missing usage, late provider receipts and ordinary
// failures must still count toward a job's generation limit.
export function confirmedPreflight(t: Company['turns'][number]) {
  return (
    !!t.hold &&
    t.model !== offline &&
    t.status === 'failed' &&
    t.interrupted === true &&
    t.input === 0 &&
    t.output === 0 &&
    t.response === undefined &&
    t.observation === undefined &&
    t.contextDigest === undefined
  )
}

export const emptyReceipts = () => ({
  input: 0,
  output: 0,
  plan: 0,
  priced: 0,
  unpriced: 0,
  estimatedUSD: 0,
})

// Daily admission and lifetime reporting must price the same receipt identically.
export function addReceipt(
  total: ReturnType<typeof emptyReceipts>,
  model: string,
  input: number,
  output: number,
  rates: Rates,
) {
  total.input += input
  total.output += output
  const tokens = input + output
  if (isPlan(model)) total.plan += tokens
  else if (isHosted(model)) {
    if (rates) {
      total.priced += tokens
      total.estimatedUSD += (input * rates.input + output * rates.output) / 1_000_000
    } else total.unpriced += tokens
  }
}

const emptyUsage = () => ({ ...emptyReceipts(), missing: 0, missingAPI: 0 })
export type Usage = ReturnType<typeof emptyUsage>

/** All recorded employee turns, including failed work with a provider receipt.
 * Rate changes start at their turn index. A held allowance is never counted as usage. */
export function usageSummary(c: Pick<Company, 'turns' | 'budget'>): Usage {
  const total = emptyUsage()
  const changes = c.budget ?? []
  let index = 0
  let rates: Rates
  for (const [i, turn] of c.turns.entries()) {
    while (changes[index]?.from === i) rates = changes[index++].apiRates
    if (turn.model === offline) continue
    if (turn.input === undefined || turn.output === undefined) {
      total.missing++
      if (isHosted(turn.model)) total.missingAPI++
    } else addReceipt(total, turn.model, turn.input, turn.output, rates)
  }
  return total
}

export function combineUsage(companies: Usage[]): Usage {
  const total = emptyUsage()
  const fields = Object.keys(total) as (keyof Usage)[]
  for (const usage of companies) for (const field of fields) total[field] += usage[field]
  return total
}

export function apiEstimate(usage: Usage) {
  const { priced, unpriced, estimatedUSD: usd, missingAPI } = usage
  const incomplete = unpriced > 0 || missingAPI > 0
  if (!priced) return incomplete ? 'Unknown' : '—'
  const amount = usd > 0 && usd < 0.0001 ? '<$0.0001' : `$${usd.toFixed(usd > 0 && usd < 1 ? 4 : 2)}`
  return incomplete ? `${amount} partial` : amount
}

export function usageLabel(usage: Usage) {
  const count = usage.input + usage.output
  const spend = apiEstimate(usage)
  const tokens = `${count.toLocaleString()} ${usage.missing ? 'confirmed ' : ''}${count === 1 ? 'token' : 'tokens'}`
  if (spend !== '—') return `${tokens} · API est. ${spend}`
  return usage.missing ? `${tokens} · Pending` : tokens
}
