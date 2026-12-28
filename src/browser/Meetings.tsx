import { type ReactNode, useEffect, useState } from 'react'
import {
  canInterject,
  defaultMeetingLimit,
  isMeetingOpen,
  meetingAvailable,
  meetingDeadline,
  meetingSpeaker,
  meetingTranscript,
} from '../core/meetings'
import type { Meeting } from '../core/meetingTypes'
import type { Employee } from '../core/types'
import { canJoinMeeting, meetingDwell, meetingRoom } from '../views/meetingTravel'
import { desktop } from './client'
import { Glyph } from './Glyph'
import { Heading, jobStatus, useOffice, when } from './shared'

function Invite({ people }: { people: Employee[] }) {
  const { c, e, open, send } = useOffice()
  const [chair, setChair] = useState(people.find((p) => p.id === e.id)?.id ?? people[0]?.id ?? '')
  const [invited, invite] = useState<string[]>([])
  const [limit, setLimit] = useState(String(defaultMeetingLimit))
  const [agenda, setAgenda] = useState('')
  const [work, setWork] = useState('')
  const [sending, setSending] = useState(false)
  if (c.paused) return <section>Resume the company to start a meeting.</section>
  if (people.length < 2)
    return (
      <section>
        <p>Meetings need two available AI employees with connected models.</p>
        <button type="button" onClick={() => open('connections')}>
          Check connections
        </button>
      </section>
    )
  const available = people.some((p) => p.id === chair)
  const others = people.filter((p) => p.id !== chair)
  const guests = others.filter((p) => invited.includes(p.id)).map((p) => p.id)
  const all = guests.length === others.length
  const jobs = c.jobs.filter((j) => j.stage === 'complete' || j.stage === 'blocked').reverse()
  const linked = jobs.find((j) => j.id === work)
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        setSending(true)
        try {
          if (
            await send({
              type: 'meet',
              chair,
              guests,
              limit: Number(limit),
              agenda: agenda.trim(),
              work: work || undefined,
            })
          ) {
            invite([])
            setAgenda('')
            setWork('')
          }
        } finally {
          setSending(false)
        }
      }}
    >
      <label>
        Chair
        <select
          aria-label="Chair"
          required
          value={available ? chair : ''}
          onChange={(event) => {
            const id = event.target.value
            setChair(id)
            invite(guests.filter((guest) => guest !== id))
          }}
        >
          {!available && <option value="">Choose a chair…</option>}
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.roles[0]} · {p.id}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <strong>Guests</strong>
        <button
          type="button"
          disabled={!available}
          onClick={() => invite(all ? [] : others.map((p) => p.id))}
        >
          {all ? 'Clear all' : 'Select all'}
        </button>
      </div>
      <div style={{ maxHeight: '8rem', overflowY: 'auto' }}>
        {others.map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              aria-label={`Invite ${p.name} · ${p.id}`}
              checked={guests.includes(p.id)}
              disabled={!available}
              onChange={(event) =>
                invite(event.target.checked ? [...guests, p.id] : guests.filter((id) => id !== p.id))
              }
            />{' '}
            {p.name} · {p.roles[0]} · {p.id}
          </label>
        ))}
      </div>
      <label>
        Agenda
        <textarea
          aria-label="Agenda"
          rows={3}
          required
          maxLength={1200}
          value={agenda}
          onChange={(event) => setAgenda(event.target.value)}
          placeholder="Performance review. What went well, and what support would help next time?"
        />
      </label>
      <label>
        Related assignment
        <select
          aria-label="Related assignment"
          value={work}
          disabled={!jobs.length && !work}
          onChange={(event) => setWork(event.target.value)}
        >
          <option value="">{jobs.length ? 'None' : 'No completed or blocked work'}</option>
          {work && !linked && (
            <option value={work} disabled>
              Assignment changed
            </option>
          )}
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.id} · {j.title} · {jobStatus(j)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Turn limit
        <input
          aria-label="Turn limit"
          type="number"
          required
          min="3"
          max="64"
          value={limit}
          onChange={(ev) => setLimit(ev.target.value)}
        />
      </label>
      <small>
        Guests and chair receive the agenda and excerpts from the discussion.
        {linked?.kind === 'task'
          ? ' They also receive the assignment ID, status, requester and assignee IDs, plus the first 240 characters of the result if complete.'
          : linked &&
            ' They also receive the assignment ID, title, status, participant IDs, any shared blocker and an excerpt of the review when available.'}
      </small>
      <small>
        {guests.length
          ? `Up to ${limit} AI turns. Speakers choose who goes next. The chair may close early.`
          : 'Choose one guest for a one-on-one or several for a group.'}
      </small>
      <button
        className="primary"
        type="submit"
        disabled={sending || !available || !guests.length || !agenda.trim() || (!!work && !linked)}
      >
        <Glyph name="next" /> Start meeting
      </button>
    </form>
  )
}

