import { z } from 'zod'
import type { Company } from './types'

export const activities = [
  'profile',
  'task',
  'inventory',
  'writing',
  'talk',
  'manager',
  'interview',
  'analysis',
  'meeting',
] as const
export const portableLimits = {
  count: 512,
  bytes: 2 * 1024 * 1024,
  note: 128 * 1024,
  prompt: 6144,
  role: 2048,
}

export const device = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i
const sensitive =
  /(?:^|[^\p{L}\p{N}])(?:env|private|passwords?|passwd|passphrases?|credentials?|(?:api|client)?secrets?|(?:access|refresh|api|session|bearer|auth)?tokens?|auth|sessions?|cookies?|keystore|(?:private|secret|signing|access|api)?keys?|service[._ -]?accounts?(?:key)?|id_(?:dsa|rsa|ecdsa|ed25519)|ssh|node_modules|__pycache__|handles?)(?:$|[^\p{L}\p{N}])/iu
const temporary =
  /(?:~|^#.*#$|(?:^|\.)(?:tmp|temp|part|partial|crdownload|bak|old|orig|sw[op]|lock|sock|pid|log|pem|pfx|p12|p8|ppk|cer|crt|der|jks|kdbx|asc|gpg|key)(?:$|\.))/i
const keyBlock =
  /-----BEGIN [A-Z0-9 -]*(?:PRIVATE|SECRET) KEY(?: BLOCK)?-----|PuTTY-User-Key-File-\d+:|openssh-key-v1/i
const assignment =
  /(?:^|[^a-z0-9])(?:password|passwd|passphrase|credentials?|authorization|(?:api|private|signing|secret|access)[ _.-]?key|(?:client|api)?[ _.-]?secret|(?:access|refresh|auth|api|session|bearer)?[ _.-]?token)["']?\s*[:=]/i
const credential =
  /\b(?:bearer\s+[\w./+=-]{8,}|basic\s+[A-Za-z\d+/]{12,}={0,2}|(?:AKIA|ASIA)[A-Z0-9]{16}|github_pat_[\w-]{16,}|gh[pousr]_[\w-]{16,}|(?:sk-|glpat-|xox[baprs]-|AIza)[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|[a-z]{1,20}:\/\/[^/\s@:]{1,200}:[^/\s@]{1,200}@)/i

export function privateName(name: string) {
  return sensitive.test(name) || temporary.test(name)
}
export function privateContent(text: string) {
  return keyBlock.test(text) || assignment.test(text) || credential.test(text)
}

const encoder = new TextEncoder()
export function validSegment(name: string) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.isWellFormed() &&
    encoder.encode(name).length <= 255 &&
    !/[<>:"/\\|?*\p{Cc}]/u.test(name) &&
    !/[. ]$/.test(name) &&
    !device.test(name)
  )
}
export function visibleName(name: string) {
  return validSegment(name) && !/^[. $]|[\p{Cf}\uFFFD]/u.test(name) && !privateName(name)
}

export function notePart(name: string) {
  return (
    /^[a-z0-9][a-z0-9._ -]{0,79}$/i.test(name) &&
    !/[. ]$/.test(name) &&
    !device.test(name) &&
    !privateName(name) &&
    !privateContent(name) &&
    !/^(?:[FM]-\d+-|agent-office$|tools(?:\.txt)?$)/i.test(name)
  )
}
export const noteExtension = /\.(?:txt|md|csv)$/i
export const inventoryPath = z
  .string()
  .max(323)
  .refine((path) => {
    const parts = path.split('/')
    return parts.length <= 4 && parts.every(notePart) && /\.csv$/i.test(path)
  }, 'Choose a CSV path relative to Library, up to four levels deep.')

function requireFile(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid portable file. Check names, file types, sizes and private content.')
}
const prompts = new Set(['company', ...activities].map((name) => `prompts/${name}.md`))
function limit(path: string, c?: Company) {
  if (prompts.has(path)) return portableLimits.prompt
  const parts = path.split('/')
  const root = parts.shift()
  if (root === 'desks') {
    const id = parts.shift()
    requireFile(id && /^E-\d{1,16}$/.test(id))
    const employee = c?.employees.find((e) => e.id === id)
    requireFile(!c || employee)
    if (parts.length === 1) {
      if (parts[0] === 'role.md') {
        requireFile(!c || employee?.kind === 'ai')
        return portableLimits.role
      }
      requireFile(parts[0] === 'job.md' || parts[0] === 'context.md')
      return portableLimits.prompt
    }
    requireFile(parts.shift() === 'files')
  } else requireFile(root === 'library')
  requireFile(parts.length > 0 && parts.length <= 4 && parts.every(notePart) && noteExtension.test(path))
  return portableLimits.note
}

function validate(files: unknown, c?: Company) {
  requireFile(
    files &&
      typeof files === 'object' &&
      !Array.isArray(files) &&
      [null, Object.prototype].includes(Object.getPrototypeOf(files)),
  )
  const entries = Object.entries(files)
  requireFile(entries.length <= portableLimits.count && (!entries.length || !(c?.example || c?.reviewOnly)))
  const seen = new Map<string, string>()
  const encoder = new TextEncoder()
  let bytes = 0
  for (const [path, text] of entries) {
    requireFile(path.length <= 360 && typeof text === 'string')
    const max = limit(path, c)
    requireFile(
      text.length <= max && text.isWellFormed() && !/[^\P{Cc}\t\r\n]/u.test(text) && !privateContent(text),
    )
    const n = encoder.encode(text).length
    bytes += n + path.length
    requireFile(n <= max && bytes <= portableLimits.bytes)
    // Reject case aliases and file/directory collisions on every target platform.
    let prefix = ''
    for (const part of path.split('/')) {
      prefix = prefix ? `${prefix}/${part}` : part
      const spelling = prefix === path ? prefix : `${prefix}/`
      const lower = prefix.toLowerCase()
      requireFile(!seen.has(lower) || seen.get(lower) === spelling)
      seen.set(lower, spelling)
    }
  }
}
export const portableFiles = z.custom<Record<string, string>>((files) => {
  try {
    validate(files)
    return true
  } catch {
    return false
  }
})
export function validatePortable(c: Company, files: unknown): asserts files is Record<string, string> {
  validate(files, c)
}
