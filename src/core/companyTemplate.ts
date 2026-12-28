import { z } from 'zod'
import { assignedRank, rankSchema } from './ranks'
import { check } from './records'
import { available, seats } from './seats'
import { ceo, offline, roster } from './team'
import { handbook, type Starter, starterFields, teamLinks } from './starter'
import { type Company, CompanySchema, type Positions, PurposeSchema } from './types'

// Leave room in the 32 MB create envelope for owner choices and the model.
export const templateByteLimit = 24_000_000
const sizeError = 'Use a company template up to 24 MB. Remove large custom characters and try again.'
const formatError = 'Choose an Agent Office company template, version 1.'
const utf8 = new TextEncoder()
const profile = CompanySchema.shape.employees.element.shape
const modelName = z
  .string()
  .max(115)
  .regex(/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*(?::[a-z0-9][a-z0-9._-]*)?$/i)
const template = z.strictObject({
  format: z.literal('agent-office-template'),
  version: z.literal(1),
  name: profile.name,
  purpose: PurposeSchema.default(''),
  positions: CompanySchema.shape.positions,
  zone: CompanySchema.shape.zone.default('UTC'),
  modelHint: modelName.optional(),
  handbook: handbook.optional(),
  people: z
    .array(
      z.strictObject({
        ...starterFields,
        name: profile.name,
        roles: z.array(profile.name).min(1).max(12),
        rank: rankSchema.optional(),
        personality: profile.personality,
        charter: profile.charter,
        color: profile.color,
        avatar: profile.avatar,
        station: z
          .string()
          .regex(/^[OCR]\d{2}$/)
          .optional(),
      }),
    )
    .max(64),
})

