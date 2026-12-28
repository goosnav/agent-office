import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import Papa from 'papaparse'
import type { Artifact, Company, Job } from './types'

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
export const digest = (value: string) => bytesToHex(sha256(new TextEncoder().encode(value)))
export const sample = 'sku,location,available,order_id,incoming\nCARTON-1,West,8,,0\n'
export const reportHeader = 'sku,location,available,distinct_outstanding,target,shortfall'
// Only fixed validation messages can be shared with a meeting. No filenames,
// order identifiers, free-form provider errors or user text can enter here.
const unitErrors = {
  'available count': 'Missing or invalid available count. Supply a whole number of units.',
  'incoming quantity': 'Missing or invalid incoming quantity. Supply a whole number of units.',
}
export function sharedBlocker(j: Job) {
  if (j.kind !== 'writing' && j.stage === 'blocked')
    return Object.values(unitErrors).find((message) => message === j.reason)
}
function units(raw: string | undefined, label: keyof typeof unitErrors) {
  check(raw && /^\d{1,9}$/.test(raw), unitErrors[label])
  return Number(raw)
}
function rowsAndOrders(csv: string) {
  const { data, errors } = Papa.parse<string[]>(csv, { skipEmptyLines: true, delimiter: ',' })
  check(!errors.length && data.length >= 2, 'Supply a header and at least one valid inventory row.')
  const [header, ...rows] = data
  check(
    header.join(',') === 'sku,location,available,order_id,incoming',
    'Expected sku,location,available,order_id,incoming',
  )
  const [sku, location, available] = rows[0]
  check(
    [sku, location].every((v) => /^[\p{L}\p{N}][\p{L}\p{N} ._/-]{0,79}$/u.test(v ?? '') && v),
    'Use a named SKU and location.',
  )
  const stock = units(available, 'available count')
  const orders = new Map<string, number>()
  for (const row of rows) {
    const [item, site, onHand, key, unitsIn] = row
    check(
      row.length === 5 && item === sku && site === location && available === onHand,
      'Use one consistent SKU, location and count per file.',
    )
    const n = units(unitsIn, 'incoming quantity')
    check(!n || key.trim(), 'Name each outstanding order.')
    check(!orders.has(key) || orders.get(key) === n, `Conflicting quantities for order ${key}`)
    orders.set(key, n)
  }
  return { sku, location, stock, orders }
}
export function sameObservation(a: string, b: string) {
  const before = rowsAndOrders(a)
  const after = rowsAndOrders(b)
  return (
    before.sku === after.sku &&
    before.location === after.location &&
    before.stock === after.stock &&
    before.orders.size === after.orders.size &&
    [...before.orders].every(([id, n]) => after.orders.get(id) === n)
  )
}
export function inventory(csv: string, target: number, extra = 0) {
  const { sku, location, stock, orders } = rowsAndOrders(csv)
  const incoming = [...orders.values()].reduce((a, b) => a + b, extra)
  const shortage = Math.max(0, target - stock - incoming)
  return { sku, location, stock, incoming, target, shortage }
}
export function report(f: ReturnType<typeof inventory>) {
  return [reportHeader, [f.sku, f.location, f.stock, f.incoming, f.target, f.shortage].join(','), ''].join(
    '\n',
  )
}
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
export function readEvidence(c: Company, j: Job, at: number) {
  const src = file(c, j.source)
  check(at - src.at <= 86_400_000, 'Inventory is over 24 hours old. Upload a fresh count.')
  check(j.target !== undefined, 'Supply the target first.')
  const facts = inventory(src.body, j.target, c.example && j.id !== 'W-42' ? c.incoming : 0)
  if (j.report) {
    const result = file(c, j.report)
    const { data, errors } = Papa.parse<string[]>(result.body, { delimiter: ',', skipEmptyLines: true })
    const [sku, place, onHand, outstanding, target, shortfall] = data[1] ?? []
    check(
      result.work === j.id &&
        !errors.length &&
        data.length === 2 &&
        data[0].join(',') === reportHeader &&
        data[1].length === 6 &&
        sku === facts.sku &&
        place === facts.location &&
        Number(onHand) === facts.stock &&
        Number(outstanding) === facts.incoming &&
        Number(target) === j.target &&
        Number(shortfall) === Math.max(0, Number(target) - Number(outstanding) - Number(onHand)) &&
        result.body === report(facts),
      'Report does not match the source. Correct it before review.',
    )
  }
  return facts
}
