import { z } from 'zod'
import type { Company, Employee } from './types'
import { check } from './records'

export const ranks = ['executive', 'manager', 'specialist', 'operator'] as const
export type Rank = (typeof ranks)[number]
export const rankSchema = z.enum(ranks)
export const rankLabel: Record<Rank, string> = {
  executive: 'Executive',
  manager: 'Manager',
  specialist: 'Specialist',
  operator: 'Operator',
}
export const reportLimit: Record<Rank, number> = { executive: 12, manager: 7, specialist: 0, operator: 0 }
export function canStaff(rank: Rank) {
  return rank === 'executive' || rank === 'manager'
}

// Specialists may review outcomes across the company. A team objective
// follows reporting lines, so its owner must also be able to supervise.
export function canHoldObjective(rank: Rank, scope: 'company' | 'team' = 'company') {
  return canStaff(rank) || (rank === 'specialist' && scope === 'company')
}

// Older companies have neither numeric levels nor rank metadata. Preserve an
// existing supervisory relationship, never infer authority from a job title.
export function assignedRank(c: Company, e: Employee): Rank {
  if (e.kind === 'human') return 'executive'
  if (e.rank) return e.rank
  return c.staffing?.includes(e.id) || Object.values(c.reporting ?? {}).includes(e.id)
    ? 'manager'
    : 'specialist'
}

// Executive authority from holding the CEO role ends with the appointment.
export function rankOf(c: Company, id: string): Rank {
  const e = c.employees.find((p) => p.id === id)
  check(e, 'Unknown employee rank.')
  return e.roles.includes('CEO') ? 'executive' : assignedRank(c, e)
}

export function canLead(lead: Rank, report: Rank) {
  return lead === 'executive' || (lead === 'manager' && report !== 'executive')
}

export function canSupervise(c: Company, bossId: string, rank: Rank) {
  const boss = c.employees.find((e) => e.id === bossId && !e.archived)
  if (!boss) return false
  if (boss.kind === 'human' || boss.roles.includes('CEO')) return true
  return canLead(rankOf(c, bossId), rank)
}

// This is an authority check, not a numeric comparison of credentials.
// No employee can appoint or dismiss an executive, a peer or the owner.
export function canAppoint(lead: Rank, target: Rank) {
  return canStaff(lead) && target !== 'executive' && (lead === 'executive' || target !== 'manager')
}

export function teamSize(c: Company, id: string) {
  const ceo = c.employees.find((p) => !p.archived && p.roles.includes('CEO'))?.id
  return c.employees.filter(
    (e) => !e.archived && e.kind === 'ai' && e.id !== ceo && (c.reporting?.[e.id] ?? ceo) === id,
  ).length
}

export function teamAllowance(c: Company, id: string, reconsider?: string) {
  const rank = rankOf(c, id)
  const limit = reportLimit[rank]
  const used = teamSize(c, id)
  const pending = (c.approvals ?? []).filter(
    (a) =>
      a.state === 'pending' &&
      a.target === 'hire' &&
      a.staffing &&
      a.staffing !== reconsider &&
      (a.staffing.startsWith('S-')
        ? c.turns.some((t) => `S-${t.lease}` === a.staffing && t.employee === id)
        : c.dispatches?.some((d) => d.id === a.staffing && d.employee === id)),
  ).length
  return { rank, limit, used, pending, free: limit - used - pending }
}
