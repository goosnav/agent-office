import { nativeRequest, withinTurn } from './nativeTurn'
import { workCommand } from './workReader'
import { validateLocalResume } from './localResume'
import { validateHistory } from './profileHistory'
import { validateBreaks } from './taskHistory'
import { readReceipt, validateRead, canReadForReply } from './chatReads'
import { planModel } from './source'
import { taskWindow, recordedPlan } from './adaptivePlan'
import { checkPersonnel, personnelSource } from './personnel'
import { checkAttention } from './attention'
import { verifyInitiatives } from './initiative'
/**
 * Validate an untrusted schema-1 snapshot before it can create a review copy.
 * The copy, indexes and evidence replay are isolated from every live company.
 * No model, scheduler, storage or external connector participates in this check.
 */
import { DecisionSchema } from './approvalTypes'
import { artRequest, canRedraw } from './art'
import { replyTokens, sizeOf } from './budget'
import { verifyEvents } from './eventWork'
import { schedules } from './schedule'
import { validateChecklist } from './checklist'
import { sameChannel } from './coverage'
import { matchesDesk, pendingConsult, previousAnswer, questionText } from './consult'
import { replyTimeoutMs } from './context'
import { includesEmployee } from './conversation'
import { readInterview } from './interview'
import { check, digest, inventory, report, sameObservation, sample } from './inventory'
import { allowedDecision, authorized, dispatchDigest, judgment, outcomeKey } from './management'
import type { Dispatch } from './managementTypes'
import { checkMeetings } from './meetingHistory'
import { reportedMood } from './mood'
import { checkOrganization, policySlot } from './organization'
import { inspection, inspectionDigest, inspectionLimit, readableEvidence } from './reviewEvidence'
import { seats } from './seats'
import { sameItem } from './targets'
import { finishTask, validateConsultAnswer } from './task'
import { isTaskFileCommand, latestTaskFiles, taskFileReceipt } from './taskFiles'
import { checkTeam, human, offline, walkingOwner } from './team'
import { type Artifact, type Company, CompanySchema, type Employee, type Job } from './types'
import { confirmedPreflight } from './usage'
import { advance, assignee, isOpen } from './work'
import { writingLimits } from './writing'

type Turn = Company['turns'][number]
function valid(condition: unknown): asserts condition {
  check(condition, 'Inconsistent company backup. Open a verified copy instead.')
}
function unique(ids: string[]) {
  valid(new Set(ids).size === ids.length)
}
const time = (value: number) => Number.isFinite(new Date(value).getTime())

function index(c: Company) {
  checkTeam(c)
  checkOrganization(c)
  for (const id of Object.keys(c.teamBriefs ?? {}))
    valid(c.employees.some((e) => e.id === id && e.kind === 'ai'))
  new Intl.DateTimeFormat('en', { timeZone: c.zone })
  const owner = human(c)
  valid(
    owner.id === 'E-01' &&
      owner.model === offline &&
      !owner.archived &&
      c.employees.filter((e) => e.kind === 'human').length === 1,
  )
  const employees = new Map(c.employees.map((e) => [e.id, e]))
  const desks = new Set(
    seats(c.positions)
      .filter((s) => s.kind !== 'cubicle')
      .map((s) => s.id),
  )
  valid(c.released.every((id) => desks.delete(id)))
  valid(c.employees.every((e) => /^E-\d+$/.test(e.id) && e.revision && (!c.example || e.model === offline)))
  unique(c.models)
  valid(!c.reviewOnly || (c.paused && !c.background && !c.models.length))
  valid(!c.example || !c.models.length)
  unique(c.jobs.map((j) => j.id))
  unique(c.jobs.map((j) => j.occurrence))
  verifyInitiatives(c)
  valid(c.jobs.every((j) => /^W-\d+$/.test(j.id) && time(j.created) && time(j.updated)))
  const jobs = new Map(c.jobs.map((j) => [j.id, j]))
  const memos = new Map(c.memos.map((m) => [m.id, m]))
  const files = new Map(c.files.map((f) => [f.id, f]))
  for (const [i, f] of c.files.entries()) {
    valid(f.id === `F-${i + 1}` && time(f.at) && digest(f.body) === f.digest && (!f.work || jobs.has(f.work)))
    if (f.taskFile) valid(f.work && jobs.get(f.work)?.kind === 'task' && f.author !== owner.id)
    if (f.name === 'inventory.csv' || f.name === 'brief.txt' || f.name === 'task.txt') {
      valid(
        f.author ===
          (f.name === 'task.txt' && f.work ? (jobs.get(f.work)?.origin?.by ?? owner.id) : owner.id) &&
          (f.name !== 'inventory.csv'
            ? f.work && jobs.get(f.work)?.source === f.id
            : !f.work || !jobs.get(f.work)?.kind),
      )
    } else valid(f.work && employees.get(f.author)?.kind === 'ai')
  }
  const outputs = Map.groupBy(
    c.files.filter((f) => f.author !== owner.id && f.name !== 'task.txt'),
    (f) => f.work,
  )
  const turns = Map.groupBy(c.turns, (t) => t.work)
  const workflows = new Map(c.workflows.map((w) => [w.revision, w]))
  const dispatches = new Map((c.dispatches ?? []).map((d) => [d.id, d]))
  const reads = new Map<string, Company['events'][number]>()
  for (const e of c.events) {
    if (!e.inspection) continue
    valid(e.actor === 'runner' && !reads.has(e.inspection.lease))
    valid(!e.checklist && !e.schedule && !e.incoming && !e.roleBrief && !e.unchanged && !e.followUp)
    reads.set(e.inspection.lease, e)
  }
  const meetings = new Set(c.meetings?.map((m) => m.id))
  return { employees, owner, jobs, files, memos, turns, outputs, workflows, dispatches, reads, meetings }
}
type Index = ReturnType<typeof index>
function targetHistory(c: Company, { files, owner, jobs }: Index) {
  const latest = new Map<string, number>()
  const scopes = new Map<string, ReturnType<typeof inventory>>()
  function scope(f: Artifact) {
    const result = scopes.get(f.id) ?? inventory(f.body, 0)
    scopes.set(f.id, result)
    return result
  }
  const key = (t: { sku: string; location: string }) => JSON.stringify([t.sku, t.location])
  for (const [i, t] of (c.targets ?? []).entries()) {
    const src = files.get(t.source),
      job = jobs.get(t.work)
    valid(
      t.version === i + 1 &&
        t.author === owner.id &&
        time(t.at) &&
        job &&
        !job.kind &&
        src?.name === 'inventory.csv' &&
        (!src.work || src.work === job.id) &&
        (src.id === job.source || files.get(job.source)?.work === job.id) &&
        sameItem(t, scope(src)),
    )
    const previous = c.targets?.[(latest.get(key(t)) ?? 0) - 1]
    if (previous?.units !== undefined)
      valid(previous.units !== t.units && previous.work === t.work && previous.source === t.source)
    else valid(t.units !== undefined)
    latest.set(key(t), t.version)
  }
  // Revocation clears the last reference on a pending job. In schema 1 the
  // audit entry is the only independent record that this version must exist.
  for (const event of c.events) {
    const removed = /^([^·]+) · ([^·]+) · target v(\d+) · removed · \d+ pending checks reset$/.exec(
      event.description,
    )
    if (!removed) continue
    const scope = { sku: removed[1], location: removed[2] }
    if (!latest.has(key(scope))) continue
    const entry = c.targets?.[Number(removed[3]) - 1]
    valid(
      entry &&
        entry.units === undefined &&
        entry.author === event.actor &&
        entry.at === event.at &&
        sameItem(entry, scope),
    )
  }
  for (const j of c.jobs) {
    if (j.targetVersion === undefined) continue
    const t = c.targets?.[j.targetVersion - 1],
      src = files.get(j.source)
    valid(
      t &&
        t.units !== undefined &&
        t.units === j.target &&
        src &&
        !j.kind &&
        sameItem(t, scope(src)) &&
        (!isOpen(j) || latest.get(key(t)) === t.version),
    )
  }
}

