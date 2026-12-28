import { useEffect, useState } from 'react'
import { type Calendar, nextOccurrence, validCalendar } from '../core/calendar'
import { privateContent } from '../core/portable'
import { firstRun, type Schedule, schedules, scheduleWait, scheduledTime } from '../core/schedule'
import { availableForInternalWork, person } from '../core/team'
import type { Job } from '../core/types'
import { desktop } from './client'
import { Glyph } from './Glyph'
import { Heading, modelName, useOffice } from './shared'
import './schedules.css'

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const frequencies = { daily: 'Daily', weekdays: 'Weekdays', weekly: 'Weekly' }
function dateLabel(zone: string, date: number) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date)
}

export function useCalendar(zone: string, enabled: boolean, schedule?: Schedule) {
  const [calendar, change] = useState<Calendar>(
    schedule?.calendar ?? { zone, cadence: 'weekdays', time: '09:00' },
  )
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!enabled) return
    tick(Date.now())
    const timer = window.setInterval(() => tick(Date.now()), 10000)
    return () => window.clearInterval(timer)
  }, [enabled])
  const next = enabled && validCalendar(calendar) ? firstRun(calendar, now, schedule?.through) : undefined
  return { calendar, change, next }
}

function NextRuns({ calendar, next }: { calendar: Calendar; next: number }) {
  const second = nextOccurrence(calendar, next)
  return (
    <div className="nextRuns">
      <strong>Next runs</strong> · {calendar.zone}
      <ol aria-label="Next runs">
        {[next, second, nextOccurrence(calendar, second)].map((date) => (
          <li key={date}>{dateLabel(calendar.zone, date)}</li>
        ))}
      </ol>
    </div>
  )
}

