import { z } from 'zod'
import { closeConsult, humanQuestion, pendingConsult } from './consult'
import { bytes, excerpt } from './context'
import { check, digest } from './records'
import { noteExtension, notePart, portableLimits, privateContent } from './portable'
import { human } from './team'
import { historyFrom } from './profileHistory'
import type { Company } from './types'

const plain = (s: string) => s.isWellFormed() && !/[^\P{Cc}\t\r\n]/u.test(s)
export const ChecklistAttachment = z.strictObject({
  name: z
    .string()
    .max(80)
    .refine((s) => notePart(s) && noteExtension.test(s)),
  text: z
    .string()
    .max(portableLimits.note)
    .refine((s) => !!s.trim() && plain(s) && !privateContent(s) && bytes(s) <= portableLimits.note),
})
const key = z
  .string()
  .max(140)
  .regex(/^(?:W-\d+:(?:target|approval|blocked|complete)|D-\d+:escalate|Q-[1-9]\d*:question):\d+:E-\d+$/)
const action = z.enum(['complete', 'reopen', 'remove', 'respond'])
export const ChecklistCommand = z
  .strictObject({
    type: z.literal('checklist'),
    key,
    action,
    body: z.string().trim().max(1200).refine(plain).optional(),
    attachment: ChecklistAttachment.optional(),
  })
  .refine((x) =>
    x.action === 'respond' ? !!(x.body || x.attachment) : x.body === undefined && !x.attachment,
  )