function ledger(c: Company, { jobs, employees, memos, dispatches, meetings, turns }: Index) {
  let from = 0
  for (const limit of c.budget ?? []) {
    valid(
      !c.example &&
        limit.reserve <= limit.daily &&
        time(limit.at) &&
        limit.from >= from &&
        limit.from <= c.turns.length,
    )
    from = limit.from
  }
  unique(c.turns.map((t) => t.lease))
  const delivered = new Set<string>()
  for (const t of c.turns) {
    const j = jobs.get(t.work),
      employee = employees.get(t.employee)
    valid(
      employee?.kind === 'ai' &&
        (j || memos.get(t.work)?.state || dispatches.has(t.work) || meetings.has(t.work)),
    )
    valid(
      time(t.started) &&
        (t.status === 'running' ? t.ended === undefined : t.ended !== undefined && time(t.ended)),
    )
    valid(
      (t.input === undefined) === (t.output === undefined) &&
        (!c.example || t.model === offline) &&
        (t.status !== 'unknown' || t.input === undefined),
    )
    if (t.interrupted) valid(t.model !== offline && (t.status === 'unknown' || t.status === 'failed'))
    if (j?.kind === 'task') {
      valid(t.taskProfile && t.taskProfile > 0 && t.taskProfile <= employee.revision)
      if (t.status === 'running') valid(t.taskProfile === employee.revision)
      if (t.contact || t.replyTo)
        valid(t.hold && (t.taskProfile < employee.revision || t.model === employee.model))
    } else valid(!t.contact && !t.replyTo && t.taskProfile === undefined && (t.response?.length ?? 0) <= 6000)
    // Quoted legacy scripts named work carry an ordinary tool observation.
    if (
      j?.kind === 'task' &&
      t.observation &&
      workCommand(t.response ?? '') &&
      !t.observation.startsWith('{"tool":"work",')
    ) {
      valid(t.hold && !t.contact && !t.replyTo && t.readReceipt === readReceipt(t))
    } else if (t.readReceipt) valid(t.observation && memos.has(t.work))
    if (t.observation !== undefined) {
      valid(t.status === 'verified')
      if (memos.has(t.work)) validateRead(t)
      else if (j?.kind !== 'task') {
        // Even when timestamps coincide, a review must follow its task result
        // and any decision or answer that authorized the next dispatch.
        const d = dispatches.get(t.work)
        valid(d && delivered.has(d.work) && (!d.parent || delivered.has(d.parent)))
      }
    } else if (t.status === 'verified' && !t.replyTo) delivered.add(t.work)
    const structured =
      j &&
      t.status === 'verified' &&
      t.model !== offline &&
      (!j.kind || (j.kind === 'writing' && j.reviewer === t.employee))
    valid(t.mood === (structured ? reportedMood(t.response) : undefined))
    // The first chat lookup reserves the original question window. Every
    // continuation, including the final answer, gets the expanded window.
    const memo = memos.get(t.work)
    if (t.workspaceActivity || t.nativeSteps !== undefined) {
      valid(
        t.hold &&
          t.contextDigest &&
          !t.replyTo &&
          nativeRequest(j, memo) &&
          (!memo || memo.mail || memo.triage || memo.context || canReadForReply(memo)) &&
          withinTurn(t, 2048),
      )
    }
    if (memo?.reads) {
      const original = turns.get(t.work)?.[0] === t
      valid(t.hold && t.hold.tokens === replyTokens(original ? { ...memo, reads: undefined } : memo))
    }
    if (t.hold)
      valid(
        t.model !== offline &&
          (memo?.reads ||
            t.hold.tokens === sizeOf(j, t.model) ||
            (memo && t.hold.tokens === replyTokens(memo))) &&
          t.hold.protected <= t.hold.tokens &&
          (!t.hold.protected || j?.reviewer === t.employee) &&
          time(t.hold.at),
      )
    if (t.status === 'running') {
      valid(
        !c.paused &&
          !c.allHands &&
          !employee.archived &&
          !employee.paused &&
          employee.model === t.model &&
          (t.model === offline || c.models.includes(t.model)) &&
          t.input === undefined &&
          t.response === undefined,
      )
      if (j)
        valid(j.lease === t.lease && assignee(j) === employee.id && ['prepare', 'review'].includes(j.stage))
    }
  }
}