// Templates are plain text. Inspect individual decoded fields, including GLB
// metadata, so JSON escaping cannot hide common tokens and filesystem paths.
const secret =
  /-----BEGIN [A-Z ]*(?:SECRET|PRIVATE) KEY|PuTTY-User-Key|\b(?:bearer|basic)\s+[\w./+=-]{8,}|\b(?:sk-|github_pat_|gh[pousr]_|shpat_|glpat-|xox[baprs]-|AIza)[\w-]{16,}|\b(?:AKIA|ASIA)[A-Z\d]{16}|\beyJ[\w-]+\.[\w-]+\.[\w-]+|[a-z]{1,20}:\/\/[^/\s@:]+:[^/\s@]+@|(?:^|[^a-z0-9])(?:password|passwd|passphrase|credentials?|authorization|(?:client|api)?[ _.-]?secret|(?:api|private|signing|access)[ _.-]?key|(?:access|refresh|auth|api|session|bearer)?[ _.-]?token)["']?\s*[:=]/i
const location = /(?:^|[\s"'(])(?:file:\/\/|~\/|[a-z]:[\\/]|\\\\|\/(?:home|Users|root|tmp|Volumes|mnt)\/)/i
function checkText(value: string) {
  check(
    value.isWellFormed() && !/[^\P{Cc}\t\r\n]/u.test(value),
    'Remove invalid characters from the template.',
  )
  check(
    !secret.test(value) && !location.test(value),
    'Remove possible credentials or local paths before sharing this template.',
  )
}

// This portable check covers the container and external references. The
// existing avatar worker checks geometry and textures before any rendering.
function checkAvatar(uri: string) {
  try {
    const encoded = uri.slice(uri.indexOf(',') + 1)
    const raw = atob(encoded)
    if (raw.length < 28 || raw.length % 4 || raw.length > 8 * 1024 * 1024 || btoa(raw) !== encoded)
      throw Error()
    const u32 = (i: number) =>
      raw.charCodeAt(i) +
      raw.charCodeAt(i + 1) * 256 +
      raw.charCodeAt(i + 2) * 65536 +
      raw.charCodeAt(i + 3) * 16777216
    const length = u32(12)
    const bin = 28 + length
    if (
      raw.slice(0, 4) !== 'glTF' ||
      u32(4) !== 2 ||
      u32(8) !== raw.length ||
      raw.slice(16, 20) !== 'JSON' ||
      length % 4 ||
      length > 1024 * 1024 ||
      raw.slice(bin - 4, bin) !== 'BIN\0' ||
      bin + u32(bin - 8) !== raw.length
    )
      throw Error()
    const bytes = Uint8Array.from(raw.slice(20, 20 + length), (ch) => ch.charCodeAt(0))
    const meta = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), (key, value) => {
      if (['uri', '__proto__', 'constructor', 'prototype', 'cameras', 'scripts'].includes(key)) throw Error()
      if (typeof value === 'string') {
        checkText(value)
        checkText(`${key}=${value}`)
      }
      return value
    })
    if (
      meta.asset?.version !== '2.0' ||
      !Array.isArray(meta.meshes) ||
      !meta.meshes.length ||
      !Array.isArray(meta.buffers) ||
      meta.buffers.length !== 1 ||
      !Number.isSafeInteger(meta.buffers[0].byteLength) ||
      !(meta.buffers[0].byteLength > 0 && meta.buffers[0].byteLength <= raw.length - bin)
    )
      throw Error()
  } catch {
    throw Error('Use a self-contained GLB 2.0 character up to 8 MiB without links or private metadata.')
  }
}

function validate(data: unknown) {
  // Bound collections before asking the schema to report per-element errors.
  if (data && typeof data === 'object' && 'people' in data && Array.isArray(data.people)) {
    check(data.people.length <= 64, 'Use up to 64 employees in a company template.')
    for (const p of data.people)
      check(!Array.isArray(p?.roles) || p.roles.length <= 12, 'Use up to 12 roles per employee.')
  }
  const parsed = template.safeParse(data)
  if (!parsed.success) {
    const path = parsed.error.issues[0].path
    if (path[0] === 'version' || path[0] === 'format') throw Error(formatError)
    if (path[0] === 'people' && typeof path[1] === 'number')
      throw Error(
        `Check template employee ${path[1] + 1}. Use a name, 1–12 roles, job description, personality, shirt color and optional rank, local character and desk.`,
      )
    throw Error(
      'Invalid company template. Check the company details and use up to 64 employees with no extra fields.',
    )
  }
  const value = parsed.data
  for (const field of [value.name, value.purpose, value.zone, value.modelHint ?? '']) checkText(field)
  try {
    new Intl.DateTimeFormat('en', { timeZone: value.zone })
  } catch {
    throw Error('Use a valid time zone such as UTC or Europe/London.')
  }
  check(value.people.length <= value.positions, 'Choose enough positions for every employee.')
  const open = new Set(seats(value.positions).map((s) => s.id))
  for (const body of Object.values(value.handbook ?? {})) checkText(body)
  teamLinks(value.people)
  for (const p of value.people) {
    if (p.objective) checkText(p.objective)
    for (const field of [p.name, ...p.roles, p.personality, p.charter]) checkText(field)
    check(
      !p.roles.some((r) => r.toUpperCase() === 'CEO'),
      'The new owner starts as CEO. Remove CEO from AI roles.',
    )
    check(!p.station || open.delete(p.station), 'Choose distinct desks on this plan.')
    if (p.avatar) checkAvatar(p.avatar)
  }
  return value
}

// Keep valid choices first, even if the wizard changes plan or roster. Try
// role-appropriate seats for unplaced employees before using spare offices.
export function planTemplatePeople(people: Starter[], positions: Positions) {
  check(people.length <= positions, 'Choose enough positions for every employee.')
  const managers = teamLinks(people)
  const free = new Set(seats(positions).map((s) => s.id))
  const assigned = people.map((p) => (p.station && free.delete(p.station) ? p.station : undefined))
  const empty = { positions, employees: [], released: [] }
  for (const [i, p] of people.entries()) {
    if (assigned[i]) continue
    const choice = available(empty, p.roles).find((s) => free.has(s.id))
    if (choice) {
      assigned[i] = choice.id
      free.delete(choice.id)
    }
  }
  const remaining = free.values()
  for (let i = 0; i < people.length; i++) assigned[i] ??= remaining.next().value
  return people.map((p, i) => {
    const station = assigned[i]
    check(station, 'Choose a larger plan or remove an employee.')
    const boss = managers[i]
    const reportsTo = boss === undefined ? undefined : assigned[boss]
    return { ...p, roles: [...p.roles], station, reportsTo }
  })
}

export function exportCompanyTemplate(c: Company): string {
  const staff = roster(c).filter((e) => e.kind === 'ai')
  check(staff.reduce((total, e) => total + (e.avatar?.length ?? 0), 0) <= templateByteLimit, sizeError)
  const models = new Set(staff.map((e) => e.model).filter((m) => m !== offline))
  const hint = models.size === 1 ? [...models][0].match(/^([^@]+)@[a-f0-9]{64}$/)?.[1] : undefined
  const desks = new Map(staff.map((e) => [e.id, e.station]))
  const lead = ceo(c).id
  const people = staff.map((employee) => {
    const { id, name, roles, charter, personality, color, avatar } = employee
    const ordinary = roles.filter((role) => role.toUpperCase() !== 'CEO')
    return {
      name,
      roles: ordinary.length ? ordinary : ['Advisor'],
      rank: assignedRank(c, employee),
      charter,
      personality,
      color,
      avatar,
      station: desks.get(id),
      reportsTo: c.reporting?.[id] === lead ? undefined : desks.get(c.reporting?.[id] ?? ''),
      objective: c.teamBriefs?.[id],
    }
  })
  const value = validate({
    format: 'agent-office-template',
    version: 1,
    name: c.name,
    handbook: c.handbook,
    purpose: c.purpose,
    positions: c.positions,
    zone: c.zone,
    modelHint: modelName.safeParse(hint).success ? hint : undefined,
    people,
  })
  const text = JSON.stringify(value, null, 2)
  check(utf8.encode(text).length <= templateByteLimit, sizeError)
  return text
}

export function importCompanyTemplate(text: string) {
  check(
    typeof text === 'string' &&
      text.length <= templateByteLimit &&
      utf8.encode(text).length <= templateByteLimit,
    sizeError,
  )
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw Error(formatError)
  }
  const { name, purpose, positions, zone, modelHint, people, handbook } = validate(data)
  return {
    name,
    purpose,
    positions,
    zone,
    modelHint,
    handbook,
    people: planTemplatePeople(
      people.map((p) => ({ ...p, model: offline })),
      positions,
    ),
    notes: [
      'You start as CEO. Staff with only the CEO role become Advisor.',
      'Choose a model again. Work and permissions stay with the original company.',
    ],
  }
}
export type CompanyTemplate = ReturnType<typeof importCompanyTemplate>
