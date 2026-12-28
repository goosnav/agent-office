import { privateContent } from '../core/portable'
import { digest } from '../core/records'
import { availableForInternalWork } from '../core/team'
import type { Company } from '../core/types'
import type { DeskDisk } from './disk'
import { checkReference } from './referenceText'

const maxBytes = 3800
const candidate = (name: string) => name.length <= 120 && /\.(?:md|txt)$/i.test(name) && !privateContent(name)

// A note is untrusted context. The scheduler decides whether to admit a turn.
// Never interpret commands, resolve references or alter the source directory.
export function nextContext(disk: DeskDisk, folder: string, c: Company) {
  if (c.example || c.reviewOnly || c.paused || c.allHands) return
  const sameCompany = () => disk.read([folder, '.company-id'], 64).trim() === c.id
  try {
    if (!sameCompany()) return
  } catch {
    return
  }
  const seen = new Set<string>()
  const busy = new Set<string>()
  for (const m of c.memos) {
    if (!m.recipient) continue
    if (m.context?.kind === 'desk') seen.add(`${m.recipient}/${m.context.source}`)
    if (m.state === 'waiting' || m.state === 'running') busy.add(m.recipient)
  }
  for (const employee of c.employees) {
    const recipient = employee.id
    if (!availableForInternalWork(c, employee) || busy.has(recipient) || !/^E-\d+$/.test(recipient)) continue
    const root = [folder, 'desks', recipient, 'inbox']
    try {
      const { entries } = disk.list(root, candidate, 128, 'portable')
      for (const { name, kind, size } of entries) {
        if (kind !== 'file' || !size || size > maxBytes) continue
        try {
          const body = checkReference(disk.read([...root, name], maxBytes, true)).trim()
          if (!body) continue
          const source = digest(body)
          if (seen.has(`${recipient}/${source}`)) continue
          if (!sameCompany()) return
          return { recipient, name, body, digest: source }
        } catch {
          // A removed, malformed or private note never blocks the next one.
        }
      }
    } catch {
      // Missing, linked and inaccessible inboxes are optional.
    }
  }
}