function dispatchResponse(t: Turn) {
  valid(
    t.status === 'verified' &&
      t.ended !== undefined &&
      t.input &&
      t.output &&
      t.response &&
      t.response.length <= 6000 &&
      !t.response.includes('\0') &&
      t.input <= writingLimits.context &&
      t.output <= writingLimits.output &&
      t.ended >= t.started &&
      t.ended - t.started <= writingLimits.seconds * 1000,
  )
  return t.response
}

function dispatchResult(d: Dispatch, response: string, { owner, employees }: Index) {
  if (d.kind === 'interview') {
    valid(!d.action && d.body === readInterview(response).body)
    return
  }
  if (d.kind === 'analysis') {
    valid(
      !d.action &&
        d.body === response.trim() &&
        /\p{L}/u.test(d.body) &&
        !/^(?:done|finished|completed|ok)[.!\s]*$/i.test(d.body),
    )
    return
  }
  const proposal = judgment.parse(JSON.parse(response))
  valid(d.action === proposal.action && d.body === proposal.body)
  if (d.action === 'hire') valid(d.recipient === proposal.recipient && /^[a-z0-9-]+$/.test(d.recipient))
  else if (d.action === 'meeting' && proposal.recipient === 'team') valid(!d.recipient)
  else if (d.action === 'hold') valid(!d.recipient)
  else if (d.action === 'escalate') valid(d.recipient === owner.id)
  else
    valid(
      d.recipient &&
        d.recipient !== d.employee &&
        employees.get(d.recipient)?.kind === 'ai' &&
        proposal.recipient === d.recipient,
    )
}

function dispatchHistory(c: Company, d: Dispatch, job: Job, ix: Index) {
  const attempts = ix.turns.get(d.id) ?? []
  const last = attempts.at(-1)
  const hasReads = attempts.some((t) => t.observation !== undefined)
  if (hasReads) {
    // A delivered direct task cannot be reassigned or repaired. Its receipts
    // remain verifiable even after the mandate changes or a model goes away.
    const actor = ix.employees.get(d.employee)
    valid(
      readableEvidence(d, job) &&
        actor &&
        (actor.revision !== d.profile || actor.model === d.model) &&
        job.updated === d.observed &&
        job.reason === d.outcome &&
        job.report &&
        ix.files.get(job.report)?.at === d.observed &&
        d.evidence.every((id) => (ix.files.get(id)?.at ?? Infinity) <= d.observed) &&
        d.created >= d.observed,
    )
  }
  let readCount = 0,
    failures = 0,
    sequence = 0,
    after = d.created
  let answer: string | undefined
  for (const t of attempts) {
    valid(t.employee === d.employee && t.model === d.model && t.hold && failures < 3)
    if (hasReads) {
      valid(t.started >= after && t.hold.at >= t.started && (t.ended === undefined || t.ended >= t.started))
      after = t.ended ?? t.started
    }
    if (t.status !== 'verified') {
      valid(t.response === undefined)
      if (t.status === 'running') valid(t === last && t.started === d.updated)
      else failures++
      continue
    }
    const response = dispatchResponse(t)
    if (t.observation === undefined) {
      valid(t === last && t.ended === d.updated)
      // A stripped read command is not a plain-text analyst answer.
      if (d.kind === 'analysis' && readableEvidence(d, job)) valid(!inspection(c, d, response))
      answer = response
      continue
    }
    const event = ix.reads.get(t.lease)
    valid(
      readCount < inspectionLimit &&
        event &&
        event.seq > sequence &&
        event.at === t.ended &&
        event.inspection?.digest === inspectionDigest(t) &&
        t.observation === inspection(c, d, response),
    )
    ix.reads.delete(t.lease)
    sequence = event.seq
    readCount++
  }
  valid(
    (!hasReads || d.updated >= after) &&
      (last?.status === 'running') === (d.state === 'running') &&
      (answer !== undefined) === (d.state === 'complete') &&
      (d.state !== 'failed' || last?.status === 'failed' || last?.status === 'unknown') &&
      (d.state !== 'waiting' || failures < 3) &&
      (d.state === 'failed' || d.state === 'canceled') === Boolean(d.failure) &&
      (d.state === 'running' ? d.lease === last?.lease : !d.lease),
  )
  if (answer !== undefined) dispatchResult(d, answer, ix)
  else valid(!d.action && !d.body && (d.kind !== 'judgment' || !d.recipient))
}

