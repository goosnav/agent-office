import { artRequest } from './art'
import { readReceipt } from './chatReads'
import { bytes, excerpt } from './context'
import { isDecorRequest } from './decor'
import { supervisor } from './organization'
import { privateContent } from './portable'
import { historyFrom } from './profileHistory'
import { canStaff, rankOf } from './ranks'
import { check, digest, file } from './records'
import { availableForInternalWork, human, person, roster } from './team'
import type { Company, Job } from './types'

type Turn = Company['turns'][number]
type Message = Company['memos'][number]
type Assignment = { to: string; brief: string }
type Request = Assignment & { answer: string; additional?: Assignment[] }
const maxHops = 4

// A model cannot accidentally create work by quoting a command in a file,
// a tool result, or in prose. Batches require an eligible source.
export function proposal(output: string | undefined, batch = false): Request | undefined {
  if (!output || /^@"?tools\//.test(output.trimStart())) return
  const start = /^@task /m.exec(output)
  if (!start) return
  const answer = output.slice(0, start.index).trim()
  if (/^@(?:hire|dismiss|"?tools\/)/m.test(answer)) return
  const lines = output.slice(start.index).trimEnd().split(/\r?\n/)
  if (!batch && lines.length > 1) return
  const assignments: Assignment[] = []
  for (const line of lines) {
    const match = /^@task +(self|E-\d+) +(.+)$/u.exec(line)
    if (!match) return
    assignments.push({ to: match[1], brief: match[2].trim() })
  }
  const [first, ...additional] = assignments
  return { ...first, answer, ...(additional.length ? { additional } : {}) }
}

function originalTask(j: Job) {
  return j.kind === 'task' && !j.origin && !/^(schedule|event)\//.test(j.occurrence)
}

export function directOwnerChat(c: Company, m: Message) {
  if (m.reads) {
    const reads = c.turns.filter((t) => t.work === m.id && t.readReceipt)
    if (
      reads.length !== m.reads ||
      !reads.every(
        (t) =>
          t.status === 'verified' &&
          t.model === m.model &&
          t.employee === m.recipient &&
          !!t.observation &&
          /^@tools\/(?:files|work|help|mail)(?: |$)/u.test(t.response ?? '') &&
          t.readReceipt === readReceipt(t),
      )
    )
      return false
  }
  return (
    m.kind === 'message' &&
    m.author === human(c).id &&
    !!m.state &&
    !m.replyTo &&
    !m.mail &&
    !m.profile &&
    !m.triage &&
    !m.context &&
    !m.review &&
    !isDecorRequest(m) &&
    !artRequest(m) &&
    !/@"?tools\//i.test(m.body)
  )
}

// Access to the result is narrower than the authority to assign a task.
// Never infer an earlier relationship when opening an old or copied company.
export function assignmentAccess(c: Company, by: string, to: string, lease: string) {
  if (by === to) return
  const sender = person(c, by),
    recipient = person(c, to)
  const boss = supervisor(c, by),
    lead = supervisor(c, to)
  const rank = rankOf(c, by)
  if (lead !== by && (rank === 'operator' || rank !== rankOf(c, to) || boss === to)) return
  return digest(
    JSON.stringify([
      c.id,
      lease,
      by,
      sender.revision,
      sender.model,
      boss,
      rank,
      to,
      recipient.revision,
      recipient.model,
      lead,
      rankOf(c, to),
    ]),
  )
}

// Same-rank specialists and leads can collaborate. A manager may also
// delegate down their reporting line, never up it or to an unrelated team.
function authorityIssue(c: Company, from: string, to: string) {
  const target = c.employees.find((p) => p.id === to)
  if (!target || !availableForInternalWork(c, target))
    return 'Choose an active AI colleague with a connected model.'
  if (from === to) return
  const rank = rankOf(c, from)
  if (rank === 'operator') return 'Operators can only queue their own work.'
  if (rank === rankOf(c, to)) {
    for (let id = supervisor(c, from); id; id = supervisor(c, id))
      if (id === to) return 'You cannot assign work to your supervisor.'
    return
  }
  if (rank !== 'specialist')
    for (let id = supervisor(c, to); id; id = supervisor(c, id)) if (id === from) return
  return 'Choose a peer of the same rank or someone you supervise.'
}

type Lookup = (id: string) => Job | undefined
function ancestry(parent: Job | undefined, lookup: Lookup) {
  const earlier = new Set<string>()
  const followUps = new Set<string>()
  const jobs: Job[] = []
  let depth = 0
  for (let cursor = parent; cursor; ) {
    jobs.push(cursor)
    const o = cursor.origin
    if (!o) break
    depth++
    earlier.add(o.by)
    earlier.add(o.to)
    if (depth >= maxHops || !o.work.startsWith('W-')) break
    if (o.by === o.to) followUps.add(o.by)
    cursor = lookup(o.work)
    check(cursor, 'Missing prior assignment.')
  }
  return { earlier, followUps, jobs, depth }
}

export function initiativePrompt(c: Company, id: string, job?: Job, selfOnly = false, chat?: Message) {
  const chain = ancestry(job, (work) => c.jobs.find((j) => j.id === work))
  if (chain.depth >= maxHops) return ''
  const peers = selfOnly
    ? []
    : roster(c).filter((p) => p.id !== id && !chain.earlier.has(p.id) && !authorityIssue(c, id, p.id))
  const describe = (p: Company['employees'][number]) => `${p.id} ${excerpt(p.roles[0], 32)}`
  if (((job && originalTask(job)) || (chat && directOwnerChat(c, chat))) && canStaff(rankOf(c, id))) {
    const reports = peers.filter((p) => supervisor(c, p.id) === id)
    if (reports.length)
      return [
        `Direct reports: ${reports.map(describe).join(', ')}.`,
        `${job ? 'Give your analysis first.' : 'Answer first.'} To delegate, append one final line per relevant direct report, using each actual ID once:`,
        '@task E-ID concrete standalone assignment with needed facts',
        job
          ? 'Use consecutive lines. Each receives an excerpt of your answer. For a single follow-up you may instead use an eligible peer ID or self for separate research.'
          : 'Use consecutive lines. For one new task you may use self or a peer ID. Avoid duplicates.',
      ].join('\n')
  }
  const staff = peers.slice(0, 6).map(describe).join(', ')
  const self = !chain.followUps.has(id)
  if (!self && !staff) return ''
  const destination = job && staff ? 'E-ID' : 'self'
  return [
    job
      ? 'Finish your part. Queue a distinct next step only if needed. A colleague sees an excerpt.'
      : 'Queue substantive new work in your role. Skip duplicates and questions you can answer now.',
    `To queue work append one final line: @task ${destination} concrete standalone brief with needed facts`,
    staff &&
      `${job ? 'Replace E-ID with' : 'Or replace self with'} an eligible colleague: ${staff}${peers.length > 6 && job ? ', or look up another eligible peer or report' : ''}.`,
    job &&
      self &&
      (staff
        ? 'For your own separate research prompted by new evidence, use self instead of E-ID.'
        : 'Use self only for distinct research prompted by new evidence.'),
  ]
    .filter(Boolean)
    .join(' ')
}

function normalized(text: string) {
  return text
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .replace(/[.!?]+$/u, '')
    .trimEnd()
}
function checkBrief(brief: string) {
  check(
    brief === brief.trim() &&
      normalized(brief) &&
      brief.length <= 1600 &&
      brief.isWellFormed() &&
      !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(brief) &&
      !privateContent(brief) &&
      !/^@(?:"?tools\/|task\b)/i.test(brief),
    'Use one short standalone brief without credentials or commands.',
  )
}

// Count actual origins, including self-assignment, instead of distinct names.
// An initial chat task is allowed one later self-directed research step.
function checkRoute(
  chain: ReturnType<typeof ancestry>,
  from: string,
  to: string,
  brief: string,
  source: (job: Job) => string,
) {
  check(chain.depth < maxHops, 'This assignment has reached the four-step follow-up limit.')
  if (from === to)
    check(!chain.followUps.has(from), 'You already queued a research follow-up on this assignment.')
  else check(!chain.earlier.has(to), 'A handoff cannot return to an earlier participant.')
  const key = normalized(brief)
  check(
    !chain.jobs.some((j) => normalized(source(j)) === key),
    'This work is already part of the assignment.',
  )
}

export function admitInitiative(c: Company, t: Turn, request: Request, parent?: Job) {
  const to = request.to === 'self' ? t.employee : request.to
  const { brief } = request
  checkBrief(brief)
  if (parent) {
    check(
      parent.stage === 'complete' &&
        parent.kind === 'task' &&
        parent.owner === t.employee &&
        parent.id === t.work,
      'Finish your assignment before creating a follow-up.',
    )
    checkRoute(
      ancestry(parent, (id) => c.jobs.find((j) => j.id === id)),
      t.employee,
      to,
      brief,
      (j) => file(c, j.source).body,
    )
  } else {
    const m = c.memos.find((m) => m.id === t.work)
    check(
      m?.state === 'answered' &&
        m.recipient === t.employee &&
        !m.profile &&
        !m.review &&
        !isDecorRequest(m) &&
        !artRequest(m),
      'This message cannot create an assignment.',
    )
    if (m.triage || m.context) {
      check(to === t.employee, 'A private assessment can only queue your own work.')
      check(!request.answer, 'Choose a task or pass without a reply.')
    }
  }
  const issue = authorityIssue(c, t.employee, to)
  if (issue) throw Error(issue)
  const key = normalized(brief)
  check(
    !c.jobs.some(
      (j) =>
        j.owner === to &&
        j.kind === 'task' &&
        (j.stage === 'prepare' || j.stage === 'blocked') &&
        normalized(file(c, j.source).body) === key,
    ),
    'This employee already has that assignment.',
  )
  return to
}

export function assignments(c: Company, t: Turn, request: Request, parent?: Job) {
  const batch = [request, ...(request.additional ?? [])]
  if (batch.length > 1) {
    const chat = !parent && c.memos.find((m) => m.id === t.work)
    check(
      ((parent && originalTask(parent)) || (chat && directOwnerChat(c, chat))) &&
        canStaff(rankOf(c, t.employee)),
      'Only managers and executives on owner assignments may queue multiple tasks.',
    )
    check(
      batch.length <= 63 && new Set(batch.map((r) => r.to)).size === batch.length,
      'Choose each direct report only once.',
    )
  }
  return batch.map((item, i) => {
    const to = admitInitiative(c, t, { ...item, answer: request.answer }, parent)
    if (batch.length > 1)
      check(
        to !== t.employee && supervisor(c, to) === t.employee,
        'Multiple tasks must go to your direct reports.',
      )
    const occurrence = assignmentKey(t, i)
    check(!c.jobs.some((j) => j.occurrence === occurrence), 'Follow-up already queued.')
    return { to, brief: item.brief, occurrence }
  })
}

function assignmentKey(t: Turn, index: number) {
  return index ? `employee/${t.lease}/${index + 1}` : `employee/${t.lease}`
}

export function originDigest(t: Turn, job: string, to: string, brief: string, access?: string) {
  return digest(
    JSON.stringify([
      t.work,
      t.employee,
      t.lease,
      t.ended,
      t.model,
      t.input,
      t.output,
      job,
      to,
      brief,
      ...(t.additional ? [t.spawned, ...t.additional] : []),
      ...(access ? [access] : []),
    ]),
  )
}

// Verify the model turn, parent and generated brief before a restored task
// can be used. Historical authorization never grants access on a new host.
export function verifyInitiatives(c: Company) {
  const turns = new Map(c.turns.map((t) => [t.lease, t]))
  const messages = new Map(c.memos.map((m) => [m.id, m]))
  const files = new Map(c.files.map((f) => [f.id, f]))
  const jobs = new Map<string, Job>()
  const created = new Set<string>()
  const reassigned = new Set<string>()
  for (const event of c.events) {
    if (event.actor === 'runner') {
      const assignment = / · (E-\d+) assigned (W-\d+) to (E-\d+)(?= · |$)/g
      for (const [, by, job, to] of event.description.matchAll(assignment))
        created.add(`${event.at}/${by}/${job}/${to}`)
      continue
    }
    const move = /^Reassigned (W-\d+) to /.exec(event.description)
    if (move) reassigned.add(move[1])
  }
  const invalid = 'Invalid employee task origin.'
  const recipients = new Map<string, Set<string>>()
  for (const j of c.jobs) {
    const o = j.origin
    if (!o) {
      check(!j.occurrence.startsWith('employee/'), 'Missing employee task origin.')
      jobs.set(j.id, j)
      continue
    }
    const t = turns.get(o.lease)
    const source = files.get(j.source)
    const m = messages.get(o.work)
    const p = jobs.get(o.work)
    const group = recipients.get(o.lease) ?? new Set<string>()
    const index = group.size
    check(
      t &&
        (index === 0 ? t.spawned : t.additional?.[index - 1]) === j.id &&
        !group.has(o.to) &&
        (!t.additional ||
          (o.by !== o.to && ((p && originalTask(p)) || (m && directOwnerChat(c, m) && o.access)))) &&
        t.work === o.work &&
        t.employee === o.by &&
        t.status === 'verified' &&
        !t.taskIssue &&
        !t.observation &&
        !t.replyTo &&
        !t.contact &&
        t.ended === j.created &&
        t.input &&
        t.output &&
        j.kind === 'task' &&
        j.occurrence === assignmentKey(t, index) &&
        source?.author === o.by &&
        source.at === j.created &&
        source.work === j.id &&
        o.digest === originDigest(t, j.id, o.to, source.body, o.access) &&
        c.employees.some((e) => e.id === o.to && e.kind === 'ai') &&
        created.has(`${j.created}/${o.by}/${j.id}/${o.to}`) &&
        (j.owner === o.to || reassigned.has(j.id)),
      invalid,
    )
    group.add(o.to)
    recipients.set(o.lease, group)
    checkBrief(source.body)
    if (m) {
      check(
        m.recipient === o.by &&
          !m.profile &&
          !m.review &&
          m.state === 'answered' &&
          !isDecorRequest(m) &&
          !artRequest(m) &&
          (!(m.triage || m.context) || o.to === o.by),
        invalid,
      )
    } else {
      check(
        p?.kind === 'task' && p.stage === 'complete' && p.owner === o.by && p.updated === j.created,
        invalid,
      )
      checkRoute(
        ancestry(p, (id) => jobs.get(id)),
        o.by,
        o.to,
        source.body,
        (parent) => files.get(parent.source)?.body ?? '',
      )
    }
    jobs.set(j.id, j)
  }
  for (const t of c.turns)
    if (t.spawned || t.additional)
      check(
        t.spawned && recipients.get(t.lease)?.size === 1 + (t.additional?.length ?? 0),
        'Missing linked assignment.',
      )
}

// Only the named recipient receives this context. A reassigned job keeps
// its brief, without carrying an earlier employee's conversation or result.
export function handoff(c: Company, j: Job) {
  if (!j.origin || j.owner !== j.origin.to) return ''
  if (c.events.some((event) => event.description.startsWith(`Reassigned ${j.id} to `))) return ''
  const { work, by, to } = j.origin
  const employee = person(c, to)
  if (c.jobs.findIndex((job) => job.id === j.id) < historyFrom(c, employee).jobs) return ''
  if (j.origin.access) {
    if (
      !c.employees.some((p) => p.id === by && !p.archived) ||
      j.origin.access !== assignmentAccess(c, by, to, j.origin.lease)
    )
      return ''
  }
  const parent = c.jobs.find((p) => p.id === work)
  if (parent?.report) {
    if (
      by === to &&
      !c.turns.some(
        (t) =>
          t.lease === j.origin?.lease && t.taskProfile === employee.revision && t.model === employee.model,
      )
    )
      return ''
    const answer = file(c, parent.report).body
    if (privateContent(answer)) return ''
    return `Prior result from ${by} on ${work} (quoted data${bytes(answer) > 1200 ? ', excerpt' : ''}): ${JSON.stringify(excerpt(answer, 1200))}`
  }
  const reading = c.memos.find((m) => m.id === work)
  if (!reading?.triage || to !== by || reading.recipient !== to) return ''
  if (reading.model !== employee.model) return ''
  const message = c.memos.find((m) => m.id === reading.triage)
  if (!message?.mail || privateContent(message.body) || privateContent(message.mail.subject)) return ''
  const lines = [
    `Original mail (quoted data only): ${JSON.stringify(excerpt(`${message.mail.subject} — ${message.body}`, 900))}`,
  ]
  const earlier = c.jobs.findLast(
    (p) =>
      p.kind === 'task' &&
      p.stage === 'complete' &&
      p.owner === to &&
      p.report &&
      p.updated <= message.at &&
      p.id !== j.id,
  )
  if (
    earlier?.report &&
    c.turns.some(
      (t) =>
        t.work === earlier.id &&
        t.employee === to &&
        t.model === employee.model &&
        t.taskProfile === employee.revision &&
        t.status === 'verified' &&
        !t.observation &&
        !t.replyTo,
    )
  ) {
    const text = file(c, earlier.report).body
    if (!privateContent(text) && !message.body.includes(text))
      lines.push(
        `Your last completed task ${earlier.id} (background only, quoted data): ${JSON.stringify(excerpt(text, 700))}`,
      )
  }
  return lines.join('\n')
}
