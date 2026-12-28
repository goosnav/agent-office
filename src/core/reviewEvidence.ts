import { z } from 'zod'
import { bytes } from './context'
import type { Dispatch } from './managementTypes'
import { privateContent } from './portable'
import { check, digest, file } from './records'
import type { Artifact, Company, Job } from './types'

type Turn = Company['turns'][number]
export const inspectionLimit = 3
const pageBytes = 960
const stride = pageBytes - 160
const selector = z.strictObject({
  action: z.literal('inspect'),
  recipient: z.string().trim(),
  body: z.string().trim(),
  observation: z.string().trim().max(600).optional(),
})

// Only the evidence already attached to this particular completed review.
// No filesystem, roster expansion, mutable desk copy or previous revision.
export function readableEvidence(d: Dispatch, j: Job) {
  return j.kind === 'task' && j.stage === 'complete' && d.stage === 'complete' && d.kind !== 'interview'
}

export function inspectionDigest(t: Turn) {
  return digest(
    JSON.stringify([
      t.work,
      t.lease,
      t.employee,
      t.model,
      t.started,
      t.ended,
      t.input,
      t.output,
      t.hold?.at,
      t.hold?.tokens,
      t.hold?.protected,
      t.contextDigest,
      t.response,
      t.observation,
    ]),
  )
}

function request(d: Dispatch, output: string) {
  if (d.kind === 'judgment') {
    let value: unknown
    try {
      value = JSON.parse(output)
    } catch {
      return // Let the normal decision validator report an invalid answer.
    }
    if (!value || typeof value !== 'object' || !('action' in value) || value.action !== 'inspect') return
    const read = selector.safeParse(value)
    check(read.success, 'Use an evidence ID and page or search phrase.')
    return read.data
  }
  if (d.kind !== 'analysis' || !/^@tools\/evidence\b/i.test(output.trim())) return
  const match = /^@tools\/evidence +(F-\d+) +(.+)$/u.exec(output.trim())
  check(match, 'Use one evidence request on its own line.')
  return { recipient: match[1], body: match[2].trim() }
}

// Page numbers refer to fixed UTF-8 offsets. Overlap protects values at
// boundaries. For a search, center the excerpt on the first literal match.
function passage(text: string, query: string) {
  const data = new TextEncoder().encode(text)
  const pages = 1 + Math.ceil(Math.max(0, data.length - pageBytes) / stride)
  const end = Math.max(0, data.length - pageBytes)
  const phrase = /^find +(.+)$/iu.exec(query)?.[1]
  let offset: number
  if (phrase) {
    const hit = new RegExp(RegExp.escape(phrase), 'iu').exec(text)
    if (!hit) return { pages, matched: false }
    offset = Math.max(0, Math.min(end, bytes(text.slice(0, hit.index)) - 320))
  } else {
    const page =
      query.toLowerCase() === 'last' ? pages : Number(/^(?:page +)?([1-9]\d{0,4})$/i.exec(query)?.[1])
    check(page <= pages, 'Choose a valid page, last or find followed by a phrase.')
    offset = Math.min(end, (page - 1) * stride)
  }
  while ((data[offset] & 0xc0) === 0x80) offset++
  const excerpt = new TextDecoder('utf-8', { ignoreBOM: true }).decode(
    data.subarray(offset, offset + pageBytes),
    { stream: true },
  )
  return { pages, offset, text: excerpt }
}

// Recompute from verified bytes at delivery and on restore. A provider
// supplies a selector only. It can never supply the result of the read.
export function inspection(c: Company, d: Dispatch, output: string) {
  const read = request(d, output)
  if (!read) return
  const j = c.jobs.find((job) => job.id === d.work)
  const { recipient: id, body: query } = read
  check(
    j && readableEvidence(d, j) && d.evidence.includes(id),
    'Choose evidence attached to this task review.',
  )
  check(
    bytes(query) <= 160 && query.isWellFormed() && !/\p{Cc}/u.test(query) && !privateContent(output),
    'Use a short, non-sensitive evidence request.',
  )
  const record = file(c, id)
  check(record.work === j.id, 'Choose evidence attached to this task review.')
  return evidencePage(record, query)
}

// Call only after verifying the record and the reader's authority.
export function evidencePage(record: Artifact, query: string) {
  check(
    record.body.isWellFormed() && !/[^\P{Cc}\t\n\r]/u.test(record.body) && !privateContent(record.body),
    'The record cannot be used as review evidence.',
  )
  const result = JSON.stringify({
    id: record.id,
    file: record.taskFile ?? record.name,
    query,
    ...passage(record.body, query),
  })
  check(!privateContent(result) && bytes(result) <= 2400, 'This excerpt cannot be shared.')
  return result
}
