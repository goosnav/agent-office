import { commit } from './company'
import { check, digest } from './inventory'
import type { Company, Envelope } from './types'

export type Receipt = { binding: string; revision: number }
export function transact(old: Company | undefined, prior: Receipt | undefined, input: Envelope, at: number) {
  const { command, company, expected, request } = input
  const binding = digest(JSON.stringify(input))
  if (prior) {
    check(old && binding === prior.binding, 'Request ID already used for a different command.')
    return { snapshot: old, receipt: prior, replay: true }
  }
  check(
    (old?.revision ?? 0) === expected,
    'Another view changed the company. Review the latest version and retry.',
  )
  const snapshot = commit(old, company, command, at, request)
  return { snapshot, receipt: { binding, revision: snapshot.revision }, replay: false }
}
export function summary(c: Company) {
  return {
    id: c.id,
    name: c.name,
    revision: c.revision,
    example: c.example,
    reviewOnly: c.reviewOnly,
    paused: c.paused,
  }
}
export type Summary = ReturnType<typeof summary>
