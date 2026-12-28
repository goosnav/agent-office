import { check } from './records'
import {
  authorizeMeeting,
  defaultMeetingLimit,
  isMeetingOpen,
  meetingDeadline,
  meetingEvidence,
  meetingLimit,
  meetingReceipt,
  meetingSpeaker,
  noteReceipt,
  readSpeech,
} from './meetings'
import { currentMandate } from './organization'
import { human, offline } from './team'
import type { Company } from './types'
import { writingLimits } from './writing'

function valid(value: unknown): asserts value {
  check(value, 'Inconsistent meeting record. Open a verified backup.')
}

// Validate a read-only import without replaying the conversation or asking a model.
export function checkMeetings(c: Company) {
  const rooms = c.meetings ?? []
  const receipts = c.events.filter((e) => /^(?:Owner remark|Called meeting) · R-\d+ · /.test(e.description))
  const events = new Map(receipts.map((e) => [e.description, e]))
  valid(events.size === receipts.length)
  if (!rooms.length) {
    valid(!events.size && !c.dispatches?.some((d) => d.action === 'meeting'))
    return
  }
  valid(!c.example)
  const people = new Map(c.employees.map((e) => [e.id, e]))
  const jobs = new Map(c.jobs.map((j) => [j.id, j]))
  const actions = new Map((c.dispatches ?? []).filter((d) => d.action === 'meeting').map((d) => [d.id, d]))
  const calls = Map.groupBy(
    c.turns.filter((t) => t.work.startsWith('R-')),
    (t) => t.work,
  )
  const attending = new Set<string>()
  const owner = human(c).id
  function receipt(text: string, at: number) {
    const e = events.get(text)
    valid(e && e.at === at && e.actor === owner)
    events.delete(text)
    return e.seq
  }
  for (const [i, m] of rooms.entries()) {
    const members = [m.chair, ...m.guests]
    valid(
      m.id === `R-${i + 1}` &&
        members.length === new Set(members).size &&
        m.profiles.length === members.length,
    )
    valid(m.created <= m.updated && Number.isFinite(new Date(m.updated).getTime()))
    for (const [index, p] of m.profiles.entries()) {
      const e = people.get(p.employee)
      valid(
        members[index] === p.employee &&
          e?.kind === 'ai' &&
          p.profile > 0 &&
          p.profile <= e.revision &&
          p.model !== offline,
      )
    }
    const job = m.work ? jobs.get(m.work) : undefined
    if (m.work) {
      valid(job && m.stage && m.observed !== undefined && m.observed <= m.created)
      if (job.kind === 'task') valid(m.evidence === meetingEvidence(job, m))
      else if (m.evidence)
        valid(
          c.files.some(
            (f) =>
              f.id === m.evidence &&
              f.work === m.work &&
              f.author === job.reviewer &&
              f.name === 'review.txt',
          ),
        )
      if (m.stage === 'complete') valid(job.stage === 'complete' && m.evidence === meetingEvidence(job, m))
    } else valid(!m.stage && m.observed === undefined && !m.evidence)
    let recorded = 0
    if (m.origin) {
      valid(m.limit === undefined || m.limit === defaultMeetingLimit)
      const parent = actions.get(m.origin)
      valid(
        parent &&
          job &&
          parent.state === 'complete' &&
          parent.kind === 'judgment' &&
          parent.updated === m.created &&
          parent.employee === m.chair &&
          parent.work === m.work &&
          parent.observed === m.observed &&
          parent.stage === m.stage &&
          parent.body === m.agenda &&
          parent.profile === m.profiles[0].profile &&
          parent.model === m.profiles[0].model,
      )
      const policy = c.management?.[parent.policy - 1]
      valid(
        policy?.allowMeetings &&
          policy.enabled &&
          (!isMeetingOpen(m) || policy === currentMandate(c, parent)),
      )
      const participants = new Set([parent.subject, job.reviewer, ...job.collaborators])
      valid(m.guests.every((id) => participants.has(id)))
      valid(
        parent.recipient ? m.guests.length === 1 && m.guests[0] === parent.recipient : m.guests.length > 1,
      )
      actions.delete(m.origin)
    } else {
      recorded = receipt(meetingReceipt(c, m), m.created)
    }
    const turns = calls.get(m.id) ?? []
    const running = m.state === 'running'
    const endedEarly = m.state === 'canceled' || m.state === 'failed'
    const count = m.lines.length
    const done = m.limit ? m.lines.at(-1)?.next === '' : count === meetingLimit(m)
    valid((m.state === 'complete') === done && turns.length <= meetingLimit(m))
    valid(!m.lines.slice(0, -1).some((line) => line.next === ''))
    valid(!m.notes || m.limit)
    let prior = m.created,
      position = 0
    for (const [index, note] of (m.notes ?? []).entries()) {
      valid(note.after >= position && note.after <= turns.length)
      valid(note.at >= prior && note.at <= m.updated && note.at < meetingDeadline(m))
      // Remarks arriving in flight follow the already-started call, even if
      // that call was subsequently interrupted or ended the meeting.
      valid(!note.after || turns[note.after - 1].started <= note.at)
      valid(!turns[note.after] || note.at <= turns[note.after].started)
      const seq = receipt(noteReceipt(m, index), note.at)
      valid(seq > recorded)
      recorded = seq
      prior = note.at
      position = note.after
    }
    valid(!!m.failure === endedEarly && !!m.lease === running)
    valid(turns.length === count + (running ? 1 : 0) || (endedEarly && turns.length === count + 1))
    if (m.state === 'failed') valid(turns.length === count + 1)
    if (isMeetingOpen(m)) {
      valid(authorizeMeeting(c, m))
      for (const id of members) {
        valid(!attending.has(id))
        attending.add(id)
      }
    }
    let after = m.created
    for (const [index, t] of turns.entries()) {
      const member = m.profiles.find((p) => p.employee === meetingSpeaker(m, index))
      valid(
        member &&
          t.employee === member.employee &&
          t.model === member.model &&
          t.hold &&
          t.started >= after &&
          t.started < meetingDeadline(m),
      )
      const line = m.lines[index]
      if (!line) {
        valid(t.response === undefined)
        valid(
          running
            ? t.status === 'running' && t.lease === m.lease
            : t.status === 'failed' || t.status === 'unknown',
        )
        continue
      }
      const reply = readSpeech(m, index, t.response)
      valid(
        t.status === 'verified' &&
          !t.interrupted &&
          t.input &&
          t.input <= writingLimits.context &&
          t.output &&
          t.output <= writingLimits.output &&
          line.employee === t.employee &&
          line.at === t.ended &&
          line.at >= t.started &&
          line.at - t.started <= writingLimits.seconds * 1000 &&
          line.at <= m.updated &&
          line.at < meetingDeadline(m) &&
          reply &&
          reply.body === line.body &&
          reply.next === line.next,
      )
      after = line.at
    }
    if (m.state === 'complete') valid(after === m.updated)
  }
  valid(!actions.size && !events.size)
}
