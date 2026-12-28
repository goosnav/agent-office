import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { check } from '../core/records'

// The app server sees no company input. Ask only for native account and
// allowance metadata. Never fetch a token, purchase credits or reset limits.
export function readAccount(child: ChildProcessWithoutNullStreams, abort: () => void) {
  let next = 1
  const send = (method: string, params: object, id?: number) =>
    child.stdin.write(`${JSON.stringify({ method, id, params })}\n`)
  const lines = createInterface({ input: child.stdout })
  lines.on('line', (line) => {
    try {
      const msg = JSON.parse(line)
      if (msg.id === undefined && typeof msg.method === 'string' && !msg.error) return
      if (msg.id !== next || msg.method !== undefined || msg.error || !msg.result) return abort()
      if (next === 1) {
        send('initialized', {})
        send('account/read', { refreshToken: false }, ++next)
      } else if (next === 2) {
        if (msg.result.account?.type !== 'chatgpt') return abort()
        send('account/rateLimits/read', {}, ++next)
      } else child.stdin.end()
    } catch {
      abort()
    }
  })
  send('initialize', { clientInfo: { name: 'agent_office', version: '0.1.0' } }, next)
}

const percent = z.number().min(0)
const window = z.object({
  usedPercent: percent,
  windowDurationMins: z.int().positive().nullish(),
  resetsAt: z.unknown().optional(),
})
const usage = z.object({
  // Newer clients explicitly report null for unavailable permission. Older
  // clients omitted this field and only supplied the windows.
  ordinaryUsageAllowed: z.boolean().optional(),
  rateLimits: z.object({
    primary: window.nullish(),
    secondary: window.nullish(),
    spendControlReached: z.boolean().nullish(),
    rateLimitReachedType: z.string().nullish(),
    individualLimit: z
      .object({
        remainingPercent: percent.optional(),
        usedPercent: percent.optional(),
      })
      .nullish(),
  }),
})
export type CodexLimit = { reason: 'quota' | 'restricted'; until?: number }
function limitFor(data: unknown, now: number): CodexLimit | undefined {
  const parsed = usage.safeParse(data)
  const restricted = { reason: 'restricted' } as const
  if (!parsed.success) return restricted
  const { ordinaryUsageAllowed, rateLimits } = parsed.data
  const { primary, secondary, spendControlReached, rateLimitReachedType, individualLimit } = rateLimits
  if (
    spendControlReached ||
    (rateLimitReachedType != null && rateLimitReachedType !== 'rate_limit_reached') ||
    (individualLimit &&
      (individualLimit.remainingPercent === 0 ||
        (individualLimit.usedPercent ?? 0) >= 100 ||
        (individualLimit.remainingPercent === undefined && individualLimit.usedPercent === undefined)))
  )
    return restricted
  const windows = [primary, secondary].filter((w) => w != null)
  if (!windows.length) return restricted
  const full = windows.filter((w) => w.usedPercent >= 100)
  if (!full.length) return ordinaryUsageAllowed === false || rateLimitReachedType ? restricted : undefined
  if (ordinaryUsageAllowed === true) return restricted

  // A reset is only a time to recheck the provider, never permission to spend.
  // One missing, expired or malformed reset prevents an automatic retry.
  let until = 0
  for (const { resetsAt } of full) {
    if (
      typeof resetsAt !== 'number' ||
      !Number.isSafeInteger(resetsAt) ||
      resetsAt * 1000 <= now ||
      !Number.isFinite(new Date(resetsAt * 1000).getTime())
    )
      return { reason: 'quota' }
    until = Math.max(until, resetsAt * 1000)
  }
  return { reason: 'quota', until }
}

export function planAccount(transcript: string, now = Date.now()) {
  const invalid = 'Could not verify the ChatGPT account and allowance. Check Codex and try again.'
  const results = parse()
  function parse() {
    try {
      return transcript
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
        .filter((r) => r.id !== undefined)
    } catch {
      throw Error(invalid)
    }
  }
  const account = results[1]?.result?.account
  check(
    results.length === 3 &&
      results.every(
        (r, i) =>
          r?.id === i + 1 &&
          r.method === undefined &&
          !r.error &&
          r.result &&
          typeof r.result === 'object' &&
          !Array.isArray(r.result),
      ) &&
      account?.type === 'chatgpt' &&
      typeof account.email === 'string' &&
      account.email.trim() &&
      (account.workspaceName == null || typeof account.workspaceName === 'string'),
    invalid,
  )
  const identity = createHash('sha256')
    .update(JSON.stringify(['chatgpt', account.email.trim(), account.workspaceName ?? '']))
    .digest('hex')
  return { identity, limit: limitFor(results[2].result, now) }
}
