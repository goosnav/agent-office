import type { Company } from './types'

export type Decor = {
  plants: 'off' | 'classic' | 'lush'
  cubicles: 'open' | 'mixed' | 'walled'
  prints: 'on' | 'off'
}

export const defaultDecor: Decor = Object.freeze({ plants: 'lush', cubicles: 'mixed', prints: 'on' })

type Memo = Company['memos'][number]
const prefix = /^@decor\s+/i

export function isDecorRequest(m: Memo) {
  return (
    m.kind === 'message' &&
    !m.context &&
    !m.mail &&
    !m.profile &&
    !m.review &&
    !m.replyTo &&
    prefix.test(m.body.trim())
  )
}

export function decorPrompt(company: Company, body: string) {
  const { plants, cubicles, prints } = officeDecor(company)
  return [
    'Choose the office decor. No tools. Keep unmentioned settings unless asked to decide.',
    `Current: plants=${plants} cubicles=${cubicles} prints=${prints}`,
    'Classic keeps only room pots. Lush adds aisle-side planters. Prints show aviation art.',
    `Owner: ${body.trim().replace(prefix, '')}`,
    'Choose one value per setting: plants (off, classic, lush), cubicles (open, mixed, walled), prints (on, off).',
    'Reply with one plain line only: plants=VALUE cubicles=VALUE prints=VALUE. No explanation or punctuation.',
  ].join('\n')
}

// Interpret the entire line or none of it. Never execute paths, coordinates or free text.
export function decorChoices(line: string): Partial<Decor> | undefined {
  if (line.length > 100) return
  const patch: Partial<Decor> = {}
  for (const item of line.toLowerCase().split(/[ \t]+/)) {
    const [key, value, extra] = item.split('=')
    if (extra !== undefined || key in patch) return
    if (key === 'plants' && (value === 'off' || value === 'classic' || value === 'lush')) patch.plants = value
    else if (key === 'cubicles' && (value === 'open' || value === 'mixed' || value === 'walled'))
      patch.cubicles = value
    else if (key === 'prints' && (value === 'on' || value === 'off')) patch.prints = value
    else return
  }
  return patch
}

export function decorNotice(body: string) {
  const line = /^@decor[ \t]+(.+)$/i.exec(body.trim())?.[1]
  if (line) return line.toLowerCase() === 'default' ? defaultDecor : decorChoices(line)
}

// Corkboard notices and direct replies are already durable company records.
// A delayed answer cannot overwrite a newer request that took effect first.
export function officeDecor(company: Company): Decor {
  const owner = company.employees.find((employee) => employee.kind === 'human')?.id
  const decor = { ...defaultDecor }
  if (!owner) return decor
  let latest = -1
  for (const [i, m] of company.memos.entries()) {
    if (m.kind === 'board' && m.author === owner) {
      const patch = decorNotice(m.body)
      if (!patch) continue
      Object.assign(decor, patch)
      latest = i
    } else if (
      m.kind === 'message' &&
      m.replyTo &&
      !m.context &&
      !m.mail &&
      !m.review &&
      m.recipient === owner
    ) {
      const index = Number(m.replyTo.slice(2)) - 1
      if (index <= latest || index >= i) continue
      const q = company.memos[index]
      if (
        q?.id !== m.replyTo ||
        q.state !== 'answered' ||
        q.author !== owner ||
        q.recipient !== m.author ||
        m.author === owner ||
        !isDecorRequest(q)
      )
        continue
      const patch = decorChoices(m.body.trim())
      if (!patch) continue
      Object.assign(decor, patch)
      latest = index
    }
  }
  return decor
}