function management(c: Company, ix: Index) {
  const { jobs, owner, employees, files, dispatches } = ix
  const latest = new Map<string, number>()
  for (const [i, p] of (c.management ?? []).entries()) {
    const slot = policySlot(p)
    const prior = latest.get(slot)
    latest.set(slot, i)
    const manager = employees.get(p.manager)
    valid(
      !c.example &&
        p.revision === i + 1 &&
        p.author === owner.id &&
        !p.guidance?.includes('\0') &&
        time(p.at) &&
        manager?.kind === 'ai' &&
        p.profile > 0 &&
        p.profile <= manager.revision,
    )
    if (!p.enabled) {
      const previous = prior === undefined ? undefined : c.management?.[prior]
      valid(
        previous?.enabled &&
          p.manager === previous.manager &&
          p.profile === previous.profile &&
          p.guidance === previous.guidance &&
          p.allowMeetings === previous.allowMeetings &&
          p.objective === previous.objective,
      )
    }
  }
  const delegated = new Set<string>()
  const outcomes = new Set<string>()
  const followed = new Set<string>()
  for (const [i, d] of (c.dispatches ?? []).entries()) {
    const policy = c.management?.[d.policy - 1],
      job = jobs.get(d.work),
      actor = employees.get(d.employee)
    valid(
      d.id === `D-${i + 1}` &&
        policy?.enabled &&
        job &&
        actor?.kind === 'ai' &&
        d.profile > 0 &&
        d.profile <= actor.revision &&
        d.model !== offline &&
        time(d.created) &&
        time(d.updated) &&
        time(d.observed),
    )
    if (d.kind === 'judgment' && policy.guidance !== undefined) {
      valid(
        d.subject &&
          d.subject !== job.reviewer &&
          employees.get(d.subject)?.kind === 'ai' &&
          (d.stage === 'blocked' || d.subject === job.owner),
      )
    } else valid(d.subject === undefined)
    if (d.kind === 'interview') {
      // Reassignment can change the owner of a previously blocked job. Its
      // reviewer and collaborators stay fixed, as does a completed job's owner.
      valid(d.participants)
      const [original] = d.participants
      const roster = new Set([original, job.reviewer, ...job.collaborators])
      valid(
        d.participants.includes(d.employee) &&
          original !== job.reviewer &&
          employees.get(original)?.kind === 'ai' &&
          (d.stage === 'blocked' || original === job.owner) &&
          d.participants.join('/') === [...roster].join('/'),
      )
    } else valid(!d.participants)
    unique(d.evidence)
    if (job.kind === 'task') {
      const expected =
        d.stage === 'blocked'
          ? [job.source]
          : [job.source, job.report, ...latestTaskFiles(c, job).map((f) => f.id)]
      valid(d.evidence.join('/') === expected.join('/'))
    } else valid(d.evidence.length <= 5)
    for (const [k, id] of d.evidence.entries()) {
      const f = files.get(id)
      valid(
        f &&
          (k === 0
            ? (!f.work || f.work === d.work) &&
              f.name === (job.kind === 'task' ? 'task.txt' : job.kind ? 'brief.txt' : 'inventory.csv')
            : f.work === d.work && f.author !== owner.id),
      )
    }
    if (d.kind === 'judgment') {
      valid(d.employee === policy.manager && d.profile === policy.profile && d.created >= policy.at)
      if (d.parent) {
        // dispatchDigest also verifies the exact question, reply and authority.
        valid(
          job.kind === 'task' &&
            !followed.has(d.parent) &&
            Number(d.parent.slice(2)) <= i &&
            (!d.action || allowedDecision(c, d, d.action)),
        )
        followed.add(d.parent)
      } else {
        const key = `${policy.revision}/${job.kind ? job.id : ''}/${outcomeKey(c, d)}`
        valid(d.created === d.observed && !outcomes.has(key))
        outcomes.add(key)
        if (d.action === 'delegate' || d.action === 'interview') delegated.add(d.id)
      }
    } else {
      const parent = d.parent && dispatches.get(d.parent)
      valid(
        parent &&
          delegated.delete(parent.id) &&
          parent.action === (d.kind === 'interview' ? 'interview' : 'delegate') &&
          (!d.participants || policy.guidance === undefined || parent.subject === d.participants[0]) &&
          parent.updated === d.created &&
          parent.recipient === d.employee &&
          d.recipient === parent.employee &&
          parent.work === d.work &&
          parent.policy === d.policy &&
          parent.stage === d.stage &&
          parent.observed === d.observed &&
          parent.outcome === d.outcome &&
          parent.evidence.join('/') === d.evidence.join('/'),
      )
    }
    // Historical decisions retain their original evidence after a repair or
    // policy change. Pending work must still match the live assignment.
    if (d.state === 'waiting' || d.state === 'running') authorized(c, d)
    else valid(d.digest === dispatchDigest(c, d))
    dispatchHistory(c, d, job, ix)
  }
  valid(!delegated.size && !ix.reads.size)
  const responses = c.responses ?? []
  unique(responses.map((r) => r.dispatch))
  for (const reply of responses) {
    const d = dispatches.get(reply.dispatch)
    valid(
      d?.state === 'complete' &&
        d.action === 'escalate' &&
        d.recipient === owner.id &&
        reply.author === owner.id &&
        time(reply.at) &&
        reply.at >= d.updated &&
        reply.body.trim(),
    )
  }
}

function followUps(c: Company, { jobs, employees, owner }: Index) {
  const notes = c.followUps ?? []
  const reported = new Set(c.turns.filter((t) => t.mood).map((t) => `${t.employee}/${t.work}/${t.ended}`))
  const reviewed = new Set<string>()
  const observed = new Set<number>()
  let index = 0
  for (const event of c.events) {
    const evidence = event.followUp
    if (!evidence) {
      observed.add(event.at)
      continue
    }
    const note = notes[index++]
    valid(
      note &&
        event.actor === owner.id &&
        note.author === owner.id &&
        note.at === event.at &&
        note.employee === evidence.employee &&
        note.work === evidence.work &&
        note.source === evidence.source &&
        note.observed === evidence.observed &&
        note.observed <= note.at &&
        digest(note.body) === evidence.digest,
    )
    const job = jobs.get(note.work)
    valid(
      job &&
        job.created <= note.at &&
        employees.get(note.employee)?.kind === 'ai' &&
        observed.has(note.observed),
    )
    // A blocker may predate dispatch entirely. Its saved audit entry survives
    // repair or reassignment, while a self-report must also match a verified turn.
    const key = `${note.employee}/${note.work}/${note.observed}`
    if (note.source === 'reported') valid(reported.has(key))
    const observation = `${key}/${note.source}`
    valid(!reviewed.has(observation))
    reviewed.add(observation)
  }
  valid(index === notes.length)
}

