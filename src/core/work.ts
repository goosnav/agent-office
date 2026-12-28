import { artRequest } from './art'
import { allowsWork, budgetState } from './budget'
import { workCommand } from './workReader'
import { finishRead, readReceipt } from './chatReads'
import { pendingConsult } from './consult'
import { cancelQuestions, finishQuestion, startQuestion } from './conversation'
import { isDecorRequest } from './decor'
import { assignmentAccess, assignments, directOwnerChat, originDigest, proposal } from './initiative'
import { addFile, check, file, readEvidence, report, stockLifetime } from './inventory'
import { finishDispatch, interruptDispatch, startDispatch } from './management'
import { endMeeting, expireMeeting, finishSpeech, startSpeech } from './meetings'
import { reportedMood } from './mood'
import { directRequest, recordStaffing } from './personnel'
import { privateContent } from './portable'
import { isPlan } from './source'
import { citation, savedTarget } from './targets'
import { admitTask, finishTask, taskEmployee } from './task'
import { outdatedAttempts } from './taskHistory'
import { isTaskFileCommand } from './taskFiles'
import { human, offline, person } from './team'
import type { Company, Job, WorkerCommand } from './types'
import { confirmedPreflight } from './usage'
import { admitWriting, finishWriting, writingLimits } from './writing'

export const isOpen = (j: Job) => !['complete', 'vetoed', 'ordered', 'declined'].includes(j.stage)
export function pair(c: Company, owner: string, reviewer: string) {
  check(
    owner !== reviewer && [owner, reviewer].every((id) => person(c, id).kind === 'ai'),
    'Choose two different AI employees to prepare and check the report.',
  )
}
export function createJob(
  c: Company,
  slot: Pick<Job, 'owner' | 'reviewer' | 'source' | 'target' | 'kind'>,
  at: number,
  occurrence: string,
  title: string,
  collaborators: string[] = [],
  workflow = 0,
) {
  if (slot.kind === 'task') taskEmployee(c, slot.owner)
  else pair(c, slot.owner, slot.reviewer)
  check(!c.jobs.some((j) => j.occurrence === occurrence), 'This occurrence already exists.')
  const inherited =
    !slot.kind && slot.target === undefined ? savedTarget(c, file(c, slot.source).body) : undefined
  const needsTarget = !slot.kind && slot.target === undefined && !inherited
  let number = c.jobs.length + 1
  while (c.jobs.some((j) => j.id === `W-${number}`)) number++
  const j: Job = {
    kind: slot.kind,
    id: `W-${number}`,
    owner: slot.owner,
    reviewer: slot.reviewer,
    source: slot.source,
    target: slot.target ?? inherited?.units,
    targetVersion: inherited?.version,
    stage: needsTarget ? 'target' : 'prepare',
    created: at,
    updated: at,
    title,
    reason: needsTarget ? 'Set the inventory target in My work.' : '',
    attempts: 0,
    occurrence,
    collaborators,
    workflow,
  }
  c.jobs.push(j)
  return j
}
export function assignTask(c: Company, owner: string, brief: string, at: number, occurrence: string) {
  check(
    brief.trim() && brief.length <= 4000 && brief.isWellFormed() && !brief.includes('\0'),
    'Enter a task of up to 4,000 characters.',
  )
  const title = brief.trim().split(/\r?\n/)[0].slice(0, 96).toWellFormed().trim()
  const author = human(c).id
  const source = addFile(c, 'task.txt', brief, author, at)
  const j = createJob(c, { owner, reviewer: author, source: source.id, kind: 'task' }, at, occurrence, title)
  source.work = j.id
  return j
}
function followThrough(
  c: Company,
  t: Company['turns'][number],
  request: ReturnType<typeof proposal>,
  description: string,
  at: number,
  parent?: Job,
) {
  if (!request || t.status !== 'verified' || t.observation || t.replyTo) return description
  try {
    // Validate every recipient before publishing any job. Staging both
    // append-only collections also keeps an invalid batch out of the files.
    const batch = assignments(c, t, request, parent)
    const staged = { ...c, files: [...c.files], jobs: [...c.jobs] }
    const jobs = batch.map(({ to, brief, occurrence }) => assignTask(staged, to, brief, at, occurrence))
    t.spawned = jobs[0].id
    if (jobs.length > 1) t.additional = jobs.slice(1).map((j) => j.id)
    for (const [index, j] of jobs.entries()) {
      const { to, brief } = batch[index]
      const access = assignmentAccess(c, t.employee, to, t.lease)
      file(staged, j.source).author = t.employee
      j.origin = {
        work: t.work,
        by: t.employee,
        to,
        lease: t.lease,
        ...(access ? { access } : {}),
        digest: originDigest(t, j.id, to, brief, access),
      }
      description += ` · ${t.employee} assigned ${j.id} to ${to}`
    }
    c.jobs = staged.jobs
    c.files = staged.files
    return description
  } catch (error) {
    t.taskIssue = error instanceof Error ? error.message.slice(0, 160) : 'Task unavailable.'
    return `${description} · Task not queued · ${t.taskIssue}`
  }
}

