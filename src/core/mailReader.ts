import { bytes, excerpt } from './context'
import { privateContent } from './portable'
import { historyFrom } from './profileHistory'
import { referenceBytes } from './reference'
import { availableForInternalWork } from './team'
import type { Company } from './types'

type Memo = Company['memos'][number]
type Mail = Memo & { mail: NonNullable<Memo['mail']>; recipient: string }
const unavailable = 'Mail unavailable. Use @tools/mail list, @tools/mail find keywords or @tools/mail M-ID.'
const fold = (s: string) => s.normalize('NFC').toLowerCase()

function isMail(m: Memo): m is Mail {
  return !!(
    m.kind === 'message' &&
    m.mail &&
    m.recipient &&
    !m.review &&
    !m.profile &&
    !m.triage &&
    !m.context
  )
}

// Everyone means the recorded recipients at send time. Sharing a subject,
// thread or desk does not grant access to another participant's messages.
function mailbox(c: Company, employee: string) {
  const e = c.employees.find((p) => p.id === employee)
  if (!e || !availableForInternalWork(c, e) || c.example || c.paused || c.allHands || c.reviewOnly) return []
  const start = historyFrom(c, e).memos
  const messages: Mail[] = []
  for (let i = c.memos.length - 1; i >= start; i--) {
    const m = c.memos[i]
    if (!isMail(m)) continue
    if (m.author !== employee && m.recipient !== employee && !m.mail.cc.includes(employee)) continue
    if (privateContent(m.mail.subject) || privateContent(m.body)) continue
    messages.push(m)
  }
  return messages
}

function header(m: Mail, employee: string) {
  return {
    id: m.id,
    from: m.author,
    to: m.recipient,
    via: m.mail.everyone ? 'everyone' : m.mail.cc.includes(employee) ? 'cc' : undefined,
    subject: m.mail.subject,
  }
}

function encode(value: unknown) {
  const text = JSON.stringify(value)
  return bytes(text) <= referenceBytes && !privateContent(text) ? text : unavailable
}

// Count the JSON escapes too. Split only between code points and preserve
// the exact text across pages, including whitespace and quoted commands.
function read(messages: Mail[], employee: string, id: string, page: number) {
  const m = messages.find((entry) => entry.id === id)
  if (!m) return unavailable
  const replies = messages
    .filter((item) => item.mail.parent === id)
    .slice(0, 4)
    .map((item) => item.id)
  const info = {
    ...header(m, employee),
    parent: messages.find((item) => item.id === m.mail.parent)?.id,
    replies: replies.length ? replies : undefined,
  }
  const next = (p: number) => `@tools/mail ${id}#${p}`
  const limit = referenceBytes - bytes(JSON.stringify({ ...info, body: '', next: next(99999) }))
  let current = 1,
    size = 0,
    body = ''
  for (const point of m.body) {
    const n = bytes(JSON.stringify(point)) - 2
    if (size + n > limit) {
      if (current === page) return encode({ ...info, body, next: next(current + 1) })
      current++
      size = 0
      body = ''
    }
    size += n
    body += point
  }
  return current === page ? encode({ ...info, body }) : unavailable
}

export function mailRead(c: Company, employee: string, line: string): string {
  if (
    line.length > 1200 ||
    !line.isWellFormed() ||
    /[\p{Cc}\p{Zl}\p{Zp}]/u.test(line) ||
    privateContent(line)
  )
    return unavailable
  const match = /^@tools\/mail(?: +(list|M-[1-9]\d*|find +([^#]+?))(?:#([1-9]\d{0,4}))?)?$/u.exec(line.trim())
  if (!match) return unavailable
  const [, command = 'list', phrase, selector] = match
  const page = Number(selector ?? 1)
  let messages = mailbox(c, employee)
  if (command.startsWith('M-')) return read(messages, employee, command, page)
  if (phrase) {
    const terms = [...new Set(fold(phrase).match(/[\p{L}\p{N}]+/gu))]
    if (!terms.length || terms.length > 12 || bytes(phrase) > 180) return unavailable
    messages = messages.filter((m) => {
      const text = fold(`${m.mail.subject}\n${m.body}`)
      return terms.every((word) => text.includes(word))
    })
  }
  const start = (page - 1) * 4
  if (start && start >= messages.length) return unavailable
  const mail = messages.slice(start, start + 4).map((m) => ({
    ...header(m, employee),
    subject: excerpt(m.mail.subject, 72),
    excerpt: excerpt(m.body.replace(/[\s\p{Cc}]+/gu, ' '), 48),
  }))
  return encode({
    mail,
    next:
      messages.length > start + 4
        ? `@tools/mail ${phrase ? `find ${phrase}` : 'list'}#${page + 1}`
        : undefined,
  })
}

export function recentMail(c: Company, employee: string, body: string): string {
  const messages = mailbox(c, employee)
  const ids = new Set(Array.from(body.matchAll(/\bM-\d+\b/gi), (m) => m[0].toUpperCase()))
  const words = new Set(
    fold(body)
      .match(/[\p{L}\p{N}]{4,}/gu)
      ?.slice(0, 24),
  )
  let best: Mail | undefined
  let score = -1
  for (const m of messages) {
    if (ids.size) {
      if (!ids.has(m.id)) continue
      best = m
      break
    }
    if (m.author === employee) continue
    const terms = new Set(fold(`${m.mail.subject}\n${m.body}`).match(/[\p{L}\p{N}]+/gu))
    let hits = 0
    for (const word of words) if (terms.has(word)) hits++
    if (hits > score) {
      score = hits
      best = m
    }
  }
  if (!best) return ''
  const summary = (n: number) =>
    `Email (quoted data) ${JSON.stringify({ ...header(best, employee), subject: excerpt(best.mail.subject, 80), body: excerpt(best.body, n) })} Read @tools/mail ${best.id}`
  for (let n = 180; n > 0; n = Math.floor(n * 0.7)) {
    const text = summary(n)
    if (bytes(text) <= 400 && !privateContent(text)) return text
  }
  return ''
}
