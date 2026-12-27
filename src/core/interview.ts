import { check } from './inventory'
import type { Company } from './types'

import instructions from '../prompts/interview.json'

// Validate the envelope, not the terminology or management method inside it.
export const interviewFields = { body: { type: 'string' }, report: { type: 'string' } }
export function interviewRequest(question: string) {
  return [`Your manager asks: ${question}`, ...instructions, 'Return JSON. A report may be empty.'].join('\n')
}
export function readInterview(raw: string): { body: string; report?: string } {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Expected an interview response.')
  }
  check(
    typeof data?.body === 'string' &&
      data.body.trim() &&
      data.body.length <= 2000 &&
      /\p{L}/u.test(data.body) &&
      !data.body.includes('\0'),
    'The employee did not supply a usable answer.',
  )
  const report =
    typeof data.report === 'string' && data.report.length <= 2000 && !data.report.includes('\0')
      ? data.report.trim()
      : ''
  return { body: data.body.trim(), ...(report ? { report } : {}) }
}

export function interviewBrief(raw: string) {
  const { body, report } = readInterview(raw)
  return [body.slice(0, 260), report?.slice(0, 260)].filter(Boolean).join(' ')
}

export function interviews(c: Company, employee?: string) {
  const replies = new Map((c.dispatches ?? []).map((d) => [d.id, d]))
  return c.turns
    .flatMap((t) => {
      if (
        !t.work.startsWith('D-') ||
        !t.response ||
        t.status !== 'verified' ||
        t.interrupted ||
        t.ended === undefined
      )
        return []
      const d = replies.get(t.work)
      if (
        d?.kind !== 'interview' ||
        d.state !== 'complete' ||
        d.employee !== t.employee ||
        (employee && employee !== d.employee)
      )
        return []
      const parent = d.parent ? replies.get(d.parent) : undefined
      if (
        parent?.action !== 'interview' ||
        parent.recipient !== t.employee ||
        parent.work !== d.work ||
        !parent.body
      )
        return []
      const answer = readInterview(t.response)
      if (d.body !== answer.body) return []
      return [
        {
          id: d.id,
          work: d.work,
          employee: t.employee,
          at: t.ended,
          manager: parent.employee,
          question: parent.body,
          answer,
        },
      ]
    })
    .reverse()
}
