import { addFile, check, file } from './records'
import { human, offline, person } from './team'
import type { Company, Job } from './types'
export const taskLimits = { context: 8192, output: 2048, seconds: 90, characters: 16000 } as const

// A task has a requester and an assignee. It needs neither a particular type
// of work nor a second employee. Every paid continuation has its own lease.
export function taskEmployee(c: Company, id: string) {
  const e = person(c, id)
  check(
    !c.example && e.kind === 'ai' && e.model !== offline && c.models.includes(e.model),
    `Connect a model for ${e.name} in Manage before assigning work.`,
  )
  return e
}
export function admitTask(c: Company, j: Job) {
  taskEmployee(c, j.owner)
  const source = file(c, j.source)
  check(
    j.kind === 'task' &&
      !j.report &&
      !j.result &&
      j.stage === 'prepare' &&
      j.reviewer === human(c).id &&
      source.author === j.reviewer &&
      source.name === 'task.txt' &&
      source.work === j.id,
    'Missing or invalid task request.',
  )
  return source.body
}

export const toolLimit = 6
export function finishTask(
  c: Company,
  j: Job,
  t: Company['turns'][number],
  at: number,
  observation?: string,
) {
  admitTask(c, j)
  check(
    t.input &&
      t.output &&
      t.input <= taskLimits.context &&
      t.output <= taskLimits.output &&
      at - t.started <= taskLimits.seconds * 1000,
    'Invalid or missing usage, or the turn limit was reached. Check the model and retry.',
  )
  const answer = t.response?.trim()
  check(
    answer && answer.length <= taskLimits.characters && answer.isWellFormed() && !answer.includes('\0'),
    'The model must return a nonempty result within the task limit.',
  )
  if (observation !== undefined) {
    check(
      /^@"?tools\//.test(answer) &&
        observation.trim() &&
        observation.length <= 4000 &&
        observation.isWellFormed() &&
        !observation.includes('\0') &&
        c.turns.filter((previous) => previous.work === j.id && previous.observation).length < toolLimit,
      'Invalid tool result or tool limit reached.',
    )
    t.observation = observation
    t.status = 'verified'
    j.reason = 'Tool result received. Continuing the task.'
    return `Tool returned · ${j.id}`
  }
  check(
    !/^@"?tools\//.test(answer),
    'This tool request could not be completed. Check the employee’s approved tools.',
  )
  j.report = addFile(c, 'result.md', answer, j.owner, at, j.id).id
  j.stage = 'complete'
  j.reason = `${person(c, j.owner).name} returned a result.`
  t.status = 'verified'
  return `${j.reason} · ${j.id}`
}
