import { z } from 'zod'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const count = z.int().nonnegative()
const prose = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => value.isWellFormed() && !value.includes('\0'))
export const contribution = z.strictObject({ body: prose(2000), next: z.string().max(80) })
export const meetingNote = z.strictObject({ after: count.max(64), body: prose(1200), at: count })
const topic = {
  chair: id,
  guests: z.array(id).min(1).max(62),
  agenda: prose(1200),
  limit: z.int().min(3).max(64).optional(),
  work: id.optional(),
}
export const meetingCommands = [
  z.strictObject({ type: z.literal('meet'), ...topic }),
  z.strictObject({ type: z.literal('interject'), id, body: meetingNote.shape.body }),
  z.strictObject({ type: z.literal('endMeeting'), id }),
] as const
export const meetingRequest = z.strictObject({ ...topic, origin: id.optional() })
const meeting = meetingRequest.extend({
  id,
  observed: count.optional(),
  stage: z.enum(['complete', 'blocked']).optional(),
  evidence: id.optional(),
  profiles: z
    .array(z.strictObject({ employee: id, profile: count, model: z.string().min(1).max(180) }))
    .min(2)
    .max(63),
  lines: z
    .array(
      z.strictObject({
        employee: id,
        body: z.string().min(1).max(2000),
        at: count,
        next: z.string().max(80).optional(),
      }),
    )
    .max(64),
  notes: z.array(meetingNote).max(64).optional(),
  state: z.enum(['waiting', 'running', 'complete', 'failed', 'canceled']),
  created: count,
  updated: count,
  lease: id.optional(),
  failure: z.string().min(1).max(400).optional(),
})
export type Meeting = z.infer<typeof meeting>
export type MeetingRequest = z.infer<typeof meetingRequest>
export const meetingFields = { meetings: z.array(meeting).optional() }
