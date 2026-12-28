import { z } from 'zod'
import { validCalendar } from './calendar'
import { privateContent } from './portable'

const id = z.string().regex(/^S-[1-9]\d*$/)
const version = z.int().positive()
const instant = z.int().nonnegative().max(8640000000000000)
const inputs = {
  owner: z.string().regex(/^E-\d+$/),
  profile: version,
  brief: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .refine((s) => s.isWellFormed() && !s.includes('\0') && !privateContent(s)),
  calendar: z
    .strictObject({
      zone: z.string().min(1).max(180),
      time: z.string().length(5),
      cadence: z.enum(['daily', 'weekdays', 'weekly']),
      weekday: z.int().min(0).max(6).optional(),
    })
    .refine(validCalendar),
  next: instant,
}
export const scheduleCommands = [
  z.strictObject({
    type: z.literal('scheduleTask'),
    ...inputs,
    replace: z.strictObject({ id, version }).optional(),
  }),
  z.strictObject({
    type: z.literal('scheduleControl'),
    id,
    version,
    action: z.enum(['pause', 'resume', 'skip', 'cancel']),
    next: instant.optional(),
  }),
] as const

// The event journal is also the schedule history. Each dispatch points at the
// task created in that same transaction. No editable queue copy to reconcile.
export const scheduleEvent = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), id, ...inputs }),
  z.strictObject({ action: z.enum(['pause', 'cancel']), id }),
  z.strictObject({ action: z.enum(['resume', 'skip']), id, next: instant }),
  z.strictObject({ action: z.literal('suspend') }),
  z.strictObject({
    action: z.literal('run'),
    id,
    first: instant,
    latest: instant,
    count: z.int().positive(),
    next: instant,
    work: z.string().regex(/^W-\d+$/),
  }),
])
export type ScheduleEvent = z.infer<typeof scheduleEvent>
export type ScheduleCommand = z.infer<(typeof scheduleCommands)[number]>