export function dueDate(c: Company, at: number) {
  const wf = c.workflows.at(-1)
  if (!wf?.weekdays || wf.detached || c.example || c.paused || c.allHands || c.reviewOnly) return
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: c.zone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? ''
  if (['Sat', 'Sun'].includes(get('weekday')) || `${get('hour')}:${get('minute')}` < wf.time) return
  const date = [get('year'), get('month'), get('day')].join('-')
  if (
    !c.jobs.some((j) => j.occurrence === `weekday-${date}` || (j.workflow === wf.revision && isOpen(j))) &&
    !c.events.some((e) => e.unchanged?.date === date)
  )
    return date
}
export const assignee = (j: Job) => j.consult?.recipient ?? (j.stage === 'review' ? j.reviewer : j.owner)
export function ready(c: Company, at = c.events.at(-1)?.at ?? 0) {
  if (c.paused || c.allHands || c.reviewOnly) return
  // One immutable view per queue scan. Local rules need no ledger replay.
  let state: ReturnType<typeof budgetState> | undefined
  const budget = () => (state ??= budgetState(c, at))
  return c.jobs
    .filter(
      (j) =>
        ['prepare', 'review'].includes(j.stage) &&
        !j.lease &&
        (!j.consult || j.consult.recipient !== human(c).id) &&
        !person(c, assignee(j)).paused &&
        allowsWork(c, j, budget),
    )
    .sort((a, b) => a.updated - b.updated)[0]
}
// attempts counts claims since the most recent source or stage change. Only
// discount unsent calls in that exact window, including late confirmations.
export function stockAttempts(c: Company, j: Job) {
  if (!j.attempts) return 0
  const recent = c.turns.filter((t) => t.work === j.id).slice(-j.attempts)
  return j.attempts - recent.filter(confirmedPreflight).length
}

export function interrupt(c: Company, j: Job, reason: string, at: number) {
  const t = c.turns.find((t) => t.lease === j.lease)
  if (t?.status !== 'running') return
  t.ended = at
  t.status = t.model === offline ? 'failed' : 'unknown'
  if (t.status === 'unknown') t.interrupted = true
  j.lease = undefined
  delete j.consult
  j.reason = reason
  j.updated = at
  if (t.model !== offline || stockAttempts(c, j) >= 3) j.stage = 'blocked'
}

