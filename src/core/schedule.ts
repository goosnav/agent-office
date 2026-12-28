import { type Calendar, dueOccurrences, nextOccurrence } from './calendar'
import { check } from './records'
import { type ScheduleCommand, scheduleCommands, type ScheduleEvent } from './scheduleTypes'
import { availableForInternalWork, human, person } from './team'
import type { Company } from './types'

export type Schedule = Extract<ScheduleEvent, { action: 'save' }> & {
  version: number
  paused: boolean
  through?: number
  last?: string
}
type Run = Extract<ScheduleEvent, { action: 'run' }>
const stale = 'This schedule changed. Check the next runs and try again.'
const invalid = 'Inconsistent task schedule. Open a verified copy.'
const localDay = (rule: Calendar, at: number) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: rule.zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
export const scheduleKey = (s: Schedule, latest: number) => `schedule/${s.id}/${localDay(s.calendar, latest)}`

// A time edit must not repeat a day already consumed, even if the clock goes back.
export function firstRun(rule: Calendar, now: number, through?: number) {
  const next = nextOccurrence(rule, Math.max(now, through ?? now))
  return through !== undefined && localDay(rule, next) === localDay(rule, through)
    ? nextOccurrence(rule, next)
    : next
}

export function scheduleDescription(e: ScheduleEvent) {
  switch (e.action) {
    case 'save':
      return `Scheduled ${e.id} for ${e.owner} · ${e.calendar.cadence} ${e.calendar.time} ${e.calendar.zone}`
    case 'run':
      return `${e.id} · Assigned ${e.work}${e.count > 1 ? ` · Combined ${e.count} due times` : ''}`
    case 'suspend':
      return 'Schedules paused on transfer'
    case 'pause':
      return `Paused schedule ${e.id}`
    case 'cancel':
      return `Canceled schedule ${e.id}`
    case 'skip':
      return `Skipped next run · ${e.id}`
    case 'resume':
      return `Resumed schedule ${e.id}`
  }
}

// Only explicit owner commands publish schedules. Reconstruct the same read
// model from the journal in the app, the scheduler and offline verification.
export function schedules(c: Company, verify = false) {
  const active = new Map<string, Schedule>()
  const work = verify ? new Map(c.jobs.map((j) => [j.id, j])) : undefined
  const seen = new Set<string>()
  for (const event of c.events) {
    const e = event.schedule
    if (!e) continue
    const { at, seq: version } = event
    if (verify)
      check(
        !c.example &&
          event.actor === (e.action === 'run' ? 'runner' : human(c).id) &&
          (e.action === 'suspend'
            ? /^Opened a (paused company|read-only backup)/.test(event.description)
            : event.description === scheduleDescription(e)),
        invalid,
      )
    if (e.action === 'suspend') {
      for (const s of active.values()) {
        s.paused = true
        s.version = version
      }
      continue
    }
    const s = active.get(e.id)
    if (e.action === 'save') {
      if (verify) {
        const employee = c.employees.find((p) => p.id === e.owner)
        check(
          (s ? s.owner === e.owner : e.id === `S-${version}`) &&
            employee?.kind === 'ai' &&
            e.profile <= employee.revision &&
            e.calendar.zone === c.zone &&
            firstRun(e.calendar, at, s?.through) === e.next,
          invalid,
        )
      }
      active.set(e.id, { ...e, version, paused: false, through: s?.through, last: s?.last })
      continue
    }
    check(s, invalid)
    s.version = version
    switch (e.action) {
      case 'pause':
        check(!s.paused, invalid)
        s.paused = true
        break
      case 'cancel':
        active.delete(s.id)
        break
      case 'resume':
        check(s.paused && (!verify || e.next === firstRun(s.calendar, at, s.through)), invalid)
        s.paused = false
        s.next = e.next
        break
      case 'skip':
        check(!s.paused && (!verify || e.next === nextOccurrence(s.calendar, Math.max(s.next, at))), invalid)
        s.through = s.next <= at ? dueOccurrences(s.calendar, s.next, at).latest : s.next
        s.next = e.next
        break
      case 'run':
        if (work) {
          check(!s.paused && s.next === e.first && s.next <= at, invalid)
          const due = dueOccurrences(s.calendar, s.next, at)
          const j = work.get(e.work)
          const source = j && c.files[Number(j.source.slice(2)) - 1]
          check(
            e.latest === due.latest &&
              e.count === due.count &&
              e.next === due.next &&
              !seen.has(e.work) &&
              j?.kind === 'task' &&
              j.created === at &&
              j.occurrence === scheduleKey(s, e.latest) &&
              source?.body === s.brief &&
              source.work === j.id &&
              source.at === at &&
              (j.owner === s.owner ||
                c.events.some((r) => r.seq > version && r.description.startsWith(`Reassigned ${j.id} to `))),
            invalid,
          )
          seen.add(e.work)
        }
        s.through = e.latest
        s.next = e.next
        s.last = e.work
    }
  }
  if (verify) {
    for (const j of c.jobs) if (j.occurrence.startsWith('schedule/')) check(seen.has(j.id), invalid)
    for (const s of active.values())
      check(
        c.employees.some((p) => p.id === s.owner && !p.archived),
        invalid,
      )
  }
  return [...active.values()]
}

