import { localBinding } from './planWait'
import { isHosted, isPlan } from './source'
import type { Company } from './types'

type Message = Company['memos'][number]

export function localMeetingAssessment(m?: Message) {
  return m?.context?.kind === 'meeting' && !!m.model && localBinding(m.model)
}

// A local participant may need to process several speakers' remarks on CPU.
// This extends only the private assessment, with no retries or extra tokens.
export function replyTimeoutMs(m: Message) {
  return localMeetingAssessment(m) ? 180_000 : 90_000
}

export const bytes = (s: string) => new TextEncoder().encode(s).length
export function excerpt(s: string, n: number) {
  if (n <= 0) return ''
  const b = new TextEncoder().encode(s)
  return b.length <= n
    ? s
    : n < 4
      ? ''
      : `${new TextDecoder().decode(b.subarray(0, n - 3), { stream: true })}…`
}

// Select the small Ollama window before reserving usage. Expand for a long message
// or an explicit reference, never for optional history or an oversized desk.
export function chatWindow(m?: Message) {
  if (
    !m?.model ||
    m.profile ||
    m.review ||
    m.mail ||
    m.triage ||
    m.context ||
    isHosted(m.model) ||
    isPlan(m.model)
  )
    return
  if (m.reads) return { context: 8192, output: 320 }
  const length = bytes(m.body)
  return { context: length > 2300 ? 6144 : length > 600 || /@\w|@"/.test(m.body) ? 4096 : 2048, output: 320 }
}
