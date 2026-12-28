import { z } from 'zod'
import { maximumSteps } from './adaptivePlan'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const count = z.int().nonnegative()
const policyFields = {
  scope: z.enum(['company', 'team']).optional(),
  allowMeetings: z.boolean().optional(),
  manager: id,
  guidance: z.string().trim().max(1800).optional(),
  objective: z.string().trim().min(1).max(1200),
  enabled: z.boolean(),
}

const policy = z.strictObject({
  ...policyFields,
  revision: count,
  profile: count,
  at: count,
  author: id,
})

export const managementActions = [
  'hold',
  'escalate',
  'message',
  'delegate',
  'interview',
  'meeting',
  'hire',
  'dismiss',
] as const
const dispatch = z.strictObject({
  id,
  work: id,
  policy: count,
  employee: id,
  subject: id.optional(),
  profile: count,
  model: z.string().min(1).max(180),
  kind: z.enum(['judgment', 'analysis', 'interview']),
  state: z.enum(['waiting', 'running', 'complete', 'failed', 'canceled']),
  observed: count,
  stage: z.enum(['complete', 'blocked']),
  outcome: z.string(),
  created: count,
  updated: count,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  // One output per tool step, plus the brief and final reply. Restore
  // separately checks the exact file IDs and latest revisions for this job.
  evidence: z
    .array(id)
    .min(1)
    .max(maximumSteps + 2),
  participants: z.array(id).min(1).max(65).optional(),
  parent: id.optional(),
  action: z.enum(managementActions).optional(),
  recipient: id.optional(),
  body: z.string().min(1).max(2000).optional(),
  staffingError: z.string().max(400).optional(),
  failure: z.string().max(400).optional(),
  lease: id.optional(),
})

export type Policy = z.infer<typeof policy>
export type Dispatch = z.infer<typeof dispatch>
export const managementFields = {
  management: z.array(policy).optional(),
  dispatches: z.array(dispatch).optional(),
}
export const managementCommands = [
  z.strictObject({ type: z.literal('management'), ...policyFields }),
  z.strictObject({ type: z.literal('retryDispatch'), id }),
  z.strictObject({ type: z.literal('cancelDispatch'), id }),
] as const
export type ManagementCommand = z.infer<(typeof managementCommands)[number]>
