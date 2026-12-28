import { readEvidence } from '../core/inventory'
import { checkIn, moodField } from '../core/mood'
import { check, file } from '../core/records'
import { person } from '../core/team'
import type { Company, Job } from '../core/types'
import { assignee } from '../core/work'

const numberField = { type: 'integer', minimum: 0 }
export const stockFields = {
  available: numberField,
  incoming: numberField,
  target: numberField,
  shortfall: numberField,
  note: { type: 'string' },
  mood: moodField,
}
export function stockPrompt(c: Company, j: Job, at: number) {
  check(!j.kind, 'Expected an inventory workflow.')
  const e = person(c, assignee(j))
  const f = readEvidence(c, j, at)
  return [
    `You are ${e.name}, ${e.roles.join(', ')}. ${e.personality.slice(0, 300)}`,
    e.charter.slice(0, 300),
    'Read this inventory observation. No orders or other actions are permitted.',
    'Available = ' +
      f.stock +
      '. Incoming (distinct orders) = ' +
      f.incoming +
      '. Target = ' +
      f.target +
      '.',
    `Stock calculator: max(0, target - available - incoming) gives shortfall = ${f.shortage}.`,
    j.report
      ? `Check this CSV against the observation and explain the exception: ${file(c, j.report).body}`
      : 'Prepare the figures and recommend the next check.',
    'Return JSON with available, incoming, target, shortfall and note. In note suggest one concrete follow-up check for a warehouse worker. Do not speculate or repeat numbers. No external actions.',
    checkIn,
  ].join('\n')
}