// A recovered history is inert. Still require every recorded employee decision
// to agree with its own metered answer and the original named reviewer.
function checkApprovals(c: Company, { employees, memos, turns, owner }: Index) {
  const linked = new Map<string, string>()
  for (const [i, a] of (c.approvals ?? []).entries()) {
    valid(!c.example && a.id === `A-${i + 1}` && time(a.at) && time(a.updated) && a.updated >= a.at)
    unique(a.approvers.map((v) => v.id))
    const sent = a.state === 'accepted' || a.state === 'unknown'
    valid(
      (a.action === 'email') === !!a.from &&
        (!sent || a.action === 'email') &&
        (a.action === 'payment') === (a.cents !== undefined),
    )
    valid(a.action !== 'email' || a.state !== 'approved')
    if (a.source) {
      const m = memos.get(a.source)
      valid(a.action === 'email' && m?.mail && m.replyTo && !a.approvers.some((v) => v.id === m.author))
    }
    if (a.staffing) {
      const d = personnelSource(c, a.staffing)
      valid(
        a.action === 'task' &&
          d?.state === 'complete' &&
          (d.action === 'hire' || d.action === 'dismiss') &&
          d.action === a.target &&
          !a.approvers.some((v) => v.id === d.employee || v.id === d.recipient),
      )
    }
    const rejected = a.approvers.some((v) => v.decision === 'reject')
    valid(rejected === (a.state === 'rejected'))
    for (const v of a.approvers) {
      const e = employees.get(v.id)
      valid(e && e.revision >= v.revision && !!v.decision === !!v.reason)
      if (sent || a.state === 'approved') valid(v.decision === 'approve')
      if (v.id === owner.id) {
        valid(!v.question)
        if (v.decision)
          valid(
            c.events.some(
              (evt) =>
                evt.actor === 'runner' &&
                evt.description.startsWith(`${a.id} · `) &&
                evt.description.endsWith(` · Owner ${v.decision}`),
            ),
          )
        continue
      }
      if (!v.question) {
        valid(!v.decision)
        continue
      }
      const q = memos.get(v.question)
      valid(
        q?.state && q.review === a.id && q.recipient === v.id && q.author === owner.id && !linked.has(q.id),
      )
      linked.set(q.id, a.id)
      if (v.decision) {
        const raw = turns.get(q.id)?.[0]?.response
        valid(q.state === 'answered' && raw)
        const parsed = DecisionSchema.parse(JSON.parse(raw))
        valid(parsed.decision === v.decision && parsed.reason === v.reason)
      }
    }
  }
  for (const m of c.memos)
    if (m.review)
      valid(
        !m.mail &&
          !m.profile &&
          !m.evidence &&
          linked.get(m.replyTo ?? m.id) === m.review &&
          (!m.replyTo || turns.get(m.replyTo)?.[0]?.response === m.body),
      )
}

function messages(c: Company, { employees, owner, turns, memos, files, jobs }: Index) {
  const replies = Map.groupBy(
    c.memos.filter((m) => m.replyTo),
    (m) => m.replyTo,
  )
  const assessed = new Set<string>()
  const pending = new Set<string>()
  for (const [i, m] of c.memos.entries()) {
    valid(
      m.id === `M-${i + 1}` &&
        time(m.at) &&
        employees.has(m.author) &&
        (!m.recipient || employees.has(m.recipient)),
    )
    if (m.reads) valid(canReadForReply(m))
    if (m.kind === 'message') valid(m.recipient)
    if (m.pin) {
      const q = m.replyTo && memos.get(m.replyTo)
      valid(q && !q.mail && !q.profile && !q.review)
      const request = artRequest(q)
      valid(
        request
          ? request.slot === m.pin.slot
          : m.pin.slot === 'desk' &&
              m.pin.work &&
              'shapes' in m.pin.work &&
              canRedraw(c, m.author, Number(q.id.slice(2)) - 1),
      )
    }
    if (m.mail) {
      valid(
        m.kind === 'message' &&
          m.recipient &&
          !m.profile &&
          !m.evidence &&
          m.body.isWellFormed() &&
          !m.body.includes('\0'),
      )
      unique([m.author, m.recipient, ...m.mail.cc])
      valid(m.mail.cc.every((id) => employees.get(id)?.kind === 'ai'))
      if (m.mail.everyone) valid(m.mail.cc.length && !m.mail.parent && !m.state && !m.replyTo)
      if (!m.replyTo) valid(employees.get(m.recipient)?.kind === 'ai' && (!m.state || m.body.length <= 1200))
      if (m.mail.parent) {
        const prior = memos.get(m.mail.parent)
        const employee = m.replyTo ? m.author : m.recipient
        valid(prior && Number(prior.id.slice(2)) <= i && includesEmployee(prior, employee))
      }
    }
    if (m.triage) {
      const original = memos.get(m.triage)
      const key = `${m.triage}/${m.recipient}`
      valid(
        original?.mail &&
          !original.replyTo &&
          original.at === m.at &&
          Number(original.id.slice(2)) <= i &&
          m.recipient &&
          includesEmployee(original, m.recipient) &&
          !(original.state && original.recipient === m.recipient) &&
          !assessed.has(key) &&
          m.state &&
          !m.profile &&
          !m.replyTo &&
          !m.review &&
          !m.evidence &&
          !m.mail &&
          m.body === `Review ${original.id}`,
      )
      assessed.add(key)
    }
    if (m.profile) valid(m.state && !m.evidence && !m.replyTo)
    if (m.evidence) {
      const evidence = files.get(m.evidence)
      const actor = m.replyTo ? m.author : m.recipient
      valid(
        evidence?.work &&
          ['draft-v1.txt', 'draft-v2.txt', 'stock.csv', 'result.md'].includes(evidence.name) &&
          (actor === evidence.author || actor === jobs.get(evidence.work)?.reviewer),
      )
    }
    if (m.replyTo) {
      const q = memos.get(m.replyTo)
      valid(
        q?.state === 'answered' &&
          m.kind === 'message' &&
          m.author === q.recipient &&
          m.recipient === owner.id &&
          q.evidence === m.evidence &&
          q.review === m.review &&
          !!q.mail === !!m.mail,
      )
      if (m.mail) {
        const attempt = turns.get(q.id)?.[q.reads ?? 0]
        valid(
          m.mail.parent === q.id &&
            m.mail.subject === q.mail?.subject &&
            !m.mail.cc.length &&
            attempt?.response === m.body &&
            attempt.ended === m.at,
        )
      }
    } else valid(m.author === owner.id)
    if (!m.state) {
      valid(!m.model && !m.failure && (!m.evidence || m.replyTo))
      continue
    }
    valid(
      !c.example &&
        !m.replyTo &&
        m.kind === 'message' &&
        m.recipient &&
        employees.get(m.recipient)?.kind === 'ai' &&
        m.model &&
        m.model !== offline,
    )
    const attempts = turns.get(m.id) ?? []
    const count = m.reads ?? 0
    const t = attempts[count]
    valid(attempts.length >= count && attempts.length <= count + 1)
    for (const [index, attempt] of attempts.entries()) {
      valid(
        attempt.employee === m.recipient &&
          attempt.model === m.model &&
          index < count === !!attempt.readReceipt,
      )
      if (index) {
        const ended = attempts[index - 1].ended
        valid(ended !== undefined && attempt.started >= ended)
      }
    }
    if (m.mail && m.state !== 'answered') valid(!t?.response)
    valid((replies.get(m.id)?.length ?? 0) === (m.state === 'answered' && !m.triage && !m.context ? 1 : 0))
    if (m.state === 'waiting' || m.state === 'running') {
      const employee = employees.get(m.recipient)
      const key =
        m.triage || m.context ? `assessment/${m.id}` : m.profile ? `profile/${m.recipient}` : m.recipient
      valid(
        !pending.has(key) &&
          !c.paused &&
          !c.allHands &&
          c.models.includes(m.model) &&
          employee &&
          !employee.paused &&
          !employee.archived &&
          employee.model === m.model,
      )
      pending.add(key)
    }
    if (m.state === 'answered')
      valid(
        t?.status === 'verified' &&
          t.ended !== undefined &&
          t.ended - t.started <= replyTimeoutMs(m) &&
          withinTurn(t, writingLimits.output),
      )
    else if (m.state === 'waiting') valid(!t && (!m.evidence || m.reads))
    else if (m.state === 'running') valid(t?.status === 'running')
    else valid((m.state === 'canceled' && !t) || t?.status === 'unknown' || t?.status === 'failed')
  }
}

