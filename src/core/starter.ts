import { z } from 'zod'
import { canLead } from './ranks'
import { check } from './records'
import { notePart, privateContent } from './portable'
import type { Profile } from './types'

const bytes = new TextEncoder()
const station = z.string().regex(/^[OCR]\d{2}$/)
export const objective = z
  .string()
  .trim()
  .min(1)
  .max(600)
  .refine((s) => s.isWellFormed() && !s.includes('\0'))
export const starterFields = { reportsTo: station.optional(), objective: objective.optional() }
export type Starter = Profile & {
  station?: string
  reportsTo?: string
  objective?: string
  staffing?: boolean
}

// A template offers plain reference sheets only. Never accept nested paths,
// workspace prompt files, tool manifests, repositories or case aliases.
export const handbook = z.custom<Record<string, string>>((value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(value)
  if (!entries.length || entries.length > 16) return false
  const names = new Set<string>()
  for (const [file, body] of entries) {
    if (!/^[a-z0-9][a-z0-9-]{0,59}\.md$/i.test(file) || !notePart(file) || names.has(file.toLowerCase()))
      return false
    names.add(file.toLowerCase())
    if (
      typeof body !== 'string' ||
      !body.trim() ||
      body.length > 4000 ||
      !body.isWellFormed() ||
      /[^\P{Cc}\t\r\n]/u.test(body) ||
      privateContent(body) ||
      bytes.encode(body).length > 4000
    )
      return false
  }
  return true
})

// References in a plain template are desk codes. Resolve only against the
// template's own roster, before any seats change or durable IDs are assigned.
export function teamLinks(people: Pick<Starter, 'station' | 'reportsTo' | 'rank'>[]) {
  const byDesk = new Map(people.map((p, index) => [p.station, index]))
  const links = people.map(({ reportsTo }) => {
    if (!reportsTo || (reportsTo === 'O01' && !byDesk.has(reportsTo))) return undefined
    const index = byDesk.get(reportsTo)
    check(index !== undefined, 'Choose a supervisor from the template roster.')
    return index
  })
  for (let i = 0; i < links.length; i++) {
    const lead = links[i]
    if (lead !== undefined)
      check(
        canLead(people[lead].rank ?? 'manager', people[i].rank ?? 'specialist'),
        'Only managers and executives can lead a team. Executives report to the owner or another executive.',
      )
    let cursor: number | undefined = i
    for (let n = 0; cursor !== undefined; n++) {
      check(n < links.length, 'A template supervisor cannot report to themselves or their team.')
      cursor = links[cursor]
    }
  }
  return links
}

export function removeStarter(people: Starter[], index: number) {
  const old = people[index]
  return people
    .filter((_, i) => i !== index)
    .map((p) => (old.station && p.reportsTo === old.station ? { ...p, reportsTo: old.reportsTo } : p))
}
