import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { check } from '../core/inventory'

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
      if (msg.id === undefined) return
      if (msg.id !== next || msg.method || msg.error || !msg.result) return abort()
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

export function planIdentity(transcript: string) {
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
  const limits = results[2]?.result?.rateLimits
  check(
    results.length === 3 &&
      results.every((r, i) => r?.id === i + 1 && !r.error && r.result) &&
      account?.type === 'chatgpt' &&
      typeof account.email === 'string' &&
      account.email.trim() &&
      limits,
    invalid,
  )
  const windows = [limits.primary, limits.secondary, limits.individualLimit].filter(
    (w) => w != null && typeof w === 'object' && 'usedPercent' in w,
  )
  check(windows.length && windows.every((w) => Number.isFinite(w.usedPercent) && w.usedPercent >= 0), invalid)
  check(
    !limits.spendControlReached && !limits.rateLimitReachedType && windows.every((w) => w.usedPercent < 100),
    'Codex reports a plan limit. Wait for the allowance to reset.',
  )
  return createHash('sha256')
    .update(JSON.stringify(['chatgpt', account.email.trim(), account.workspaceName ?? '']))
    .digest('hex')
}
