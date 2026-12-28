import { z } from 'zod'
import { check } from './records'
import { planModel } from './source'
import type { Company } from './types'

const time = z
  .int()
  .nonnegative()
  .refine((at) => Number.isFinite(new Date(at).getTime()))
const codex = z.string().refine((id) => planModel(id)?.source === 'codex')
export const PlanWait = z
  .strictObject({
    models: z
      .array(codex)
      .min(1)
      .refine((models) => new Set(models).size === models.length),
    at: time,
    reason: z.enum(['timeout', 'connection', 'quota', 'restricted', 'limit', 'authentication', 'model']),
    until: time.optional(),
  })
  .refine(({ reason, at, until }) =>
    until === undefined ? reason !== 'timeout' : until > at && (reason === 'timeout' || reason === 'quota'),
  )
export type PlanWait = z.infer<typeof PlanWait>
export type PlanWaitStep = Omit<PlanWait, 'at'> & { type: 'planWait' }

// A model must still be connected and can only belong to one waiting group.
export function validPlanWaits(c: { models: string[]; planWaits?: PlanWait[] }) {
  if (!c.planWaits) return true
  const available = new Set(c.models)
  return c.planWaits.every((wait) => wait.models.every((model) => available.delete(model)))
}

// Keep an expired timeout until a turn is actually admitted. A second failed
// connection check can then stop automatic checks even after a cold restart.
export function planWaitFor(c: Pick<Company, 'planWaits'>, model: string) {
  return c.planWaits?.find((wait) => wait.models.includes(model))
}

export function activePlanWaits(c: Company, at: number) {
  return c.planWaits?.filter((wait) => wait.until === undefined || at < wait.until)
}

export function planWaitMessage(wait: PlanWait) {
  const reason = {
    timeout: 'check timed out.',
    connection: 'connection failed.',
    quota: 'usage limit reached.',
    restricted: 'access is restricted.',
    limit: 'reported a limit without a verified reset.',
    authentication: 'sign-in failed.',
    model: 'rejected this model.',
  }[wait.reason]
  return `Codex plan ${reason}${wait.until === undefined ? ' Test and reconnect in Server Rack.' : ''}`
}

export function clearPlanWaits(c: Company, models: string[]) {
  if (!c.planWaits) return
  for (const wait of c.planWaits) wait.models = wait.models.filter((model) => !models.includes(model))
  c.planWaits = c.planWaits.filter((wait) => wait.models.length)
  if (!c.planWaits.length) delete c.planWaits
}

export function recordPlanWait(c: Company, { type: _type, ...fields }: PlanWaitStep, at: number) {
  const parsed = PlanWait.safeParse({ ...fields, at })
  // A confirmed account check may supersede an unconfirmed limit on
  // the same binding. Never clear a restriction on a different model.
  const active = (activePlanWaits(c, at) ?? []).filter(
    (w) => !(w.reason === 'limit' && (fields.reason === 'quota' || fields.reason === 'restricted')),
  )
  check(
    parsed.success && validPlanWaits({ models: c.models, planWaits: [...active, parsed.data] }),
    'Invalid Codex plan wait.',
  )
  const wait = parsed.data
  if (wait.until === undefined) delete wait.until
  clearPlanWaits(c, wait.models)
  c.planWaits ??= []
  c.planWaits.push(wait)
  return planWaitMessage(wait)
}
