import { z } from 'zod'

const line = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .refine((s) => s.isWellFormed() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s))
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
export const ProposalSchema = z.strictObject({
  action: z.enum(['email', 'payment', 'task']),
  target: z.string().trim().min(1).max(254),
  cents: z.int().positive().optional(),
  subject: line,
  body: z
    .string()
    .min(1)
    .max(4000)
    .refine((s) => s.isWellFormed() && !!s.trim() && !/\p{Cc}/u.test(s.replace(/\r\n|[\n\t]/g, ''))),
  source: id.optional(),
})
export const reviewFieldsPRL = {
  decision: { type: 'string', enum: ['approve', 'reject'] },
  reason: { type: 'string' },
}
export const DecisionSchema = z.strictObject({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(1).max(600),
})
const approver = z.strictObject({
  id,
  revision: z.int().positive(),
  question: id.optional(),
  ...DecisionSchema.partial().shape,
})
const review = ProposalSchema.extend({
  staffing: id.optional(),
  from: z.email().max(254).optional(),
  binding: z.string().regex(/^[a-f0-9]{64}$/),
  approvers: z.array(approver).min(1).max(64),
})
export const ApprovalSchema = review.extend({
  id,
  at: z.int().nonnegative(),
  updated: z.int().nonnegative(),
  state: z.enum(['pending', 'approved', 'rejected', 'canceled', 'unknown', 'accepted']),
  reason: z.string().max(600).optional(),
})
export type Proposal = z.infer<typeof ProposalSchema>
export type Review = z.infer<typeof review>
export type Approval = z.infer<typeof ApprovalSchema>
export type ApprovalStep =
  | { type: 'requestApproval'; review: Review }
  | { type: 'vote'; id: string; decision: 'approve' | 'reject' | 'cancel' }
  | { type: 'advanceApproval'; id: string; invalid?: string }
  | { type: 'submitMail' | 'acceptMail'; id: string }
