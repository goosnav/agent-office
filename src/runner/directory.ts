import { questionSlot, roleAt, sameChannel } from '../core/coverage'
import { bytes, excerpt } from '../core/context'
import { supervisor } from '../core/organization'
import { availableForInternalWork, directory, person } from '../core/team'
import type { Company, Employee } from '../core/types'

// An observation is a point-in-time lookup. It never assigns work or grants
// access. Only public fields are projected, even for an exact ID match.
function entry(c: Company, e: Employee, caller: string, query: string) {
  const role = e.roles.find((r) => r.toLowerCase().includes(query)) ?? e.roles[0]
  const status =
    e.id === caller
      ? 'self'
      : e.paused
        ? 'paused'
        : e.kind === 'human'
          ? 'human'
          : availableForInternalWork(c, e)
            ? sameChannel(person(c, caller).model, e.model)
              ? 'active AI'
              : 'other connection'
            : 'no connected model'
  return {
    id: e.id,
    name: excerpt(e.name, 70),
    role: excerpt(role, 100),
    desk: e.station,
    reportsTo: supervisor(c, e.id) || undefined,
    status,
    coverage: roleAt(e, role),
    busy: status === 'active AI' && questionSlot(c, caller, e.id) ? true : undefined,
  }
}

export function directoryPage(c: Company, caller: string, input: string) {
  const request = input.trim()
  const prefix = /^#([1-9]\d?)(?:\s+|$)/.exec(request)
  const page = prefix ? Number(prefix[1]) : 1
  const query = request
    .slice(prefix?.[0].length ?? 0)
    .trim()
    .replace(/^"([^"]+)"$/, '$1')
    .toLowerCase()
  const matches = directory(c, query)
  const pages: ReturnType<typeof entry>[][] = [[]]
  let size = 0
  for (const e of matches) {
    const row = entry(c, e, caller, query)
    const cost = bytes(JSON.stringify(row)) + 1
    if (size + cost > 1640) {
      pages.push([])
      size = 0
    }
    pages[pages.length - 1].push(row)
    size += cost
  }
  // Leave room for the receipt and never split a row at the context cutoff.
  const rows = pages[page - 1] ?? []
  return JSON.stringify({
    revision: c.revision,
    matches: matches.length,
    page,
    pages: pages.length,
    reason: !matches.length ? 'No current employee matches.' : !rows.length ? 'No such page.' : undefined,
    rows,
  })
}
