import { EventReceipt } from './events'
import { maximumSteps } from './adaptivePlan'
import { scheduleCommands, scheduleEvent } from './scheduleTypes'
import { pinned, type Pin } from './art'
import { z } from 'zod'
import { rankSchema } from './ranks'
import { ApprovalSchema } from './approvalTypes'
import { ChecklistAttachment, ChecklistCommand, ChecklistRecord } from './checklist'
import { managementCommands, managementFields } from './managementTypes'
import { meetingCommands, meetingFields } from './meetingTypes'
import { PlanWait, type PlanWaitStep, validPlanWaits } from './planWait'
import { inventoryPath, portableFiles } from './portable'
import { handbook, objective, starterFields } from './starter'

const text = z.string().trim().min(1).max(180)
export const PurposeSchema = z
  .string()
  .trim()
  .max(800)
  .refine((value) => value.isWellFormed() && !value.includes('\0'))
const note = z.string().trim().min(1).max(4000)
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const count = z.int().nonnegative()
const positions = z.union([z.literal(16), z.literal(32), z.literal(64)])
const profile = {
  name: text,
  // Leadership can transfer to a colleague who already holds all 12 ordinary roles.
  roles: z
    .array(text)
    .min(1)
    .max(13)
    .refine((roles) => roles.length <= 12 || roles.includes('CEO')),
  personality: note,
  charter: note,
  color: z.string().regex(/^#[\da-f]{6}$/i),
  model: text,
  avatar: z
    .string()
    .max(12_000_000)
    .regex(/^data:model\/gltf-binary;base64,[A-Za-z0-9+/]+=*$/)
    .optional(),
}
const hire = z.strictObject({
  ...profile,
  staffing: z.boolean().optional(),
  rank: rankSchema.optional(),
  station: id.optional(),
})
const hires = z.array(hire).max(64)
export const StarterSchema = hire.extend(starterFields)
const employee = z.strictObject({
  ...profile,
  rank: rankSchema.optional(),
  id,
  station: id,
  kind: z.enum(['human', 'ai']),
  paused: z.boolean(),
  archived: z.boolean(),
  revision: count,
  historyFrom: z
    .strictObject({
      seq: count.positive(),
      jobs: count,
      memos: count,
      dispatches: count,
      binding: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .optional(),
})
const source = z.string().max(200000)
const contact = z.strictObject({
  recipient: id,
  profile: z.int().positive(),
  model: text,
  role: text.optional(),
  route: z.enum(['primary', 'backup', 'human']).optional(),
})
const job = z.strictObject({
  contextBreaks: z
    .array(
      z.strictObject({
        after: count.positive(),
        files: count,
        seq: count.positive(),
        binding: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .min(1)
    .optional(),
  localResume: z
    .strictObject({
      profile: count.positive(),
      seq: count.positive(),
      leases: z.array(id).min(1).max(maximumSteps),
      binding: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .optional(),
  consult: z
    .strictObject({ request: id, recipient: id, reviewOnClose: z.literal(true).optional() })
    .optional(),
  kind: z.enum(['task', 'writing']).optional(),
  firstDraft: id.optional(),
  feedback: id.optional(),
  id,
  title: text,
  owner: id,
  reviewer: id,
  stage: z.enum([
    'target',
    'prepare',
    'review',
    'blocked',
    'complete',
    'vetoed',
    'approval',
    'ordered',
    'declined',
  ]),
  source: id,
  target: count.optional(),
  targetVersion: count.optional(),
  report: id.optional(),
  result: id.optional(),
  reason: z.string(),
  created: count,
  updated: count,
  lease: id.optional(),
  attempts: count,
  occurrence: text,
  origin: z
    .strictObject({ by: id, to: id, work: id, lease: id, digest: text, access: id.optional() })
    .optional(),
  workflow: count,
  awaitingSource: z.literal(true).optional(),
  collaborators: z.array(id),
})
const artifact = z.strictObject({
  id,
  name: text,
  taskFile: z.string().min(1).max(64).optional(),
  body: source,
  digest: text,
  at: count,
  author: id,
  work: id.optional(),
})
const event = z.strictObject({
  seq: count,
  at: count,
  request: id,
  actor: text,
  // Older large hires can end mid-list with a space. Preserve the exact journal entry on reload.
  description: z.string().max(4000).regex(/\S/),
  checklist: ChecklistRecord.optional(),
  schedule: scheduleEvent.optional(),
  incoming: EventReceipt.optional(),
  inspection: z.strictObject({ lease: id, digest: text }).optional(),
  roleBrief: id.optional(),
  unchanged: z.strictObject({ date: z.iso.date(), source: id, work: id }).optional(),
  followUp: z
    .strictObject({
      employee: id,
      work: id,
      source: z.enum(['reported', 'blocked']),
      observed: count,
      digest: text,
    })
    .optional(),
})
const tokenLimit = z.int().min(0).max(10_000_000)
const rate = z.number().min(0).max(100_000)
const tokenLimits = {
  apiOnly: z.boolean().optional(),
  managerHires: z.int().min(0).max(63).optional(),
  apiRates: z.strictObject({ input: rate, output: rate }).nullish(),
  daily: tokenLimit,
  reserve: tokenLimit,
  burst: tokenLimit,
  hours: z.int().min(1).max(24),
}
export const MoodSchema = z.enum(['happy', 'steady', 'frustrated', 'stuck'])
const followUp = {
  employee: id,
  work: id,
  body: note.max(400),
  observed: count,
  source: z.enum(['reported', 'blocked']),
}
const turn = z.strictObject({
  nativeSteps: count.max(128).optional(),
  workspaceActivity: z.enum(['library', 'tools']).optional(),
  contact: contact.optional(),
  replyTo: id.optional(),
  mood: MoodSchema.optional(),
  contextDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  interrupted: z.literal(true).optional(),
  hold: z.strictObject({ tokens: count, protected: count, at: count }).optional(),
  lease: id,
  work: id,
  employee: id,
  model: text,
  started: count,
  ended: count.optional(),
  input: count.optional(),
  output: count.optional(),
  response: z.string().max(16000).optional(),
  observation: note.optional(),
  readReceipt: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  taskProfile: count.optional(),
  staffing: z
    .strictObject({
      action: z.enum(['hire', 'dismiss']),
      target: id,
      body: z.string().trim().min(1).max(900),
      profile: count,
      error: z.string().max(400).optional(),
    })
    .optional(),
  spawned: id.optional(),
  additional: z.array(id).min(1).max(62).optional(),
  taskIssue: text.optional(),
  status: z.enum(['running', 'verified', 'failed', 'unknown']),
})
const workflow = z.strictObject({
  revision: count,
  owner: id,
  reviewer: id,
  source: id,
  target: count.optional(),
  weekdays: z.boolean(),
  library: inventoryPath.optional(),
  detached: z.literal(true).optional(),
  title: text.optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  published: count,
})
const mailFields = {
  cc: z.array(id).max(63),
  everyone: z.literal(true).optional(),
  subject: text.refine((s) => s.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s)),
  parent: id.optional(),
}
export const MailCommandSchema = z
  .strictObject({
    type: z.literal('mail'),
    recipient: id,
    ...mailFields,
    body: note.refine((s) => s.isWellFormed() && !s.includes('\0')),
    reply: z.boolean(),
    assess: z.boolean().optional(),
  })
  .refine((m) => !m.reply || m.body.length <= 1200)
const memo = z.strictObject({
  pin: pinned.optional(),
  attachment: ChecklistAttachment.optional(),
  review: id.optional(),
  mail: z.strictObject(mailFields).optional(),
  reads: z.int().min(1).max(6).optional(),
  steering: z.strictObject({ work: id, profile: count, seq: count, binding: id }).optional(),
  triage: id.optional(),
  context: z
    .strictObject({
      kind: z.enum(['desk', 'message', 'decision', 'meeting', 'reflection', 'briefing']),
      source: id,
      name: text.optional(),
    })
    .optional(),
  profile: z.literal(true).optional(),
  state: z.enum(['waiting', 'running', 'canceled', 'failed', 'answered']).optional(),
  model: text.optional(),
  replyTo: id.optional(),
  evidence: id.optional(),
  failure: note.optional(),
  id,
  kind: z.enum(['board', 'library', 'message', 'address']),
  author: id,
  recipient: id.optional(),
  body: note,
  at: count,
})
const company = z.strictObject({
  schema: z.literal(1),
  initiative: z.boolean().optional(),
  attention: z
    .array(z.strictObject({ kind: z.enum(['message', 'decision', 'meeting']), source: id, recipient: id }))
    .optional(),
  ...managementFields,
  ...meetingFields,
  responses: z.array(z.strictObject({ dispatch: id, author: id, body: note, at: count })).optional(),
  id,
  name: text,
  purpose: PurposeSchema.optional(),
  positions,
  zone: text,
  example: z.boolean(),
  paused: z.boolean(),
  background: z.boolean(),
  reviewOnly: z.boolean(),
  revision: count,
  employees: z.array(employee),
  reporting: z.record(id, id).optional(),
  handbook: handbook.optional(),
  teamBriefs: z.record(id, objective).optional(),
  staffing: z.array(id).max(64).optional(),
  shopify: z.array(id).max(64).optional(),
  released: z.array(id),
  jobs: z.array(job),
  targets: z
    .array(
      z.strictObject({
        version: count,
        author: id,
        at: count,
        sku: text,
        location: text,
        work: id,
        source: id,
        units: count.optional(),
      }),
    )
    .optional(),
  files: z.array(artifact),
  events: z.array(event),
  turns: z.array(turn),
  followUps: z.array(z.strictObject({ ...followUp, author: id, at: count })).optional(),
  budget: z.array(z.strictObject({ ...tokenLimits, at: count, from: count })).optional(),
  workflows: z.array(workflow),
  memos: z.array(memo),
  approvals: z.array(ApprovalSchema).optional(),
  allHands: z.boolean(),
  incoming: count,
  spent: count,
  models: z.array(text),
  planWaits: z.array(PlanWait).optional(),
})
export const CompanySchema = company.refine(validPlanWaits, 'Invalid model wait.')
const assignFields = { owner: id, reviewer: id, title: text, target: count.optional(), csv: source }
export const CreateSchema = z.strictObject({
  type: z.literal('create'),
  name: text,
  positions,
  owner: text,
  zone: text,
  purpose: PurposeSchema.optional(),
  model: text.regex(/^[^\s@]+@[a-f0-9]{64}$/).optional(),
  people: z.array(StarterSchema).max(64).optional(),
  handbook: handbook.optional(),
  manageTeams: z.boolean().optional(),
  allowMeetings: z.boolean().optional(),
  initiative: z.boolean().optional(),
  develop: z.boolean().optional(),
})
const supervision = z.strictObject({
  rank: rankSchema.optional(),
  manager: z.union([id, z.literal('')]),
  staffing: z.boolean(),
})
export const CommandSchema = z.discriminatedUnion('type', [
  ...managementCommands,
  ...scheduleCommands,
  z.strictObject({
    type: z.literal('supervision'),
    id,
    ...supervision.shape,
    model: text.optional(),
  }),
  ...meetingCommands,
  ChecklistCommand,
  z.strictObject({ type: z.literal('respond'), dispatch: id, body: note }),
  CreateSchema,
  z.strictObject({ type: z.literal('example') }),
  z.strictObject({ type: z.literal('rename'), name: text, purpose: PurposeSchema.optional() }),
  z.strictObject({
    type: z.literal('hire'),
    people: hires.min(1),
    develop: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('edit'), id, ...profile, supervision: supervision.optional() }),
  z.strictObject({ type: z.literal('transfer'), id, swap: z.boolean() }),
  z.strictObject({ type: z.literal('move'), id, station: id }),
  z.strictObject({ type: z.literal('release'), station: id }),
  z.strictObject({ type: z.literal('retire'), id }),
  z.strictObject({ type: z.literal('resize'), positions, mapping: z.record(id, id) }),
  z.strictObject({
    type: z.literal('pause'),
    id: id.optional(),
    value: z.boolean(),
    bootstrap: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('shopify'), id, enabled: z.boolean() }),
  z.strictObject({ type: z.literal('play'), bootstrap: z.boolean().optional() }),
  z.strictObject({ type: z.literal('initiative'), enabled: z.boolean() }),
  z.strictObject({ type: z.literal('background'), value: z.boolean() }),
  z.strictObject({
    type: z.literal('assign'),
    ...assignFields,
    collaborators: z.array(id).max(63).optional(),
    copies: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('publish'),
    ...assignFields,
    library: inventoryPath.optional(),
    time: workflow.shape.time,
    weekdays: z.boolean(),
  }),
  z.strictObject({ type: z.literal('task'), owner: id, brief: note, others: z.array(id).max(63).optional() }),
  z.strictObject({ type: z.literal('retryTask'), id }),
  z.strictObject({ type: z.literal('write'), owner: id, reviewer: id, title: text, brief: note }),
  z.strictObject({ type: z.literal('retryWriting'), id }),
  z.strictObject({ type: z.literal('run'), revision: count }),
  z.strictObject({ type: z.literal('reply'), id, target: count, remember: z.boolean().optional() }),
  z.strictObject({ type: z.literal('reviseTarget'), version: count, units: count.optional() }),
  z.strictObject({ type: z.literal('veto'), id, reason: note }),
  z.strictObject({ type: z.literal('repair'), id, csv: source, observed: z.boolean().optional() }),
  z.strictObject({ type: z.literal('reassign'), id, owner: id }),
  z.strictObject({ type: z.literal('decide'), id, decision: z.enum(['approve', 'reject', 'change']) }),
  z.strictObject({ type: z.literal('memo'), kind: memo.shape.kind, body: note, recipient: id.optional() }),
  MailCommandSchema,
  z.strictObject({ type: z.literal('ask'), recipient: id, body: note.max(1200) }),
  z.strictObject({ type: z.literal('cancelQuestion'), id }),
  z.strictObject({ type: z.literal('followUp'), ...followUp }),
  z.strictObject({ type: z.literal('adjourn') }),
  z.strictObject({ type: z.literal('budget'), ...tokenLimits }),
  z.strictObject({ type: z.literal('bind'), model: text, enabled: z.boolean() }),
  z.strictObject({ type: z.literal('restore'), snapshot: CompanySchema }),
  z.strictObject({ type: z.literal('importCompany'), snapshot: CompanySchema, files: portableFiles }),
])
export const EnvelopeSchema = z.strictObject({
  company: id,
  request: id,
  expected: count,
  command: CommandSchema,
})
export type Positions = z.infer<typeof positions>
export type Company = z.infer<typeof CompanySchema>
export type Employee = z.infer<typeof employee>
export type Job = z.infer<typeof job>
export type Artifact = z.infer<typeof artifact>
export type Command = z.infer<typeof CommandSchema>
export type Envelope = z.infer<typeof EnvelopeSchema>
export type Profile = Omit<
  Employee,
  'id' | 'station' | 'kind' | 'paused' | 'archived' | 'revision' | 'historyFrom'
>
export type WorkerCommand =
  | {
      type: 'assess'
      withdraw?: string
      input?: { kind?: 'reflection'; recipient: string; name: string; body: string; digest: string }
    }
  | PlanWaitStep
  | { type: 'speak'; id: string; lease: string; index: number }
  | { type: 'expireMeeting'; id: string }
  | { type: 'dispatch'; id: string; lease: string }
  | { type: 'answer'; id: string; lease: string }
  | { type: 'claim'; id: string; lease: string }
  | {
      type: 'finish'
      lease: string
      nativeSteps?: number
      workspaceActivity?: 'library' | 'tools'
      planFailure?: Extract<PlanWaitStep['reason'], 'limit' | 'authentication' | 'model'>
      output?: string
      inputTokens?: number
      outputTokens?: number
      contextDigest?: string
      observation?: string
      contact?: z.infer<typeof contact>
      pin?: Pin
      error?: string
    }
  | { type: 'dueTask'; id: string; version: number }
  | { type: 'due'; date: string }
  | { type: 'refreshStock'; id: string }
  | { type: 'interrupt'; lease: string; reason: string }
