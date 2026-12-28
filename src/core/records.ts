import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Artifact, Company } from './types'
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
export const digest = (value: string) => bytesToHex(sha256(new TextEncoder().encode(value)))
export function file(c: Company, id?: string) {
  const f = c.files.find((item) => item.id === id)
  check(f && digest(f.body) === f.digest, 'Missing or altered evidence. Restore a verified copy.')
  return f
}
export function addFile(c: Company, name: string, body: string, author: string, at: number, work?: string) {
  const f: Artifact = { id: `F-${c.files.length + 1}`, name, body, digest: digest(body), at, author, work }
  c.files.push(f)
  return f
}
