import { CompanySchema, type Company } from '../core/types'
import { check } from '../core/inventory'
const utf8 = new TextEncoder()
const signature = utf8.encode('OFFICE01')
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
  const bytes = utf8.encode(JSON.stringify(c))
  check(bytes.length < 30000000, 'This company exceeds the current 30 MB backup limit.')
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: signature },
    await key(password, salt),
    bytes,
  )
  return new Blob([signature, salt, iv, cipher], { type: 'application/octet-stream' })
}
export async function unlock(blob: Blob, password: string) {
  check(blob.size < 31000000, 'Unsupported backup size.')
  const data = new Uint8Array(await blob.arrayBuffer())
  check(
    signature.every((v, i) => data[i] === v),
    'Unsupported backup version.',
  )
  try {
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.slice(24, 36), additionalData: signature },
      await key(password, data.slice(8, 24)),
      data.slice(36),
    )
    return CompanySchema.parse(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    throw Error('Wrong passphrase, damaged backup or incompatible company. Nothing changed.')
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