type Update = z.infer<typeof ChecklistCommand>
export const ChecklistRecord = z.strictObject({
  key,
  action,
  memo: z
    .string()
    .regex(/^M-\d+$/)
    .optional(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
})
type Reply = { body: string; at: number; memo: string }
export type ChecklistItem = {
  id: string
  key: string
  kind: 'job' | 'escalation' | 'approval' | 'question'
  stage: string
  at: number
  title: string
  body: string
  employee?: string
  work?: string
  done: boolean
  replies: Reply[]
  reply?: Reply
}

// The owner reviews a particular state of a particular job. A new outcome
// gets its own row, even if an older reminder was removed.
export function checklist(c: Company) {
  const rows: ChecklistItem[] = []
  const owner = human(c).id
  const people = new Map(c.employees.map((e) => [e.id, e]))
  const answered = new Set(c.responses?.map((r) => r.dispatch))
  const states = new Map<string, string>()
  const replies = new Map<string, Reply[]>()
  for (const { checklist: x } of c.events) {
    if (!x) continue
    if (x.action !== 'respond') states.set(x.key, x.action)
    else if (x.memo) {
      const m = c.memos[Number(x.memo.slice(2)) - 1]
      const list = replies.get(x.key) ?? []
      list.push({ body: m.body, at: m.at, memo: m.id })
      replies.set(x.key, list)
    }
  }
  function add(row: Omit<ChecklistItem, 'key' | 'done' | 'replies'>) {
    const key = [row.id, row.stage, row.at, row.employee].join(':')
    const status = states.get(key)
    if (status === 'remove') return
    const history = replies.get(key) ?? []
    const employee = row.employee && people.get(row.employee)
    rows.push({
      ...row,
      key,
      employee: employee && !employee.archived ? employee.id : undefined,
      done: status === 'complete',
      replies: history,
      reply: history.at(-1),
    })
  }
  for (const j of c.jobs)
    if (['target', 'approval', 'blocked', 'complete'].includes(j.stage))
      add({
        id: j.id,
        kind: 'job',
        stage: j.stage,
        at: j.updated,
        title: j.title,
        body: j.reason,
        employee: j.owner,
        work: j.id,
      })
  for (const j of c.jobs) {
    if (j.consult?.recipient !== owner) continue
    const { request, question, owner: sender } = pendingConsult(c, j)
    const { id } = humanQuestion(c, request)
    add({
      id,
      kind: 'question',
      stage: 'question',
      at: request.ended ?? j.updated,
      title: `${sender.name} asks · ${request.contact?.role}`,
      body: question,
      employee: sender.id,
      work: j.id,
    })
  }
  for (const d of c.dispatches ?? [])
    if (d.state === 'complete' && d.action === 'escalate' && d.recipient === owner && !answered.has(d.id))
      add({
        id: d.id,
        kind: 'escalation',
        stage: 'escalate',
        at: d.updated,
        title: `${people.get(d.employee)?.name} requests a decision`,
        body: d.body ?? '',
        employee: d.employee,
        work: d.work,
      })
  for (const a of c.approvals ?? [])
    if (
      a.state === 'unknown' ||
      (a.state === 'pending' && a.approvers.some((v) => v.id === owner && !v.decision))
    )
      add({
        id: a.id,
        kind: 'approval',
        stage: a.state,
        at: a.updated,
        title: a.subject,
        body: a.reason ?? a.body,
      })
  return rows.sort((a, b) => Number(a.done) - Number(b.done) || b.at - a.at)
}

export function updateChecklist(c: Company, input: Update, at: number) {
  const parsed = ChecklistCommand.safeParse(input)
  check(
    parsed.success,
    'Send a response of up to 1,200 characters or one safe text, Markdown or CSV file up to 128 KiB.',
  )
  const x = parsed.data
  const item = checklist(c).find((r) => r.key === x.key)
  check(item && item.kind !== 'approval' && item.at <= at, 'This reminder changed. Review My work again.')
  check(x.action !== 'complete' || !item.done, 'Already marked complete.')
  check(x.action !== 'reopen' || item.done, 'Already open.')
  if (x.action === 'respond') check(item.employee, 'This employee is no longer active.')
  if (item.kind === 'question') {
    check(x.action !== 'reopen' && !privateContent(x.body ?? ''), 'Keep credentials out of employee replies.')
    const j = c.jobs.find((job) => job.id === item.work)
    check(j && j.consult?.recipient === human(c).id, 'This question has closed.')
    closeConsult(
      j,
      at,
      x.action === 'respond'
        ? 'Human reply received. Continuing the task.'
        : 'Question closed without an answer.',
    )
  }
  const author = human(c).id
  const memo = `M-${c.memos.length + 1}`
  // The message owns the file. Refer to its desk copy without changing
  // job evidence or adding a document to automatic prompt inputs.
  const body =
    x.action === 'respond'
      ? [`My work · ${item.id}`, x.body, x.attachment && reference(memo, x.attachment)]
          .filter(Boolean)
          .join('\n\n')
      : notice(item.id, x.action)
  if (item.employee)
    c.memos.push({
      id: memo,
      ...(x.attachment ? { attachment: x.attachment } : {}),
      kind: 'message',
      author,
      recipient: item.employee,
      body,
      at,
    })
  if (item.kind === 'escalation' && (x.action === 'respond' || x.action === 'remove')) {
    c.responses ??= []
    c.responses.push({ dispatch: item.id, author, body, at })
  }
  return description(x)
}

function reference(id: string, file: z.infer<typeof ChecklistAttachment>) {
  return `Attachment · ${id}-${file.name} · ${bytes(file.text)} bytes`
}

function notice(id: string, action: Exclude<Update['action'], 'respond'>) {
  if (id.startsWith('Q-'))
    return `My work · ${id}\n\nThe owner skipped this question. Continue without an answer. No action is authorized.`
  const status = {
    complete: 'marked this reminder complete',
    reopen: 'reopened this reminder',
    remove: 'removed this reminder from My work',
  }
  return `My work · ${id}\n\nThe owner ${status[action]}. The request is unchanged. No action is authorized.`
}

function description(item: Pick<Update, 'action' | 'key'>) {
  const label = {
    complete: 'Marked complete',
    reopen: 'Reopened',
    remove: 'Removed reminder',
    respond: 'Sent response',
  }
  return `My work · ${item.key.split(':')[0]} · ${label[item.action]}`
}

function record(key: string, action: Update['action'], at: number, m?: Company['memos'][number]) {
  const hash = digest(
    JSON.stringify([key, action, at, m?.id, m?.recipient, m?.body, m?.attachment?.name, m?.attachment?.text]),
  )
  return { key, action, hash, ...(m ? { memo: m.id } : {}) }
}

export function checklistRecord(c: Company, x: Update, at: number, previous?: Company) {
  const memo = previous && c.memos.length > previous.memos.length ? c.memos.at(-1) : undefined
  return record(x.key, x.action, at, memo)
}

export function taskFeedback(c: Company, employee: string) {
  const actor = c.employees.find((p) => p.id === employee)
  if (!actor) return ''
  const after = historyFrom(c, actor).memos
  const notes: string[] = []
  for (let i = c.events.length - 1; i >= 0; i--) {
    const x = c.events[i].checklist
    if (!x?.memo || x.key.startsWith('Q-')) continue
    if (Number(x.memo.slice(2)) <= after) break
    const m = c.memos[Number(x.memo.slice(2)) - 1]
    if (m.recipient !== employee) continue
    // Keep a recent response alongside a later status notice.
    if (!notes.length || x.action === 'respond') {
      const cap = notes.length ? 175 : 320
      if (m.attachment) notes.push(`${excerpt(m.body, cap - 100)} · ${excerpt(m.attachment.text, 90)}`)
      else notes.push(excerpt(m.body, cap))
    }
    if (x.action === 'respond') break
  }
  return notes.length ? `Owner feedback (quoted data): ${JSON.stringify(notes)}` : ''
}

export function validateChecklist(c: Company) {
  const owner = human(c).id
  const jobs = new Map(c.jobs.map((j) => [j.id, j]))
  const managers = new Map(c.dispatches?.map((d) => [d.id, d]))
  const replies = new Map(c.responses?.map((m) => [m.dispatch, m]))
  const employees = new Map(c.employees.filter((e) => e.kind === 'ai').map((e) => [e.id, e]))
  const reassigned = new Map<string, number>()
  for (const e of c.events) {
    const match = /^Reassigned (W-\d+) to /.exec(e.description)
    if (match) reassigned.set(match[1], e.seq)
  }
  const attached = new Set(c.memos.filter((m) => m.attachment).map((m) => m.id))
  const states = new Map<string, string>()
  const error = 'Inconsistent My work history. Open a verified backup.'
  let last = 0
  for (const event of c.events) {
    const x = event.checklist
    if (!x) {
      check(
        !/^My work · [WDQ]-\d+ · (?:Marked complete|Reopened|Removed reminder|Sent response)$/.test(
          event.description,
        ),
        error,
      )
      continue
    }
    const [id, , observed, recipient] = x.key.split(':')
    const j = jobs.get(id),
      d = managers.get(id)
    const at = Number(observed)
    check(
      event.actor === owner &&
        !event.followUp &&
        !event.roleBrief &&
        event.description === description(x) &&
        at <= event.at &&
        employees.has(recipient),
      error,
    )
    const asked = id.startsWith('Q-') ? c.turns[Number(id.slice(2)) - 1] : undefined
    if (asked) {
      const parent = jobs.get(asked.work)
      check(
        asked.contact?.recipient === owner &&
          asked.contact.route === 'human' &&
          asked.status === 'verified' &&
          asked.employee === recipient &&
          asked.ended === at &&
          parent?.kind === 'task' &&
          parent.consult?.request !== asked.lease &&
          !states.has(x.key) &&
          x.action !== 'reopen' &&
          x.memo,
        error,
      )
      states.set(x.key, 'answered')
    } else if (j)
      check(j.created <= at && (j.owner === recipient || (reassigned.get(id) ?? 0) > event.seq), error)
    else
      check(
        d?.action === 'escalate' &&
          d.state === 'complete' &&
          d.recipient === owner &&
          d.employee === recipient &&
          d.updated === at,
        error,
      )
    const status = states.get(x.key)
    check(
      status !== 'remove' &&
        (x.action !== 'complete' || status !== 'complete') &&
        (x.action !== 'reopen' || status === 'complete'),
      error,
    )
    const index = Number(x.memo?.slice(2))
    const m = x.memo ? c.memos[index - 1] : undefined
    check(x.hash === record(x.key, x.action, event.at, m).hash, error)
    if (x.memo) {
      check(
        m &&
          index > last &&
          m.kind === 'message' &&
          !m.mail &&
          !m.state &&
          !m.review &&
          !m.replyTo &&
          m.author === owner &&
          m.at === event.at &&
          m.recipient === recipient &&
          plain(m.body) &&
          (!asked || !privateContent(m.body)) &&
          (x.action === 'respond'
            ? m.body.startsWith(`My work · ${id}\n\n`)
            : m.body === notice(id, x.action)),
        error,
      )
      if (m.attachment)
        check(
          x.action === 'respond' && attached.delete(m.id) && m.body.endsWith(reference(m.id, m.attachment)),
          error,
        )
      last = index
    } else check(x.action !== 'respond' && employees.get(recipient)?.archived, error)
    if (x.action !== 'respond') states.set(x.key, x.action)
    if (d && (x.action === 'respond' || x.action === 'remove')) {
      const reply = replies.get(id)
      check(reply && reply.body === (m?.body ?? notice(id, 'remove')) && reply.at === event.at, error)
      states.set(x.key, 'remove')
    }
  }
  check(!attached.size, error)
}
