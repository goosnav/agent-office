import assert from 'node:assert/strict'
import { test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { commit } from '../src/core/company'
import { offline } from '../src/core/team'
import { summary } from '../src/core/transaction'
import type { Company } from '../src/core/types'
import { apiEstimate, combineUsage, usageLabel, usageSummary } from '../src/core/usage'

const epoch = Date.UTC(2026, 11, 27, 19)
const openai = `openai+env/hosted@${'0'.repeat(64)}`
const anthropic = `anthropic+session/chat@${'1'.repeat(64)}`
const codex = `codex+plan/default@${'2'.repeat(64)}`
const claude = `claude+plan/sonnet@${'3'.repeat(64)}`
const rate = { at: epoch, from: 0, daily: 240_000, burst: 30_000, reserve: 20_000, hours: 8 }
const turn = (model: string, input = 1000, output = 500): Company['turns'][number] => ({
  model,
  input,
  output,
  lease: crypto.randomUUID(),
  work: 'W-3',
  started: epoch,
  employee: 'E-101',
  status: 'verified',
})

test('Lifetime totals replay historical rates, count metered failures and exclude local rules', () => {
  const c = commit(
    undefined,
    'office',
    {
      type: 'create',
      name: 'Desk',
      owner: 'Peter',
      positions: 16,
      zone: 'UTC',
    },
    epoch,
    'first',
  )
  c.turns = [
    turn(offline),
    turn(openai),
    turn(codex),
    turn(claude),
    turn(openai),
    turn(anthropic),
    turn('local@tag'),
  ]
  c.turns[4].status = 'failed'
  c.budget = [
    { ...rate, from: 3, apiRates: { input: 30, output: 60 } },
    { ...rate, from: 3, apiRates: { input: 2, output: 6 } },
    { ...rate, from: 5, apiRates: { input: 10, output: 30 } },
    { ...rate, from: 6, apiRates: null },
  ]
  const usage = summary(c).usage
  assert.equal(usage.input, 6000)
  assert.equal(usage.output, 3000)
  assert.equal(usage.plan, 3000)
  assert.equal(usage.priced, 3000)
  assert.equal(usage.unpriced, 1500)
  assert.equal(usage.estimatedUSD, budgetState(c, epoch).usage.estimatedUSD)
  assert.equal(apiEstimate(usage), '$0.0300 partial')
  assert.equal(budgetState(c, epoch + 86_400_000).spent, 0)
  assert.deepEqual(usageSummary(c), usage)
  assert(!JSON.stringify(usage).includes('hosted'))
})

test('Unresolved receipts never inflate usage and estimates distinguish unknown, absent and zero rates', () => {
  const pending = {
    ...turn(openai),
    input: undefined,
    output: undefined,
    status: 'unknown' as const,
    hold: { tokens: 4096, protected: 0, at: epoch },
  }
  const usage = usageSummary({ turns: [pending, { ...pending, model: claude }] })
  assert.equal(usage.missing, 2)
  assert.equal(usage.missingAPI, 1)
  assert.equal(usage.input + usage.output, 0)
  assert.equal(apiEstimate(usage), 'Unknown')
  assert.equal(apiEstimate(usageSummary({ turns: [turn(openai)] })), 'Unknown')
  assert.equal(apiEstimate(usageSummary({ turns: [turn(codex), turn('local')] })), '—')
  const zero = usageSummary({
    turns: [turn(openai)],
    budget: [{ ...rate, apiRates: { input: 0, output: 0 } }],
  })
  assert.equal(apiEstimate(zero), '$0.00')
  const tiny = usageSummary({
    turns: [turn(anthropic, 1, 0)],
    budget: [{ ...rate, apiRates: { input: 1, output: 2 } }],
  })
  assert.equal(apiEstimate(tiny), '<$0.0001')
  assert.equal(usageLabel(tiny), '1 token · API est. <$0.0001')
  const both = combineUsage([usage, tiny])
  assert.equal(both.input, 1)
  assert.equal(both.missing, 2)
  assert.equal(apiEstimate(both), '<$0.0001 partial')
  assert.equal(usageLabel(combineUsage([])), '0 tokens')
})
