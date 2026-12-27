import type { Company } from '../core/types'
import { check } from '../core/inventory'
import { validateSnapshot } from '../core/restore'
const utf8 = new TextEncoder()
const signature = utf8.encode('OFFICE01')
const payloadLimit = 30_000_000
const headerSize = signature.length + 16 + 12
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
export async function backup(c: Company, password: string) {
  const serialized = JSON.stringify(c)
  const bytes = utf8.encode(serialized)
  check(bytes.length < payloadLimit, 'This company exceeds the current 30 MB backup limit.')
  check(
    !credential.test(serialized),
    'Possible credential found. Remove private keys or provider tokens before exporting.',
  )
  validateSnapshot(JSON.parse(serialized))
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const secret = await key(password, salt)
  const params = { name: 'AES-GCM', iv, additionalData: signature }
  const cipher = await crypto.subtle.encrypt(params, secret, bytes)
  const blob = new Blob([signature, salt, iv, cipher], { type: 'application/octet-stream' })
  const restored = await decrypt(blob, password)
  check(restored === serialized, 'The backup did not pass verification. Nothing was downloaded.')
  return blob
}
async function decrypt(blob: Blob, password: string) {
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
  const serialized = await decrypt(blob, password)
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
