import { zipSync } from 'fflate'
import { z } from 'zod'
import { check } from '../core/inventory'
import { privateContent, validatePortable } from '../core/portable'
import { validateSnapshot } from '../core/restore'
import type { Company } from '../core/types'

const utf8 = new TextEncoder()
const legacy = utf8.encode('OFFICE01')
const portable = utf8.encode('OFFZIP01')
const payloadLimit = 30_000_000
const headerSize = legacy.length + 16 + 12
const overhead = headerSize + 16 // Header plus AES-GCM authentication tag.
const credential =
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\b(?:sk-|gh[pors]_|github_pat_|shpat_|xox[baprs]-)[a-zA-Z0-9_-]{32,}/
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  check(password.length >= 12, 'Use at least 12 characters.')
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
async function seal(serialized: string, password: string, zip = false) {
  const signature = zip ? portable : legacy
  const bytes = utf8.encode(serialized)
  check(bytes.length < payloadLimit, 'This company exceeds the current 30 MB backup limit.')
  check(
    !credential.test(serialized),
    'Possible credential found. Remove private keys or provider tokens before exporting.',
  )
  if (zip) records(serialized)
  else validateSnapshot(JSON.parse(serialized))
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const secret = await key(password, salt)
  const params = { name: 'AES-GCM', iv, additionalData: signature }
  const cipher = await crypto.subtle.encrypt(params, secret, bytes)
  const blob = new Blob([signature, salt, iv, cipher], { type: 'application/octet-stream' })
  const output = zip
    ? new Blob([archive(new Uint8Array(await blob.arrayBuffer()))], { type: 'application/zip' })
    : blob
  const restored = await decrypt(zip ? await encryptedEntry(output) : output, password, signature)
  check(restored === serialized, 'The backup did not pass verification. Nothing was downloaded.')
  return output
}
export async function backup(c: Company, password: string) {
  return seal(JSON.stringify(c), password)
}
async function decrypt(blob: Blob, password: string, signature: Uint8Array<ArrayBuffer>) {
  check(blob.size > overhead && blob.size < payloadLimit + overhead, 'Unsupported backup size.')
  const data = new Uint8Array(await blob.arrayBuffer())
  check(
    signature.every((v, i) => data[i] === v),
    'Unsupported backup version.',
  )
  try {
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.slice(24, headerSize), additionalData: signature },
      await key(password, data.slice(8, 24)),
      data.slice(headerSize),
    )
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('Wrong passphrase, damaged backup or incompatible company. Nothing changed.')
  }
}
export async function unlock(blob: Blob, password: string) {
  const serialized = await decrypt(blob, password, legacy)
  try {
    return validateSnapshot(JSON.parse(serialized))
  } catch {
    throw Error('Invalid or incompatible company records. Nothing changed.')
  }
}
export function download(name: string, data: Blob | string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data,
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

// A v1 transfer is an ordinary ZIP containing one encrypted payload and fixed
// public instructions. Never put company or desk names in ZIP metadata.
const entry = 'company.encrypted'
const readme = utf8.encode(
  'Agent Office company transfer\r\n\r\n' +
    'Open the original ZIP in Agent Office and enter the export passphrase.\r\n' +
    'Keep the archive intact. Extracting and repacking it prevents import.\r\n' +
    'Share the passphrase separately. Reconnect any model accounts on the destination.\r\n',
)
const invalidZip = 'Choose an intact Agent Office company ZIP. Do not extract or repack it.'
function archive(data: Uint8Array) {
  return zipSync({ [entry]: data, 'README.txt': readme }, { level: 0, mtime: new Date(2000, 0, 1, 12) })
}
const wrapperSize = archive(new Uint8Array()).length
const dataStart = 30 + entry.length // ZIP local header, ASCII name, no extra fields.

// Never follow offsets, allocate declared member sizes or inflate untrusted data.
// Only the first STORE member's bytes can vary. Rebuilding also checks both CRCs,
// both directories, fixed names, the instructions, and the absence of extra entries.
async function encryptedEntry(blob: Blob) {
  const length = blob.size - wrapperSize
  check(length > overhead && length < payloadLimit + overhead, invalidZip)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const data = bytes.subarray(dataStart, dataStart + length)
  const canonical = archive(data)
  check(
    canonical.length === bytes.length &&
      canonical.subarray(0, dataStart).every((v, i) => v === bytes[i]) &&
      canonical.subarray(dataStart + length).every((v, i) => v === bytes[dataStart + length + i]),
    invalidZip,
  )
  return blob.slice(dataStart, dataStart + length)
}

const transfer = z.strictObject({
  format: z.literal('agent-office-company'),
  version: z.literal(1),
  snapshot: z.unknown(),
  files: z.unknown(),
})
function records(serialized: string): { snapshot: Company; files: Record<string, string> } {
  let secret = false
  let value: unknown
  try {
    value = JSON.parse(serialized, (name, item) => {
      if (privateContent(name) || (typeof item === 'string' && privateContent(item))) secret = true
      return item
    })
  } catch {
    throw Error(invalidZip)
  }
  check(!secret, 'Possible credential found. Remove private keys or provider tokens before transferring.')
  // Reject duplicate fields and alternate encodings before interpreting the payload.
  const parsed = transfer.safeParse(value)
  check(parsed.success && JSON.stringify(value) === serialized, invalidZip)
  const { files } = parsed.data
  let snapshot: Company
  try {
    snapshot = validateSnapshot(parsed.data.snapshot)
  } catch {
    throw Error('Invalid or incompatible company records. Nothing changed.')
  }
  validatePortable(snapshot, files)
  return { snapshot, files }
}

export async function saveZip(
  c: Company,
  password: string,
  files: Record<string, string> = {},
): Promise<Blob> {
  const serialized = JSON.stringify({ format: 'agent-office-company', version: 1, snapshot: c, files })
  return seal(serialized, password, true)
}

export async function openZip(blob: Blob, password: string) {
  return records(await decrypt(await encryptedEntry(blob), password, portable))
}