// A queued count can expire before capacity becomes available. Keep the
// original observation in history. Only an untouched, still-linked check may
// wait for a replacement automatically. Never change evidence under review.
function expiredBeforeStart(c: Company, j: Job, at: number) {
  const w = c.workflows.at(-1)
  return (
    !j.kind &&
    j.stage === 'prepare' &&
    !j.report &&
    !j.attempts &&
    w?.library &&
    !w.detached &&
    w.revision === j.workflow &&
    at - file(c, j.source).at > stockLifetime &&
    !c.turns.some((t) => t.work === j.id)
  )
}
function verifyResponse(f: ReturnType<typeof readEvidence>, result?: string) {
  check(result, 'Missing model evidence.')
  let answer: Record<string, unknown>
  try {
    answer = JSON.parse(result)
  } catch {
    throw Error('The model did not return a structured report.')
  }
  check(
    typeof answer?.note === 'string' && answer.note.trim() && answer.note.length <= 1200,
    'The model must explain the exception.',
  )
  check(
    answer?.available === f.stock &&
      answer?.incoming === f.incoming &&
      answer?.target === f.target &&
      answer?.shortfall === f.shortage,
    'The model figures disagree with the inventory. Check the source and model.',
  )
}
export function advance(
  c: Company,
  x: Exclude<WorkerCommand, { type: 'assess' | 'due' | 'refreshStock' | 'dueTask' | 'planWait' }>,
  at: number,
) {
  if (x.type === 'claim' || x.type === 'answer' || x.type === 'dispatch')
    check(!c.meetings?.some((m) => m.state === 'running'), 'A meeting turn is already active.')
  if (x.type === 'speak') return startSpeech(c, x.id, x.index, x.lease, at)
  if (x.type === 'expireMeeting') return expireMeeting(c, x.id, at)
  if (x.type === 'dispatch') return startDispatch(c, x.id, x.lease, at)
  if (x.type === 'answer') return startQuestion(c, x.id, x.lease, at)
  if (x.type === 'claim') {
    const j = ready(c, at)
    check(j && j.id === x.id && !c.turns.some((t) => t.lease === x.lease), 'Stale claim.')
    const e = person(c, assignee(j))
    try {
      check(
        e.model === offline || (!c.example && c.models.includes(e.model)),
        'Model disconnected. Reconnect or change the employee profile.',
      )
      if (j.kind === 'task') {
        check(
          !outdatedAttempts(c, j),
          'The previous attempt belongs to a different employee profile. Review the assignment before retrying.',
        )
        admitTask(c, j)
        if (j.consult) pendingConsult(c, j)
      } else if (j.kind === 'writing') admitWriting(c, j)
      else if (expiredBeforeStart(c, j, at)) {
        j.source = addFile(c, 'inventory.csv', '', human(c).id, at, j.id).id
        j.awaitingSource = true
        // Re-resolve a saved default against the fresh file, but preserve a
        // target the owner gave for this particular assignment.
        if (j.targetVersion) {
          delete j.targetVersion
          delete j.target
        }
        j.stage = 'blocked'
        j.updated = at
        j.reason = 'The count expired before work started. Waiting for a current Library CSV.'
        return `${j.id} blocked · ${j.reason}`
      } else readEvidence(c, j, at)
    } catch (err) {
      delete j.consult
      j.stage = 'blocked'
      j.reason = (err as Error).message
      j.updated = at
      return `${j.id} blocked · ${j.reason}`
    }
    j.lease = x.lease
    j.attempts++
    j.updated = at
    c.turns.push({
      lease: x.lease,
      employee: e.id,
      ...(j.kind === 'task' ? { taskProfile: e.revision } : {}),
      ...(j.consult ? { replyTo: j.consult.request } : {}),
      model: e.model,
      started: at,
      status: 'running',
      work: j.id,
    })
    return `${e.name} started ${j.stage} · ${j.id}`
  }
  const t = c.turns.find((t) => t.lease === x.lease)
  check(t, 'Unknown attempt.')
  if (
    x.type === 'finish' &&
    x.inputTokens !== undefined &&
    x.outputTokens !== undefined &&
    t.input === undefined
  ) {
    if (x.contextDigest) t.contextDigest = x.contextDigest
    t.input = x.inputTokens
    t.output = x.outputTokens
    if (t.status === 'running' && x.nativeSteps !== undefined && x.contextDigest) {
      t.nativeSteps = x.nativeSteps
      if (x.workspaceActivity) t.workspaceActivity = x.workspaceActivity
    }
    if (t.status === 'unknown') {
      t.status = 'failed'
      return `Recorded late usage only · ${t.work}`
    }
  }
  if (t.work.startsWith('R-')) {
    if (x.type === 'interrupt') {
      check(t.status === 'running', 'Meeting turn already closed.')
      return endMeeting(c, t.work, at, x.reason)
    }
    return finishSpeech(c, t, at, x.output, x.error)
  }
  if (t.work.startsWith('D-')) {
    if (x.type === 'interrupt') {
      check(t.status === 'running', 'Management turn already closed.')
      interruptDispatch(c, t.work, t.lease, at)
      return `Interrupted ${t.work}`
    }
    return finishDispatch(c, t, at, x.output, x.error)
  }
  if (t.work.startsWith('M-')) {
    if (x.type === 'interrupt') {
      check(t.status === 'running', 'Question already closed.')
      cancelQuestions(c, at, t.employee, t.work)
      return `Interrupted ${t.work}`
    }
    if (x.observation && !x.error && !x.pin) return finishRead(c, t, at, x.output, x.observation)
    const m = c.memos.find((m) => m.id === t.work)
    const request =
      m &&
      !m.review &&
      !m.profile &&
      !artRequest(m) &&
      !isDecorRequest(m) &&
      !x.error &&
      !x.pin &&
      !/^Local tool · /m.test(x.output ?? '')
        ? proposal(x.output, directOwnerChat(c, m))
        : undefined
    const staffing =
      m &&
      !m.review &&
      !m.profile &&
      !m.triage &&
      !m.context &&
      !artRequest(m) &&
      !isDecorRequest(m) &&
      !x.pin
        ? directRequest(x.output)
        : undefined
    const answer = staffing
      ? 'Staffing request'
      : request
        ? request.answer || (m?.triage ? 'Action' : 'I see a follow-up.')
        : x.output
    const result = finishQuestion(c, t, at, answer, x.error, x.pin)
    recordStaffing(c, t, staffing)
    if (
      (m?.triage || m?.context) &&
      t.status === 'verified' &&
      !request &&
      !/^PASS[.!]?$/i.test(x.output?.trim() ?? '')
    )
      t.taskIssue = 'No valid task decision received.'
    return followThrough(c, t, request, result, at)
  }
  const j = c.jobs.find((j) => j.id === t.work)
  check(j, 'Missing job.')
  check(j.lease === x.lease && t.status === 'running', 'Attempt expired. No output accepted.')
  if (x.type === 'interrupt') {
    interrupt(c, j, x.reason, at)
    return `Interrupted ${j.id} · ${x.reason}`
  }
  const e = person(c, t.employee)
  check(
    !c.paused && !c.allHands && !e.paused && e.model === t.model && e.id === assignee(j),
    'Attempt is no longer authorized.',
  )
  // Keep token receipts for rejected questions without caching credentials
  // in history, a retry prompt, the work inspector or the company ZIP.
  t.response =
    j.kind === 'task' &&
    x.output &&
    /^@tools\/(?:ask|plan|work)(?:\s|$)/.test(x.output.trim()) &&
    privateContent(x.output)
      ? `${x.output.trim().split(/\s+/)[0]} [redacted]`
      : x.output
  t.ended = at
  j.lease = undefined
  j.updated = at
  try {
    check(!x.error, x.error || 'Execution failed.')
    if (j.kind === 'task') {
      const request = !x.observation && !x.contact && !t.replyTo ? proposal(t.response, true) : undefined
      const staffing =
        !j.origin && !/^(event|schedule)\//.test(j.occurrence) && !t.replyTo && !x.observation && !x.contact
          ? directRequest(t.response)
          : undefined
      if (staffing)
        t.response = `Staffing request · ${staffing.action} · ${staffing.target}\n${staffing.body}`
      if (request) t.response = request.answer
      const result = finishTask(c, j, t, at, x.observation, x.contact)
      if (t.observation && workCommand(t.response ?? '')) t.readReceipt = readReceipt(t)
      recordStaffing(c, t, staffing)
      return followThrough(c, t, request, result, at, j)
    }
    if (j.kind === 'writing') {
      check(t.input && t.output, 'Missing model usage receipt. Inspect the provider.')
      check(
        t.input <= writingLimits.context &&
          t.output <= writingLimits.output &&
          at - t.started <= writingLimits.seconds * 1000,
        'Writing turn exceeded its time or token limit.',
      )
      const editor = j.stage === 'review'
      const outcome = finishWriting(c, j, x.output, at)
      t.status = 'verified'
      if (editor) t.mood = reportedMood(t.response)
      return outcome
    }
    const f = readEvidence(c, j, at)
    if (t.model !== offline) {
      check(t.input && t.output, 'Missing usage receipt. Inspect the provider.')
      check(
        t.input <= (isPlan(t.model) ? writingLimits.context : 2048) &&
          t.output <= 200 &&
          at - t.started <= 90000,
        'Stock turn exceeded the time or token limit.',
      )
      verifyResponse(f, x.output)
    }
    if (j.stage === 'prepare') {
      j.report = addFile(c, 'stock.csv', report(f), e.id, at, j.id).id
      readEvidence(c, j, at)
      j.stage = 'review'
      j.attempts = 0
      j.reason = `Report verified. Waiting for ${person(c, j.reviewer).name}.`
    } else {
      check(
        j.stage === 'review' && j.report && file(c, j.report).author !== e.id,
        'Independent review required.',
      )
      const src = file(c, j.source)
      const message = [
        `${e.name} · ${f.sku} at ${f.location}`,
        f.target +
          ' target − ' +
          f.stock +
          ' available − ' +
          f.incoming +
          ' incoming = ' +
          f.shortage +
          ' units short (minimum zero).',
        f.shortage ? 'Review the shortfall before ordering.' : 'No order needed.',
        citation(c, j),
        `Source ${src.id} · ${new Date(src.at).toISOString()} · SHA-256 ${src.digest}`,
        `Report ${j.report} · SHA-256 ${file(c, j.report).digest}`,
      ].join('\n')
      j.result = addFile(c, 'review.txt', message, e.id, at, j.id).id
      j.stage = 'complete'
      j.reason = `${f.shortage} units short. No order placed.`
    }
    t.status = 'verified'
    if (t.model !== offline) t.mood = reportedMood(t.response)
    return `${e.name} verified ${j.result ?? j.report} · ${j.id}`
  } catch (err) {
    t.status = t.model !== offline && t.input === undefined ? 'unknown' : 'failed'
    if (t.status === 'unknown') t.interrupted = true
    // A rejected save can include a credential, even across an append
    // boundary. Retain usage and the reason but never cache that payload.
    if (t.replyTo || (j.kind === 'task' && t.response && isTaskFileCommand(t.response))) delete t.response
    delete j.consult
    j.reason = (err as Error).message
    j.stage = 'blocked'
    return `${e.name} blocked · ${j.reason}`
  }
}
