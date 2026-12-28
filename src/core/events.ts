import { z } from 'zod'
import { privateContent } from './portable'

export const eventSlug = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/)
const prose = z
  .string()
  .min(1)
  .max(4000)
  .refine((s) => !!s.trim() && s.isWellFormed() && !s.includes('\0') && !privateContent(s))

// Only facts arrive over the wire. Instructions and routing come from the
// owner's local permission file. Neither is a provider or tool credential.
export const EventPayload = z.strictObject({
  id: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/)
    .refine((id) => !privateContent(id)),
  topic: eventSlug,
  text: prose,
})
export type EventPayload = z.infer<typeof EventPayload>
const duty = z.strictObject({
  id: eventSlug,
  topic: eventSlug,
  owner: z.string().regex(/^E-\d{1,10}$/),
  profile: z.int().positive(),
  brief: prose,
})
export const EventSource = z
  .strictObject({
    company: z.uuid(),
    source: eventSlug,
    publicKey: z.string().regex(/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/),
    maxPending: z.int().min(1).max(1024).optional(),
    duties: z.array(duty).min(1).max(64),
  })
  .refine(({ duties }) => new Set(duties.map((d) => d.id)).size === duties.length)
export type EventSource = z.infer<typeof EventSource>

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/)
const delivery = duty.omit({ topic: true, brief: true }).extend({
  work: z.string().regex(/^W-\d+$/),
  instructions: fingerprint,
})
export const EventReceipt = z.strictObject({
  source: eventSlug,
  payload: EventPayload,
  signer: fingerprint,
  checksum: fingerprint,
  deliveries: z.array(delivery).min(1).max(64),
})
export type EventReceipt = z.infer<typeof EventReceipt>
export type Ingest = { type: 'ingest'; config: EventSource; payload: EventPayload }