export function scheduleWait(c: Company, s: Schedule) {
  const e = person(c, s.owner)
  const prefix = s.paused ? 'Schedule paused. ' : ''
  if (!availableForInternalWork(c, e))
    return prefix + (e.paused ? 'Employee paused' : 'Reconnect the employee’s model.')
  if (e.revision !== s.profile) return `${prefix}Employee changed. Review and save the schedule again.`
  if (s.paused) return 'Schedule paused'
  const last = s.last && c.jobs.find((j) => j.id === s.last)
  if (last && last.stage !== 'complete' && last.stage !== 'vetoed') return `Waiting for ${last.id}`
}

function checkEmployee(c: Company, owner: string, profile: number) {
  const e = person(c, owner)
  check(e.revision === profile, 'The employee changed. Review the profile before scheduling.')
  check(availableForInternalWork(c, e), 'Activate this employee and connect a model before scheduling.')
}

export function controlSchedule(c: Company, x: ScheduleCommand, at: number): ScheduleEvent {
  check(!c.example && !c.reviewOnly, 'Use a working company to schedule assignments.')
  const list = schedules(c)
  if (x.type === 'scheduleTask') {
    const parsed = scheduleCommands[0].safeParse(x)
    check(parsed.success, 'Check the schedule and provide a task without credentials.')
    const { owner, profile, brief, calendar, next, replace } = parsed.data
    const s = list.find((item) => item.id === replace?.id)
    check(!replace || (s && s.version === replace.version && s.owner === owner), stale)
    checkEmployee(c, owner, profile)
    check(calendar.zone === c.zone && firstRun(calendar, at, s?.through) === next, stale)
    check(
      !list.some(
        (other) =>
          other !== s &&
          other.owner === owner &&
          other.brief === brief &&
          other.calendar.time === calendar.time &&
          other.calendar.cadence === calendar.cadence &&
          other.calendar.weekday === calendar.weekday,
      ),
      'That employee already has this schedule.',
    )
    return { action: 'save', id: s?.id ?? `S-${c.revision + 1}`, owner, profile, brief, calendar, next }
  }
  check(scheduleCommands[1].safeParse(x).success, stale)
  const { id, action } = x
  const s = list.find((v) => v.id === id)
  check(s && s.version === x.version, stale)
  if (action === 'cancel') return { id, action }
  if (action === 'resume') {
    checkEmployee(c, s.owner, s.profile)
    const next = firstRun(s.calendar, at, s.through)
    check(s.paused && next === x.next, stale)
    return { id, action, next }
  }
  check(!s.paused, stale)
  if (action === 'pause') return { id, action }
  return { id, action, next: nextOccurrence(s.calendar, Math.max(at, s.next)) }
}

export function nextSchedule(c: Company) {
  if (c.example || c.paused || c.allHands || c.reviewOnly) return
  let first: Schedule | undefined
  for (const s of schedules(c)) {
    if (!s.paused && (!first || s.next < first.next) && !scheduleWait(c, s)) first = s
  }
  return first
}

export function dueSchedule(c: Company, at: number) {
  const first = nextSchedule(c)
  if (first && first.next <= at) return first
}

export function scheduleRun(c: Company, id: string, version: number, at: number) {
  const s = dueSchedule(c, at)
  check(s && s.id === id && s.version === version, stale)
  const due = dueOccurrences(s.calendar, s.next, at)
  return { s, due, occurrence: scheduleKey(s, due.latest) }
}

export function scheduledTime(c: Company, work: string): Run | undefined {
  for (const event of c.events)
    if (event.schedule?.action === 'run' && event.schedule.work === work) return event.schedule
}
