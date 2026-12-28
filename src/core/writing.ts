import { z } from 'zod'
import { addFile, check, file } from './records'
import { human, offline, person } from './team'
import type { Company, Job } from './types'
import { confirmedPreflight } from './usage'

export const writingLimits = { turns: 4, seconds: 90, context: 8192, output: 512 } as const
const verdict = z.strictObject({
  mood: z.unknown().optional(),
  decision: z.enum(['accept', 'revise', 'block']),
  reason: z.string().trim().min(10).max(1200),
})

export function checkWriters(c: Company, pair: Pick<Job, 'owner' | 'reviewer'>) {
  check(!c.example && pair.owner !== pair.reviewer, 'Choose a separate writer and editor in a local company.')
  for (const id of [pair.owner, pair.reviewer]) {
    const e = person(c, id)
    check(
      e.kind === 'ai' && e.model !== offline && c.models.includes(e.model),
      `Choose a connected model for ${e.name}. Local rules cannot write or review text.`,
    )
  }
}

function writingEvidence(c: Company, job: Job) {
  const brief = file(c, job.source)
  check(
    brief.author === human(c).id && brief.work === job.id && brief.body.trim() && brief.body.length <= 4000,
    'Missing or unrelated writing brief.',
  )
  const previous = job.firstDraft ? file(c, job.firstDraft) : undefined
  const feedback = job.feedback ? file(c, job.feedback) : undefined
  if (previous || feedback) {
    check(
      previous &&
        feedback &&
        previous.work === job.id &&
        previous.author === job.owner &&
        feedback.work === job.id &&
        feedback.author === job.reviewer &&
        feedback.body.includes(previous.digest) &&
        feedback.body.includes(brief.digest),
      'The correction must reference the original draft and brief.',
    )
  }
  const draft = job.report ? file(c, job.report) : undefined
  if (draft)
    check(
      draft.work === job.id && draft.author === job.owner && draft.id !== previous?.id,
      'The editor needs a draft from the assigned writer.',
    )
  return { brief, draft, previous, feedback }
}

function remaining(c: Company, job: Job) {
  return writingLimits.turns - c.turns.filter((t) => t.work === job.id && !confirmedPreflight(t)).length
}

export function hasWritingTurns(c: Company, job: Job) {
  return !job.result && remaining(c, job) >= (job.report ? 1 : 2)
}

export function admitWriting(c: Company, job: Job) {
  checkWriters(c, job)
  const { draft } = writingEvidence(c, job)
  check(hasWritingTurns(c, job), 'Review closed or turn limit reached. Start a new brief.')
  check((job.stage === 'review') === !!draft, 'Draft and writing step disagree.')
}

function reviewRecord(raw: string) {
  try {
    return verdict.parse(JSON.parse(raw))
  } catch {
    throw Error('The editor must return a decision and an explanation. Check the profile before retrying.')
  }
}

// The editor exercises judgment. Code separately checks authors, exact bytes,
// evidence links and common unsupported claims such as invented amounts.
function checkDraft(brief: string, draft: string) {
  const details = (text: string) =>
    text.match(/[$£€]\s?\d+(?:[.,]\d+)*|\b\d+(?:[.,]\d+)?%|\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/gi) ?? []
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replaceAll(/\s/g, '')
      .replace(/:00(?=[ap]m$)/, '')
  const facts = details(draft)
  const sources = new Set(details(brief).map(normalize))
  const invented = facts.find((f) => !sources.has(normalize(f)))
  if (invented) return `The brief does not supply "${invented}". Remove the unsupported detail.`
  if (/\[(?:insert\b|your\b|name\b|date\b|company\b|placeholder\b)[^\]]*\]/i.test(draft))
    return 'Replace unanswered placeholders using the brief, or omit those details.'
}

export function finishWriting(c: Company, job: Job, raw: string | undefined, at: number) {
  checkWriters(c, job)
  const { brief, draft, previous } = writingEvidence(c, job)
  const text = raw?.trim()
  check(text, 'Missing text. A delivery needs the actual draft or review.')
  if (job.stage === 'prepare') {
    check(
      !draft &&
        text.length <= 4000 &&
        /\p{L}/u.test(text) &&
        !text.includes('\0') &&
        !/^(?:done|completed|task complete|finished|draft (?:is )?ready)[.!\s]*$/i.test(text),
      'The writer must provide the requested text, up to 4,000 characters.',
    )
    check(
      text !== brief.body.trim() && text !== previous?.body.trim(),
      'The writer returned unchanged text. Check the brief and profile.',
    )
    job.report = addFile(c, previous ? 'draft-v2.txt' : 'draft-v1.txt', text, job.owner, at, job.id).id
    writingEvidence(c, job)
    job.stage = 'review'
    job.reason = `Waiting for ${person(c, job.reviewer).name} to check the draft.`
    job.attempts = 0
    return `Saved ${job.report} for independent review · ${job.id}`
  }
  check(job.stage === 'review' && draft, 'Independent review requires the exact draft.')
  const { decision, reason } = reviewRecord(text)
  const issue = checkDraft(`${job.title}\n${brief.body}`, draft.body)
  const outcome = issue && decision === 'accept' ? 'revise' : decision
  const correction = outcome === 'revise' && !previous && remaining(c, job) >= 2
  const message = [
    `${person(c, job.reviewer).name} · ${job.title}`,
    `Editor decision: ${decision}`,
    reason,
    ...(issue ? [`Evidence check: ${issue}`] : []),
    `Brief ${brief.id} · SHA-256 ${brief.digest}`,
    `Draft ${draft.id} · SHA-256 ${draft.digest}`,
  ].join('\n')
  const review = addFile(c, correction ? 'changes.txt' : 'review.txt', message, job.reviewer, at, job.id)
  if (correction) {
    job.firstDraft = draft.id
    job.feedback = review.id
    job.report = undefined
    job.attempts = 0
    job.stage = 'prepare'
    job.reason = `One revision requested. ${issue ?? reason}`
  } else {
    job.result = review.id
    job.stage = outcome === 'accept' ? 'complete' : 'blocked'
    job.reason =
      (outcome === 'accept' ? 'Draft accepted. ' : 'Review stopped. Submit a new brief or veto this job. ') +
      (issue ?? reason)
  }
  return `${job.reason} · ${review.id} · ${job.id}`
}