export function CalendarFields({ value }: { value: ReturnType<typeof useCalendar> }) {
  const { calendar, change, next } = value
  const { c } = useOffice()
  return (
    <>
      <div className="calendarFields">
        <label>
          Frequency
          <select
            value={calendar.cadence}
            onChange={(e) => {
              const cadence = e.target.value as Calendar['cadence']
              change({
                zone: calendar.zone,
                time: calendar.time,
                cadence,
                ...(cadence === 'weekly' ? { weekday: 1 } : {}),
              })
            }}
          >
            {Object.entries(frequencies).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Run at
          <input
            type="time"
            required
            value={calendar.time}
            onChange={(e) => change({ ...calendar, time: e.target.value })}
          />
        </label>
        {calendar.cadence === 'weekly' && (
          <label>
            Day of week
            <select
              value={calendar.weekday}
              onChange={(e) => change({ ...calendar, weekday: Number(e.target.value) })}
            >
              {days.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {next !== undefined ? <NextRuns calendar={calendar} next={next} /> : <p>Choose a valid local time.</p>}
      <small>
        Missed runs combine into one AI task.
        {!c.background && ' For unattended runs, enable File → Keep working after close.'}
      </small>
    </>
  )
}

function EditSchedule({ initial, close }: { initial: Schedule; close: () => void }) {
  const { c, send } = useOffice()
  const e = person(c, initial.owner)
  const [profile] = useState(e.revision)
  const [brief, edit] = useState(initial.brief)
  const v = useCalendar(c.zone, true, initial)
  const changed =
    e.revision !== profile || !schedules(c).some((s) => s.id === initial.id && s.version === initial.version)
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault()
        if (changed || v.next === undefined || privateContent(brief)) return
        if (
          await send({
            type: 'scheduleTask',
            owner: e.id,
            brief,
            profile,
            calendar: v.calendar,
            next: v.next,
            replace: { id: initial.id, version: initial.version },
          })
        )
          close()
      }}
    >
      <strong>
        {e.name} · {modelName(e.model, c.models)}
      </strong>
      <label>
        Task
        <textarea rows={4} value={brief} required maxLength={4000} onChange={(ev) => edit(ev.target.value)} />
      </label>
      <CalendarFields value={v} />
      {changed && <p role="alert">The schedule or employee changed. Reopen to compare.</p>}
      {privateContent(brief) && <p role="alert">Remove credentials before saving.</p>}
      <div className="row">
        <button
          type="submit"
          className="primary"
          disabled={changed || privateContent(brief) || !brief.trim() || v.next === undefined}
        >
          {initial.paused ? 'Save and resume' : 'Save schedule'}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function ScheduleRow({ s }: { s: Schedule }) {
  const { c, send, open } = useOffice()
  const [editing, set] = useState<Schedule>()
  const { id, version, owner, calendar } = s
  const e = person(c, owner)
  const wait = scheduleWait(c, s)
  const allowed = availableForInternalWork(c, e)
  const writable = desktop && !c.reviewOnly
  const next = s.paused ? firstRun(calendar, Date.now(), s.through) : s.next
  const last = c.jobs.findLast((j) => j.stage === 'complete' && j.occurrence.startsWith(`schedule/${id}/`))
  if (editing) return <EditSchedule initial={editing} close={() => set(undefined)} />
  function control(action: 'pause' | 'cancel' | 'resume' | 'skip') {
    if (
      action === 'cancel' &&
      !confirm(`Cancel future runs of ${id}? Existing assignments and results will stay.`)
    )
      return
    void send({ type: 'scheduleControl', id, version, action, ...(action === 'resume' ? { next } : {}) })
  }
  const current = e.revision === s.profile
  return (
    <section className="scheduleRow">
      <strong>{s.brief.split(/\r?\n/)[0].slice(0, 96)}</strong>
      <small>
        {id} · {e.name} ·{' '}
        {calendar.weekday === undefined ? frequencies[calendar.cadence] : days[calendar.weekday]}{' '}
        {calendar.time}
        {s.paused && ` · ${modelName(e.model, c.models)}`}
      </small>
      {wait && <p>{wait}</p>}
      {!s.paused && <span>Next · {dateLabel(calendar.zone, next)}</span>}
      <details>
        <summary>Details</summary>
        <pre>{s.brief}</pre>
        <NextRuns calendar={calendar} next={next} />
        {last && (
          <button type="button" onClick={() => open(`assignment:${last.id}`)}>
            Last result · {last.id}
          </button>
        )}
        {s.last && s.last !== last?.id && (
          <button type="button" onClick={() => open(`assignment:${s.last}`)}>
            Inspect {s.last}
          </button>
        )}
      </details>
      {writable && (
        <div className="row">
          {!s.paused && (
            <button
              type="button"
              aria-label="Pause schedule"
              title="Pause future runs only"
              onClick={() => control('pause')}
            >
              <Glyph name="pause" /> Pause
            </button>
          )}
          {s.paused && current && (
            <button
              type="button"
              aria-label="Resume schedule"
              disabled={!allowed}
              onClick={() => control('resume')}
            >
              <Glyph name="resume" /> Resume
            </button>
          )}
          {!s.paused && (
            <button type="button" aria-label="Skip next run" onClick={() => control('skip')}>
              Skip next
            </button>
          )}
          <button type="button" aria-label="Edit schedule" disabled={!allowed} onClick={() => set(s)}>
            Edit
          </button>
          <button
            type="button"
            aria-label="Cancel schedule"
            title="Cancel schedule"
            onClick={() => control('cancel')}
          >
            <Glyph name="remove" />
          </button>
        </div>
      )}
    </section>
  )
}

export function ScheduledTasks({ items }: { items: Schedule[] }) {
  if (!items.length) return null
  return (
    <section className="scheduleList" aria-label="Scheduled tasks">
      <Heading>Scheduled tasks</Heading>
      {items.map((s) => (
        <ScheduleRow key={s.id} s={s} />
      ))}
    </section>
  )
}

export function RunTime({ job }: { job: Job }) {
  const { c } = useOffice()
  if (!job.occurrence.startsWith('schedule/')) return null
  const run = scheduledTime(c, job.id)
  if (!run) return null
  const dispatched = c.events.findIndex((e) => e.schedule === run)
  const rule = c.events.findLast(
    (e, index) => index < dispatched && e.schedule?.action === 'save' && e.schedule.id === run.id,
  )?.schedule
  return (
    <div>
      <small>
        {run.id} · Due {dateLabel(c.zone, run.latest)}
      </small>
      {run.count > 1 && rule?.action === 'save' && (
        <details>
          <summary>{run.count - 1} earlier runs combined</summary>
          <ul>
            {missed(rule.calendar, run.first, run.count - 1).map((at) => (
              <li key={at}>{dateLabel(c.zone, at)}</li>
            ))}
          </ul>
          {run.count > 32 && <small>Showing the first 31 missed times.</small>}
        </details>
      )}
    </div>
  )
}
function missed(calendar: Calendar, first: number, count: number) {
  const rows = [first]
  while (rows.length < Math.min(31, count)) rows.push(nextOccurrence(calendar, rows[rows.length - 1]))
  return rows
}
