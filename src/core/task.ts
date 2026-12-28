import { contactFor, contactMatches, pendingConsult, previousAnswer } from './consult'
import { privateContent } from './portable'
import { consultationEvidence } from './reference'
import { addFile, check, file } from './records'
import { human, offline, person } from './team'
import { isTaskFileCommand, saveTaskFile, TaskFileProblem, taskFileReceipt } from './taskFiles'
import type { Artifact, Company, Job } from './types'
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
type Turn = Company['turns'][number]
function validateTaskAnswer(t: Turn, at: number) {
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
  return answer
}
export function validateConsultAnswer(t: Turn, at: number, observation?: string, previousObservations = 0) {
  const answer = validateTaskAnswer(t, at)
  if (observation !== undefined) {
    check(previousObservations < toolLimit, 'No more tool calls on this assignment.')
    consultationEvidence(answer, observation)
    return
  }
  check(
    !/^@"?tools\//.test(answer) && !privateContent(answer),
    'Expected a plain reply without credentials or tool commands.',
  )
}
export function finishTask(
  c: Company,
  j: Job,
  t: Company['turns'][number],
  at: number,
  observation?: string,
  contact?: Turn['contact'],
) {
  admitTask(c, j)
  if (j.consult) {
    const { request, peer } = pendingConsult(c, j, t)
    check(!contact && t.replyTo === request.lease && t.employee === peer.id, 'Wrong reply.')
    validateConsultAnswer(t, at, observation, c.turns.filter((p) => p.work === j.id && p.observation).length)
    t.status = 'verified'
    if (observation) {
      t.observation = observation
      j.reason = `${peer.name} is checking shared sources.`
      return `Library lookup by ${peer.id} · ${j.id}`
    }
    delete j.consult
    j.reason = `${peer.name} replied. Continuing the task.`
    return `Reply from ${peer.id} to ${j.owner} · ${j.id}`
  }
  const answer = validateTaskAnswer(t, at)
  check(!t.replyTo && t.employee === j.owner, 'This employee cannot complete the task.')
  if (isTaskFileCommand(answer) && observation === undefined) {
    check(
      !contact && c.turns.filter((p) => p.work === j.id && p.observation).length < toolLimit,
      'No more tool calls on this assignment.',
    )
    let saved: Artifact
    try {
      saved = saveTaskFile(c, j, t.response ?? '', at)
    } catch (error) {
      if (!(error instanceof TaskFileProblem)) throw error
      t.observation = `File not saved. ${error.message}`
      t.status = 'verified'
      j.reason = t.observation
      return `File not saved · ${j.id}`
    }
    t.observation = taskFileReceipt(saved)
    t.status = 'verified'
    j.reason = `Saved ${saved.taskFile}. Continuing the task.`
    return `Saved ${saved.id} · ${j.id}`
  }
  let pending: Turn['contact']
  if (contact) {
    check(!observation, 'Use one tool at a time.')
    if (!contactMatches(contactFor(c, j.owner, answer), contact))
      observation = 'Question not delivered. The colleague changed or is unavailable.'
    else {
      observation = previousAnswer(c, c.turns, t, contact)
      if (!observation) {
        observation = `Asked ${contact.recipient}.`
        pending = contact
      }
    }
  }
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
    if (pending) {
      t.contact = pending
      j.consult = { request: t.lease, recipient: pending.recipient }
      j.reason = `Waiting for ${j.consult.recipient} to answer.`
      return `${j.owner} asked ${j.consult.recipient} · ${j.id}`
    }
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
