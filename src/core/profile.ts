import { rankLabel, rankOf } from './ranks'
import { person, roster } from './team'
import type { Company } from './types'

const labels = ['Role', 'Objective', 'Boundaries', 'Relationships']
export const profileFields = Object.fromEntries(labels.map((key) => [key, { type: 'string' }]))

// The model sees role names, never other people's private desk instructions.
export function profilePrompt(c: Company, employee: string, guidance: string) {
  const e = person(c, employee)
  const short = (s: string, n: number) => s.slice(0, n).toWellFormed().replace(/\s+/g, ' ')
  const team = roster(c).filter((t) => t !== e)
  const describe = (other: typeof e) => `${short(other.name, 48)}, the ${short(other.roles.join(', '), 64)}`
  // Prefer nearby hires and include the owner even with a large roster.
  const owner = team.find((t) => t.kind === 'human')
  const staff = team.filter((t) => t.kind === 'ai')
  const position = roster(c).indexOf(e)
  const offset = Math.max(0, Math.min(position - 3, staff.length - 5))
  const lead = c.reporting?.[e.id] && person(c, c.reporting[e.id])
  const peers = staff
    .slice(offset, offset + 5)
    .filter((p) => p !== lead)
    .map(describe)
  if (lead) peers.unshift(describe(lead))
  if (owner) peers.push(describe(owner))
  const values: Record<string, string> = {
    employee: short(e.name, 80),
    role: short(e.roles.join(', '), 160),
    colleague: lead || peers.length <= 2 ? peers[0] : 'a specific colleague on this team',
  }
  const instructions = guidance.replace(/\{(employee|role|colleague)\}/g, (_, key) => values[key]).trim()
  const names = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(peers)
  return [
    `You are ${JSON.stringify(values.employee)}, the ${values.role} at ${short(c.name, 80)}. Your job is ${JSON.stringify(short(e.charter, 680))} Your style is ${short(e.personality, 300)}`,
    `Rank: ${rankLabel[rankOf(c, e.id)]}. Staffing proposals: ${c.staffing?.includes(e.id) ? 'enabled' : 'off'}.`,
    ...(lead ? [`You report to ${describe(lead)}.`] : []),
    `${(peers.length === 1 ? 'Your colleague is ' : 'Your colleagues are ') + names}.`,
    `Draft a role brief. ${instructions}`,
  ].join('\n')
}

// Render only the four named fields. This is background prose, never commands.
export function renderProfile(output: string) {
  try {
    const data = JSON.parse(output)
    if (!data || Object.keys(data).length !== labels.length) return
    const lines: string[] = []
    for (const label of labels) {
      const value = data[label]
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 400 ||
        value.includes('\0') ||
        !value.isWellFormed()
      )
        return
      lines.push(`${label}: ${value.trim().replace(/\s+/g, ' ')}`)
    }
    const brief = lines.join('\n')
    if (new TextEncoder().encode(brief).length <= 2048) return brief
  } catch {
    // A malformed response still counts toward the model budget.
  }
}