// Re-run only the pure finish checks on private records. This validates model
// proposals, independent authors, figures, correction decisions and review text
// even when someone has supplied a new digest for altered bytes.
function verifyOutputs(
  c: Company,
  j: Job,
  src: Artifact,
  people: Employee[],
  attempts: Turn[],
  outputs: Artifact[],
) {
  const verified = attempts.filter((t) => t.status === 'verified')
  valid(verified.length === outputs.length)
  const links = [j.firstDraft, j.feedback, j.report, j.result].filter((id) => id !== undefined)
  const offset = outputs.length - links.length
  valid(offset >= 0 && (!j.kind || !offset))
  for (const [i, f] of outputs.entries()) {
    valid(f.author === verified[i].employee && f.at === verified[i].ended)
    valid(i < offset ? f.name === 'stock.csv' : f.id === links[i - offset])
  }
  if (!links.length) return
  const job: Job = {
    ...j,
    stage: 'prepare',
    source: 'F-1',
    report: undefined,
    result: undefined,
    feedback: undefined,
    firstDraft: undefined,
  }
  const active = people.map((e) => ({ ...e, archived: false, paused: false }))
  const shadow: Company = {
    ...c,
    paused: false,
    allHands: false,
    employees: active,
    files: [{ ...src, id: 'F-1' }],
    jobs: [job],
    turns: [],
  }
  // Northstar can have a report from before its simulated order was placed.
  if (
    c.example &&
    c.incoming &&
    j.target !== undefined &&
    outputs[offset].body === report(inventory(src.body, j.target))
  )
    shadow.incoming = 0
  const references = [src.id, ...links]
  for (const [i, expected] of outputs.slice(offset).entries()) {
    const stored = verified[i + offset]
    const turn: Turn = { ...stored, status: 'running', ended: undefined }
    job.lease = turn.lease
    const actor = active.find((e) => e.id === turn.employee)
    valid(actor && actor.id === assignee(job))
    shadow.models = [turn.model]
    for (const e of active) if (e.kind === 'ai') e.model = turn.model
    shadow.turns = j.kind ? [...attempts.slice(0, attempts.indexOf(stored)), turn] : [turn]
    // Older four-claim briefs could end with a revision refusal because a
    // connection check consumed a slot. Replay that final review under its
    // original quota without changing a real receipt or reopening the job.
    if (j.kind === 'writing' && expected.name === 'review.txt' && attempts.length <= writingLimits.turns)
      shadow.turns = shadow.turns.map((t) => (confirmedPreflight(t) ? { ...t, interrupted: undefined } : t))
    advance(shadow, { type: 'finish', lease: turn.lease, output: turn.response }, expected.at)
    const made = shadow.files.at(-1)
    valid(
      turn.status === 'verified' && made && made.name === expected.name && made.author === expected.author,
    )
    if (made.name.endsWith('.txt') && made.author === j.reviewer) {
      // Reviewers may have changed their display names since signing. Rebind
      // only the two generated evidence lines from the small replay file list.
      const lines = made.body.slice(actor.name.length).split('\n')
      for (let k = lines.length - 2; k < lines.length; k++)
        lines[k] = lines[k].replace(/ F-(\d+) ·/, (_, n) => ` ${references[Number(n) - 1]} ·`)
      const body = lines.join('\n')
      function signed(text: string) {
        const name = expected.body.slice(0, -text.length)
        return (
          expected.body.endsWith(text) &&
          (name === actor?.name ||
            (name.length > 0 &&
              name.length <= 180 &&
              c.events.some(
                (e) => e.actor === 'runner' && e.description === `${name} started review · ${j.id}`,
              )))
        )
      }
      // Schema-1 reviews saved before the Library omitted the target citation.
      valid(
        signed(body) ||
          (!j.kind && !j.targetVersion && signed(body.replace('Target supplied for this assignment.\n', ''))),
      )
    } else valid(made.body === expected.body)
  }
  valid((job.stage === 'complete') === (j.stage === 'complete'))
}

