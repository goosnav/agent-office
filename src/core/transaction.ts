import { usageSummary } from './usage'
import { commit } from './company'
import { check, digest } from './records'
import type { StockRead } from './stockFlow'
import { ceo, human } from './team'
import type { Company, Envelope } from './types'

export type Receipt = { binding: string; revision: number }
export const revisionConflict = 'Another view or a worker updated the company. Review the changes and retry.'
const denied = 'This request cannot be replayed. Check the original company, command and access.'

// The authenticated local client acts for the company's single human account.
// A leadership handoff cannot transfer the owner's emergency or account controls.
function binding(c: Company, input: Envelope) {
  const actor = human(c)
  const cmd = input.command
  check(c.id === input.company && !actor.archived && c.reviewOnly === (cmd.type === 'restore'), denied)
  const admin =
    [
      'create',
      'example',
      'restore',
      'importCompany',
      'rename',
      'bind',
      'background',
      'play',
      'initiative',
      'shopify',
      'budget',
      'transfer',
      'supervision',
    ].includes(cmd.type) ||
    (cmd.type === 'pause' && (!cmd.id || cmd.id === actor.id)) ||
    (cmd.type === 'edit' && cmd.id === actor.id)
  const authority = admin
    ? 'account'
    : {
        chair: ceo(c).id,
        roles: actor.roles,
        revision: actor.revision,
        paused: actor.paused,
      }
  // Payload maps are unordered. Preserve list order, exact text and the
  // original expected revision. Earlier unscoped digests cannot prove access.
  const payload = JSON.stringify({ actor: actor.id, authority, input }, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, value[k]]),
        )
      : value,
  )
  return `v2:${digest(payload)}`
}

export function transact(
  old: Company | undefined,
  prior: Receipt | undefined,
  input: Envelope,
  at: number,
  attachments = '',
  read?: StockRead,
  retryAccessChanged = false,
) {
  const { command, company, expected, request } = input
  if (prior) {
    const event = old?.events[prior.revision - 1]
    check(
      old &&
        event &&
        event.seq === prior.revision &&
        event.request === request &&
        event.actor === human(old).id &&
        prior.binding === binding(old, input),
      denied,
    )
    return { snapshot: old, receipt: { binding: prior.binding, revision: prior.revision }, replay: true }
  }
  check(!old?.events.some((ev) => ev.request === request), denied)
  check((old?.revision ?? 0) === expected, revisionConflict)
  // Preserve the original request binding for retries. Both writer and
  // reviewer see exactly the same excerpt even if the working tree changes.
  const work =
    command.type === 'write' && attachments
      ? { ...command, brief: `${command.brief}\n\n${attachments}` }
      : command
  const snapshot = commit(old, company, work, at, request, read, retryAccessChanged)
  const receipt = { binding: binding(old ?? snapshot, input), revision: snapshot.revision }
  return { snapshot, receipt, replay: false }
}
export function summary(c: Company) {
  return {
    id: c.id,
    name: c.name,
    revision: c.revision,
    example: c.example,
    reviewOnly: c.reviewOnly,
    paused: c.paused,
    background: c.background,
    usage: usageSummary(c),
  }
}
export type Summary = ReturnType<typeof summary> & { folder?: string }
