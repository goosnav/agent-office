import Papa from 'papaparse'
import { z } from 'zod'
import { check } from './inventory'
import { human } from './team'
import type { Company } from './types'

const header = ['Action', 'Target', 'UpToUSD', 'Approvers']
export const defaultPRL = `${header.join(',')}
email,*,,owner
payment,*,,owner
task,*,,owner
hire,*,,owner
dismiss,*,,owner
`

type Request = { action: 'email' | 'payment' | 'task' | 'hire' | 'dismiss'; target: string; cents?: number }
const invalid = 'Check PRL.csv. Use Action, Target, UpToUSD and Approvers with one rule per row.'

function cell(value: string) {
  check(
    typeof value === 'string' &&
      value.isWellFormed() &&
      !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
      !/^[=+@-]/.test(value.trim().normalize('NFKC')),
    'Use plain text without formulas or control characters in PRL.csv.',
  )
  return value.trim()
}

const email = z.email().max(254)
const domain = z.hostname()
function target(action: string, value: string, rule: boolean) {
  const key = cell(value).normalize('NFC').toLowerCase()
  if (rule && key === '*') return key
  check(key && key.length <= 254 && !key.includes('*'), 'Specify a single exact target in PRL.csv.')
  if (action === 'email') {
    const [user, host] = key.split('@')
    check(
      (rule && !key.includes('@') && key.includes('.') && domain.safeParse(key).success) ||
        (email.safeParse(key).success && user.length <= 64 && domain.safeParse(host).success),
      'Use one bare email address or an exact domain in PRL.csv.',
    )
  }
  return key
}

// Compare integer cents. Convert digits directly so 0.29 is never rounded down.
function ceiling(action: string, usd: string) {
  if (!usd) return Infinity
  const value = /^\$?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(usd)
  const error = 'Use UpToUSD for payments only, in dollars with up to two decimal places.'
  check(action === 'payment' && value, error)
  const cents = Number(value[1].replaceAll(',', '') + (value[2] ?? '').padEnd(2, '0'))
  check(Number.isSafeInteger(cents), error)
  return cents
}

/** Select the required people only. A rule never authorizes or executes an action. */
export function routePRL(c: Company, csv: string, input: Request): string[] {
  check(
    typeof csv === 'string' && csv.length <= 131072 && new TextEncoder().encode(csv).length <= 131072,
    'Use a PRL.csv file up to 128 KiB.',
  )
  const { action, target: raw, cents } = input
  check(
    ['email', 'payment', 'task', 'hire', 'dismiss'].includes(action),
    'Choose email, payment, task, hire or dismiss.',
  )
  check(
    action === 'payment' ? Number.isSafeInteger(cents) && Number(cents) > 0 : cents === undefined,
    'Specify a positive amount in whole cents for payments only.',
  )
  const exact = target(action, raw, false)
  const options = [exact, ...(action === 'email' ? [exact.split('@')[1]] : []), '*']
  const text = csv.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  // Papa accepts quotes inside unquoted text. Reject those ambiguous cells
  // before parsing. Each rule is one physical row with exactly four fields.
  const record = /^(?:"(?:[^"]|"")*"|[^",]*)(?:,(?:"(?:[^"]|"")*"|[^",]*)){3}$/
  for (const line of text.split('\n')) if (line) check(line.length <= 4096 && record.test(line), invalid)
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: ',', newline: '\n', skipEmptyLines: true })
  check(!errors.length && data.length > 1 && data.length <= 513, invalid)
  const names = data.shift()?.map((name) => cell(name).toLowerCase()) ?? []
  const order = header.map((name) => names.indexOf(name.toLowerCase()))
  check(names.length === 4 && order.every((i) => i !== -1), invalid)
  const owner = human(c).id
  const active = new Set(c.employees.filter((e) => !e.archived).map((e) => e.id))
  const unique = new Set<string>()
  const matches = new Map<string, { max: number; ids: string[] }[]>()
  for (const [i, row] of data.entries()) {
    check(row.length === 4, invalid)
    const [kind, to, amount, approvers] = order.map((n) => cell(row[n]))
    const operation = kind.toLowerCase()
    check(
      ['email', 'payment', 'task', 'hire', 'dismiss'].includes(operation),
      `Unknown action in PRL.csv row ${i + 2}.`,
    )
    const name = target(operation, to, true)
    const max = ceiling(operation, amount)
    const key = JSON.stringify([operation, name, max])
    check(!unique.has(key), `Duplicate rule in PRL.csv row ${i + 2}.`)
    unique.add(key)
    const ids =
      approvers.toLowerCase() === 'deny'
        ? []
        : approvers.split(/ +/).map((id) => (id.toLowerCase() === 'owner' ? owner : id))
    check(
      ids.every((id) => /^E-\d+$/.test(id) && active.has(id)) && new Set(ids).size === ids.length,
      `Use owner, distinct current employee IDs, or deny in PRL.csv row ${i + 2}.`,
    )
    if (operation !== action || !options.includes(name)) continue
    const rules = matches.get(name) ?? []
    rules.push({ max, ids })
    matches.set(name, rules)
  }
  // Resolve the target before considering ceilings. A larger payment must
  // never escape an exact payee rule by dropping to a broader wildcard.
  const group = options.map((key) => matches.get(key)).find(Boolean)
  check(group, 'No PRL.csv rule covers this target.')
  const rule = group.sort((a, b) => a.max - b.max).find((r) => r.max >= (cents ?? 0))
  check(rule, 'Amount exceeds the PRL.csv limits for this payee.')
  check(rule.ids.length, 'PRL.csv denies this action.')
  return rule.ids.sort()
}