function Discussion({ meeting: m }: { meeting: Meeting }) {
  const { c, send, open, joinMeeting } = useOffice()
  const [note, type] = useState('')
  const [busy, waiting] = useState(false)
  const name = (id: string) => (id === 'owner' ? 'You' : (c.employees.find((p) => p.id === id)?.name ?? id))
  const minutes = m.state === 'complete' ? m.lines.at(-1) : undefined
  const lines = meetingTranscript(m).filter((l) => l !== minutes)
  return (
    <section>
      {(isMeetingOpen(m) || m.agenda.length > 64) && <strong>{m.agenda}</strong>}
      <small>
        {m.id} · {when(m.created)} · {name(m.chair)} chairs
      </small>
      {canJoinMeeting(c, m) && (
        <button type="button" onClick={() => joinMeeting(meetingRoom(c, m), m.id)}>
          <Glyph name="locate" /> Join at {meetingRoom(c, m)}
        </button>
      )}
      {m.guests.length > 4 ? (
        <details>
          <summary>Guests</summary>
          {m.guests.map(name).join(', ')}
        </details>
      ) : (
        <p>Guests · {m.guests.map(name).join(', ')}</p>
      )}
      {isMeetingOpen(m) && (
        <>
          <p role="status">
            {m.state === 'running' ? 'Speaking' : 'Waiting for'} · {name(meetingSpeaker(m))}
          </p>
          <small>Ends by {when(meetingDeadline(m))}</small>
          {desktop && canInterject(m) && (
            <form
              onSubmit={async (ev) => {
                ev.preventDefault()
                waiting(true)
                if (await send({ type: 'interject', id: m.id, body: note })) type('')
                waiting(false)
              }}
            >
              <textarea
                aria-label="Meeting message"
                placeholder="Say something to the room…"
                maxLength={1200}
                rows={2}
                value={note}
                onChange={(ev) => type(ev.target.value)}
              />
              <div className="row">
                <button type="submit" disabled={!note.trim() || busy}>
                  Send
                </button>
                <small>Shared with everyone here</small>
              </div>
            </form>
          )}
          {desktop && !c.reviewOnly && (
            <button type="button" onClick={() => send({ type: 'endMeeting', id: m.id })}>
              End meeting
            </button>
          )}
        </>
      )}
      {m.failure && <p>{m.failure}</p>}
      {lines.length > 0 && (
        <details open>
          <summary>Transcript</summary>
          {lines.map((line) => (
            <div key={`${line.employee}-${line.at}-${line.body}`}>
              <strong>{name(line.employee)}</strong> · {when(line.at)}
              <pre>{line.body}</pre>
            </div>
          ))}
        </details>
      )}
      {minutes && (
        <>
          <strong>Draft minutes · AI</strong>
          <small>
            {name(minutes.employee)} · {when(minutes.at)}
          </small>
          <pre>{minutes.body}</pre>
        </>
      )}
      {m.work && (
        <button type="button" onClick={() => open(`assignment:${m.work}`)}>
          Open assignment · {m.work}
        </button>
      )}
      {m.origin && (
        <button type="button" onClick={() => open('management')}>
          Manager request · {m.origin}
        </button>
      )}
    </section>
  )
}

