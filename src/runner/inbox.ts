import { digest } from '../core/records'
import { CommandSchema, type Company, type Envelope } from '../core/types'
import { checkReference } from './catalog'
import type { DeskDisk } from './disk'

// Only this dedicated, owner-controlled drop folder accepts work. A cloned
// repository, tool output, draft or memo can never submit another request.
const ticket = /^(E-\d+)(?:\+(E-\d+))? +(.{1,140}?)\.(task\.md|md|txt)$/iu
type Poll = { at: number; seen: Set<string>; closed: Set<string> }

export class Inbox {
  private polls = new Map<string, Poll>()
  due(id: string, now: number) {
    const last = this.polls.get(id)?.at
    return last === undefined || now < last || now - last >= 3000
  }
  poll(disk: DeskDisk, folder: string, c: Company, now: number, submit: (envelope: Envelope) => Company) {
    const previous = this.polls.get(c.id)
    const seen = new Set<string>()
    const closed = new Set<string>()
    this.polls.set(c.id, { at: now, seen, closed })
    const { entries, more } = disk.list([folder, 'inbox'], (name) => ticket.test(name))
    if (more)
      disk.seed(
        [folder, 'receipts', 'inbox-full.txt'],
        'The inbox scan reached its limit. Archive processed files outside inbox/.\n',
      )
    if (!entries.length) return
    const events = new Set(c.events.map((e) => e.request))
    let accepted: Company | undefined
    for (const entry of entries) {
      if (entry.kind !== 'file') continue
      const match = ticket.exec(entry.name)
      if (!match) continue
      const [, who, other, title, ext] = match
      const task = !other && ext.toLowerCase() === 'task.md'
      const owner = who.toUpperCase()
      let text: string
      try {
        text = disk.read([folder, 'inbox', entry.name], 16000).trim()
      } catch {
        continue
      }
      if (!text) continue
      const request = `inbox-${digest(JSON.stringify([c.id, entry.name, text]))}`
      seen.add(request)
      if (previous?.closed.has(request)) {
        closed.add(request)
        continue
      }
      // Two identical reads avoid treating a partially saved file as a command.
      if (!previous?.seen.has(request) || accepted) continue
      const target = [folder, 'receipts', `${request}.txt`]
      const receipt = (result: string) => {
        disk.seed(target, `${entry.name}\n${result}\n`)
        closed.add(request)
      }
      if (events.has(request)) {
        receipt('Already accepted. See the company activity and desk folders.')
        continue
      }
      // A rejected item must not come back to life on a later restart.
      try {
        if (disk.read(target, 2048).startsWith(`${entry.name}\nRejected`)) {
          closed.add(request)
          continue
        }
      } catch {
        /* No prior receipt. */
      }
      if (
        !other &&
        !task &&
        c.memos.some(
          (m) =>
            !m.profile &&
            !m.triage &&
            !m.context &&
            m.recipient === owner &&
            (m.state === 'waiting' || m.state === 'running'),
        )
      )
        continue
      const parsed = CommandSchema.safeParse(
        other
          ? { type: 'write', owner, reviewer: other.toUpperCase(), title, brief: text }
          : task
            ? { type: 'task', owner, brief: text }
            : { type: 'ask', recipient: owner, body: text },
      )
      if (!parsed.success) {
        receipt('Rejected. Use 1–1,200 characters for questions or 1–4,000 for assignments.')
        continue
      }
      try {
        checkReference(text)
        accepted = submit({ company: c.id, request, expected: c.revision, command: parsed.data })
      } catch (err) {
        receipt(
          `Rejected. ${err instanceof Error && !('code' in err) ? err.message.slice(0, 400) : 'Could not submit the request.'}`,
        )
        continue
      }
      receipt(`Accepted · ${other || task ? accepted.jobs.at(-1)?.id : accepted.memos.at(-1)?.id} · ${owner}`)
    }
    return accepted
  }
}
