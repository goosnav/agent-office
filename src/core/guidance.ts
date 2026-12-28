import { offline } from './team'
import { file } from './records'
import guide from '../prompts/manager.json'
import type { Company, Job } from './types'

// Editable advice is data. Changes to the shipped defaults affect new policies only.
export const defaultGuide = guide.join('\n')

// The authenticated work report and separate review establish the example.
// Do not mistake a missing input, an unrelated success or an employee's
// self-description for proof of skill. No employee-level score or state.
export function reviewedExamples(c: Company, job: Job, at: number) {
  const prior = c.jobs
    .filter(
      (j) =>
        j.id !== job.id &&
        j.owner === job.owner &&
        j.kind === job.kind &&
        j.title === job.title &&
        j.stage === 'complete' &&
        j.updated <= at &&
        j.updated >= at - 30 * 86400000 &&
        j.report &&
        j.result &&
        j.reviewer !== job.owner,
    )
    .sort((a, b) => b.updated - a.updated)
  const entries = []
  for (const j of prior) {
    const draft = file(c, j.report),
      review = file(c, j.result)
    if (
      draft.author !== job.owner ||
      review.author !== j.reviewer ||
      draft.work !== j.id ||
      review.work !== j.id
    )
      continue
    const turn = c.turns.findLast(
      (t) =>
        t.work === j.id &&
        t.employee === job.owner &&
        t.status === 'verified' &&
        !t.interrupted &&
        t.ended !== undefined &&
        t.ended <= at,
    )
    if (!turn || turn.model === offline || turn.model !== c.employees.find((e) => e.id === job.owner)?.model)
      continue
    entries.push({
      work: j.id,
      date: new Date(j.updated).toISOString().slice(0, 10),
      reviewer: j.reviewer,
      review: j.result,
      revisionRequested: !!j.feedback,
    })
    if (entries.length === 2) break
  }
  return entries.length ? entries : undefined
}

export function observations(c: Company, employee?: string) {
  const turns = new Map(
    c.turns.filter((t) => t.status === 'verified' && !t.interrupted && !t.observation).map((t) => [t.work, t]),
  )
  return (c.dispatches ?? [])
    .flatMap((d) => {
      if (
        d.kind !== 'judgment' ||
        !c.management?.[d.policy - 1]?.guidance ||
        !d.subject ||
        d.subject === d.employee ||
        d.state !== 'complete' ||
        (employee && d.subject !== employee)
      )
        return []
      const t = turns.get(d.id)
      if (!t?.response || t.employee !== d.employee || t.ended !== d.updated) return []
      const { observation } = JSON.parse(t.response)
      if (typeof observation !== 'string' || observation.length > 600 || !observation.trim()) return []
      return [
        {
          id: d.id,
          work: d.work,
          manager: d.employee,
          employee: d.subject,
          at: d.updated,
          body: observation.trim(),
        },
      ]
    })
    .sort((a, b) => b.at - a.at)
}