export default function Meetings({ children }: { children: ReactNode }) {
  const { c } = useOffice()
  const records = (c.meetings ?? []).slice().reverse()
  const live = records.filter(isMeetingOpen)
  const past = records.filter((m) => !isMeetingOpen(m))
  const canInvite = desktop && !c.example && !c.reviewOnly && !c.allHands
  const people = canInvite ? c.employees.filter((p) => meetingAvailable(c, p)) : []
  return (
    <>
      {!canInvite && (
        <>
          <Heading>Meetings · All hands</Heading>
          {children}
          {!c.allHands && !c.reviewOnly && (
            <section>To hold a discussion, connect AI employees in a desktop company.</section>
          )}
        </>
      )}
      {live.map((m) => (
        <div key={m.id}>
          <Heading>Meeting in progress</Heading>
          <Discussion meeting={m} />
        </div>
      ))}
      {canInvite && (
        <>
          {(!live.length || people.length >= 2) && (
            <>
              <Heading>New meeting</Heading>
              <Invite people={people} />
            </>
          )}
          <section>
            <details>
              <summary>All hands</summary>
              {children}
            </details>
          </section>
        </>
      )}
      {past.length > 0 && <Heading>Past meetings</Heading>}
      {past.map((m, i) => (
        <section key={m.id}>
          <details open={i === 0}>
            <summary>
              {m.id} · {m.state} · {m.agenda.slice(0, 64)}
              {m.agenda.length > 64 ? '…' : ''}
            </summary>
            <Discussion meeting={m} />
          </details>
        </section>
      ))}
    </>
  )
}

// An employee can call a meeting outside the owner's field of view. Offer
// the same join action as the inspector without taking over the camera.
export function MeetingShortcut() {
  const { c, joinMeeting, open } = useOffice()
  const live = c.meetings?.filter(isMeetingOpen) ?? []
  // A short discussion can finish between snapshots. Leave the room
  // accessible during the same closing interval as the Meetings panel.
  const [expired, expire] = useState('')
  const recent = !live.length ? c.meetings?.findLast((m) => canJoinMeeting(c, m)) : undefined
  useEffect(() => {
    if (!recent) return
    const timer = setTimeout(() => expire(recent.id), recent.updated + meetingDwell - Date.now())
    return () => clearTimeout(timer)
  }, [recent])
  const meeting = live[0] ?? recent
  if (!meeting || meeting.id === expired || c.reviewOnly || c.allHands) return null
  const room = meetingRoom(c, meeting)
  const multiple = live.length > 1
  return (
    <button
      type="button"
      className="ao-meeting-link"
      onClick={() => (multiple ? open('meetings') : joinMeeting(room, meeting.id))}
    >
      <Glyph name="locate" />
      {multiple ? `${live.length} live meetings` : `${recent ? 'View' : 'Join'} meeting · ${room}`}
    </button>
  )
}

// Follow the meeting the user chose, without interfering with walking or pausing work.
export function MeetingCaption({ id, leave }: { id: string; leave: () => void }) {
  const { c, open } = useOffice()
  const meeting = c.meetings?.find((m) => m.id === id)
  const closed = meeting && !isMeetingOpen(meeting)
  useEffect(() => {
    if (!closed) return
    const timer = setTimeout(leave, 15000)
    return () => clearTimeout(timer)
  }, [closed, leave])
  if (!meeting) return null
  const line = meetingTranscript(meeting)
    .sort((a, b) => a.at - b.at)
    .at(-1)
  const speaker =
    line?.employee === 'owner'
      ? 'You'
      : c.employees.find((e) => e.id === (line?.employee ?? meeting.chair))?.name
  return (
    <div className="meetingCaption">
      <button
        type="button"
        className="meetingText"
        aria-label="Open meeting"
        onClick={() => open('meetings')}
      >
        <strong>
          {meetingRoom(c, meeting)} ·{' '}
          {closed ? (meeting.state === 'complete' ? 'Meeting ended' : 'Meeting stopped') : speaker}
        </strong>
        <span aria-live="polite">{meeting.failure ?? line?.body ?? meeting.agenda}</span>
      </button>
      <button type="button" title="Hide conversation" aria-label="Hide conversation" onClick={leave}>
        ×
      </button>
    </div>
  )
}