// A saved tool observation is inert text. Never execute a call or reconstruct
// a local tool grant while checking historical attempts.
function verifyTask(c: Company, j: Job, src: Artifact, attempts: Turn[], outputs: Artifact[], ix: Index) {
  const complete = j.stage === 'complete'
  valid(
    ['prepare', 'blocked', 'vetoed', 'complete'].includes(j.stage) &&
      j.attempts === attempts.length &&
      !j.workflow &&
      !j.collaborators.length &&
      j.target === undefined &&
      !j.result &&
      !j.firstDraft &&
      !j.feedback &&
      src.name === 'task.txt' &&
      src.work === j.id &&
      src.body.trim() &&
      src.body.length <= 4000 &&
      src.body.isWellFormed() &&
      !src.body.includes('\0') &&
      !!j.report === complete &&
      outputs.filter((f) => !f.taskFile).length === Number(complete),
  )
  const task: Job = {
    ...j,
    stage: 'prepare',
    report: undefined,
    consult: undefined,
    contextBreaks: undefined,
  }
  const history: Turn[] = []
  const saved: Artifact[] = []
  const last = attempts.at(-1)
  let asked: Turn | undefined
  let start = 0
  let split = 0
  for (const [index, t] of attempts.entries()) {
    // Reconstruct each save against the drafts visible at the time. A
    // later role change cannot retroactively disallow an earlier append.
    const boundary = j.contextBreaks?.[split]
    if (boundary?.after === index) {
      valid(boundary.files === saved.length)
      task.contextBreaks = [boundary]
      start = history.length
      asked = undefined
      split++
    }
    if (t.status === 'verified') recordedPlan(t)
    valid(t.model !== offline && (t === last || t.status !== 'running'))
    if (t.replyTo) {
      // Lookups and the final answer all point to the same question. Each
      // continuation must follow the previous receipt on this job.
      const previous = attempts[index - 1]
      valid(
        asked?.lease === t.replyTo &&
          asked.contact &&
          asked.contact.route !== 'human' &&
          previous?.ended !== undefined &&
          previous.ended <= t.started &&
          !t.contact &&
          t.employee === asked.contact.recipient &&
          t.taskProfile === asked.contact.profile &&
          t.model === asked.contact.model &&
          (t.status !== 'running' || j.consult?.request === asked.lease),
      )
      if (t.status === 'verified') {
        valid(t.ended !== undefined && t.ended >= t.started)
        validateConsultAnswer(t, t.ended, t.observation, taskWindow(history, j.id).remaining)
        history.push(t)
      } else valid(t.response === undefined)
      if (!t.observation && t.status !== 'running') asked = undefined
      continue
    }
    // The owner may resume after cancellation or reassignment. A previous
    // question cannot receive more replies after another attempt begins.
    asked = t.contact ? t : undefined
    if (t.contact) {
      const peer = ix.employees.get(t.contact.recipient)
      valid(
        t.status === 'verified' &&
          t.response &&
          questionText(t.response, t.contact) &&
          t.observation === `Asked ${t.contact.recipient}.` &&
          peer &&
          (peer.kind === 'human') === (t.contact.route === 'human') &&
          peer.id !== t.employee &&
          peer.revision >= t.contact.profile &&
          (peer.revision !== t.contact.profile || matchesDesk(peer, t.contact)) &&
          (peer.kind === 'human'
            ? t.contact.model === offline
            : t.contact.model !== offline && sameChannel(t.model, t.contact.model)),
      )
    } else if (t.observation && t.response?.trim().startsWith('@tools/ask ')) {
      // Repeat questions may reuse only the answer actually returned on
      // this work item. Older custom scripts named ask returned JSON.
      if (
        !t.observation.startsWith('{"tool":"ask",') &&
        !t.observation.startsWith('Question not delivered.')
      ) {
        valid(t.hold && previousAnswer(c, history.slice(start), t) === t.observation)
      }
    }
    if (t.status !== 'verified') continue
    valid(t.ended !== undefined && t.ended >= t.started)
    // Reassignment can change the assignee between calls. Reconstruct each
    // historical actor without requiring their model to still be installed.
    const actor = ix.employees.get(t.employee)
    valid(actor?.kind === 'ai')
    task.owner = actor.id
    const shadow: Company = {
      ...c,
      jobs: [task],
      files: [src, ...saved],
      turns: history,
      employees: [ix.owner, { ...actor, model: t.model, archived: false }],
      models: [t.model],
    }
    const turn: Turn = { ...t, status: 'running', observation: undefined }
    // Single-line calls to earlier custom tools called save or append
    // produced plain tool observations and never created company artifacts.
    const legacyTool =
      t.observation &&
      /^\{"tool":"(?:save|append)",/.test(t.observation) &&
      !/[\r\n]/.test(t.response?.trim() ?? '')
    const writing = t.response && isTaskFileCommand(t.response) && !legacyTool
    if (writing) valid(t.hold && !t.contact)
    finishTask(shadow, task, turn, t.ended, writing ? undefined : t.observation)
    history.push(turn)
    if (writing && shadow.files.length === saved.length + 1) {
      valid(t.observation && t.observation === turn.observation)
    } else if (writing) {
      const f = outputs[saved.length]
      const replay = shadow.files.at(-1)
      valid(
        f?.taskFile &&
          f.taskFile === replay?.taskFile &&
          f.name === replay.name &&
          f.author === actor.id &&
          f.at === t.ended &&
          f.body === replay.body &&
          t.observation === taskFileReceipt(f),
      )
      saved.push(f)
    } else if (t.observation === undefined) {
      const result = outputs[saved.length]
      valid(
        complete &&
          t === last &&
          actor.id === j.owner &&
          !result.taskFile &&
          result.id === j.report &&
          result.name === 'result.md' &&
          result.author === j.owner &&
          result.at === t.ended &&
          result.body === shadow.files.at(-1)?.body,
      )
    }
  }
  if (j.consult) valid(pendingConsult(c, j).request === asked)
  valid((task.stage === 'complete') === complete && saved.length + Number(complete) === outputs.length)
}

function assignments(c: Company, ix: Index) {
  const { employees, files, workflows, jobs, owner } = ix
  const ai = (id: string, active: boolean) => {
    const e = employees.get(id)
    valid(e?.kind === 'ai' && (!active || !e.archived))
    return e
  }
  for (const [i, w] of c.workflows.entries()) {
    const current = w === c.workflows.at(-1)
    const src = files.get(w.source)
    valid(
      w.revision === i + (c.example ? 5 : 1) &&
        time(w.published) &&
        ai(w.owner, current) !== ai(w.reviewer, current) &&
        src?.name === 'inventory.csv' &&
        !src.work,
    )
    inventory(src.body, w.target ?? 0)
    valid(!w.detached || w.library)
    if (w.library) valid(!c.example && src.at <= w.published && w.published - src.at <= 86_400_000)
  }
  const dates = new Set(c.jobs.map((j) => j.occurrence))
  const observations = new Set<string>()
  for (const event of c.events) {
    const read = event.unchanged
    if (!read) continue
    const prior = jobs.get(read.work)
    const w = prior && workflows.get(prior.workflow)
    const source = files.get(read.source)
    const original = prior && files.get(prior.source)
    const day = `weekday-${read.date}`
    valid(
      event.actor === 'runner' &&
        !dates.has(day) &&
        !observations.has(read.source) &&
        w?.library &&
        w.weekdays &&
        prior?.stage === 'complete' &&
        prior.updated <= event.at &&
        prior.owner === w.owner &&
        source?.name === 'inventory.csv' &&
        !source.work &&
        source.id !== w.source &&
        source.at <= event.at &&
        event.at - source.at <= 86_400_000 &&
        original &&
        sameObservation(original.body, source.body),
    )
    dates.add(day)
    observations.add(source.id)
  }
  const seed = c.example ? jobs.get('W-42') : undefined
  valid(!c.example || seed)
  const ordered = seed?.stage === 'ordered'
  valid(c.incoming === (ordered ? 4 : 0) && c.spent === (ordered ? 4800 : 0))
  for (const j of c.jobs) {
    const active = isOpen(j)
    const writer = ai(j.owner, active)
    unique(j.collaborators)
    for (const id of j.collaborators) ai(id, active)
    const src = files.get(j.source),
      attempts = ix.turns.get(j.id) ?? [],
      outputs = ix.outputs.get(j.id) ?? []
    valid(src && src.author === (j.origin?.by ?? owner.id) && (!src.work || src.work === j.id))
    valid(!j.lease || attempts.some((t) => t.lease === j.lease && t.status === 'running'))
    valid(!j.consult || j.kind === 'task')
    validateBreaks(c, j, attempts, outputs)
    if (j.localResume) validateLocalResume(c, j, writer, attempts, outputs)
    if (j.kind === 'task') {
      valid(!c.example && j.reviewer === owner.id && !j.awaitingSource)
      verifyTask(c, j, src, attempts, outputs, ix)
      continue
    }
    const reviewer = ai(j.reviewer, active)
    valid(writer !== reviewer)
    if (j.workflow) {
      const w = workflows.get(j.workflow)
      valid(
        w &&
          w.reviewer === j.reviewer &&
          (src.work || w.source === src.id) &&
          (w.target === undefined || j.target === w.target),
      )
      if (w.library) {
        valid(src.work === j.id && !j.kind)
        if (!j.awaitingSource) {
          const original = files.get(w.source)
          valid(original && sameItem(inventory(src.body, 0), inventory(original.body, 0)))
        }
      }
    }
    if (j.awaitingSource)
      valid(
        workflows.get(j.workflow)?.library &&
          !src.body &&
          !j.targetVersion &&
          !attempts.length &&
          !outputs.length &&
          !j.report &&
          !j.result &&
          (j.stage === 'blocked' || j.stage === 'vetoed'),
      )
    if (j === seed) {
      const f = outputs[0]
      valid(
        ['approval', 'ordered', 'declined', 'vetoed'].includes(j.stage) &&
          src.body === sample &&
          src.name === 'inventory.csv' &&
          j.target === 12 &&
          j.workflow === 5 &&
          !j.kind &&
          !j.result &&
          !j.feedback &&
          !j.firstDraft &&
          !attempts.length &&
          outputs.length === 1 &&
          f.id === j.report &&
          f.name === 'stock.csv' &&
          f.author === j.owner &&
          f.body === report(inventory(sample, 12)),
      )
      continue
    }
    valid(!['approval', 'ordered', 'declined'].includes(j.stage))
    if (j.kind) {
      valid(
        !c.example &&
          !j.workflow &&
          j.target === undefined &&
          j.stage !== 'target' &&
          src.name === 'brief.txt' &&
          src.work === j.id &&
          src.body.trim() &&
          src.body.length <= 4000 &&
          attempts.filter((t) => !confirmedPreflight(t)).length <= writingLimits.turns &&
          Boolean(j.firstDraft) === Boolean(j.feedback),
      )
    } else
      valid(
        src.name === 'inventory.csv' &&
          !j.feedback &&
          !j.firstDraft &&
          (j.target === undefined
            ? (j.awaitingSource || ['target', 'vetoed'].includes(j.stage)) && !j.report
            : j.stage !== 'target'),
      )
    valid(
      (j.stage !== 'complete' || j.result) &&
        (j.stage !== 'review' || j.report) &&
        (j.stage !== 'prepare' || !j.report) &&
        (!j.result ||
          (j.report && (j.stage === 'complete' || (j.kind && ['blocked', 'vetoed'].includes(j.stage))))),
    )
    verifyOutputs(c, j, src, [owner, writer, reviewer], attempts, outputs)
  }
}

export function validateSnapshot(input: unknown, request?: string) {
  const c = CompanySchema.parse(input)
  walkingOwner(c)
  const ix = index(c)
  if (c.shopify) {
    unique(c.shopify)
    for (const id of c.shopify) {
      const e = ix.employees.get(id)
      valid(
        e &&
          e.kind === 'ai' &&
          !e.archived &&
          c.models.includes(e.model) &&
          planModel(e.model)?.source === 'codex',
      )
    }
  }
  valid(c.revision > 0 && c.events.length === c.revision)
  unique(c.events.map((e) => e.request))
  valid(
    c.events.every(
      (e, i) =>
        e.seq === i + 1 &&
        e.request !== request &&
        time(e.at) &&
        (!e.roleBrief || (e.actor === 'runner' && ix.memos.get(e.roleBrief)?.profile)) &&
        (e.actor === ix.owner.id || e.actor === 'runner'),
    ),
  )
  targetHistory(c, ix)
  validateHistory(c)
  ledger(c, ix)
  management(c, ix)
  checkMeetings(c)
  followUps(c, ix)
  messages(c, ix)
  checkAttention(c)
  validateChecklist(c)
  schedules(c, true)
  verifyEvents(c)
  checkApprovals(c, ix)
  checkPersonnel(c)
  assignments(c, ix)
  return c
}
