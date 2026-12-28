import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { dueSchedule, scheduledTime, schedules } from '../src/core/schedule'
import { staffChoices } from '../src/core/staffing'
import { analysts } from '../src/core/team'
import { type Command, CommandSchema, type Company, type WorkerCommand } from '../src/core/types'
import { ready } from '../src/core/work'

// Monday evening in the company is already Tuesday in UTC.
const monday = Date.parse('2026-12-29T02:00Z')
const day = 86_400_000
const hour = 3_600_000
const model = `fixture@${'d'.repeat(64)}`
const owner = 'E-101'
const save = {
  type: 'scheduleTask',
  owner,
  profile: 1,
  brief: 'Summarize the evening handoff.',
  calendar: { zone: 'America/Los_Angeles', cadence: 'daily', time: '18:00' },
  next: monday,
} as const

function create() {
  return commit(
    undefined,
    'studio',
    {
      type: 'create',
      owner: 'Sam',
      name: 'Studio',
      positions: 16,
      zone: save.calendar.zone,
      model,
      people: analysts.map((p) => ({ ...p, model })),
    },
    monday - hour,
    'create',
  )
}

function send(c: Company, command: Command | WorkerCommand, at = monday) {
  return commit(c, c.id, command, at, `event-${c.revision + 1}`)
}

const published = () => send(create(), save, monday - hour)
function reference(c: Company) {
  const [{ id, version }] = schedules(c)
  return { id, version }
}
const run = (c: Company) => ({ type: 'dueTask', ...reference(c) }) as const

test('Clock checks spend nothing and missed runs produce one durable task for the latest local day', () => {
  const c = validateSnapshot(published())
  assert.equal(dueSchedule(c, monday - 1), undefined)
  assert.throws(() => send(c, run(c), monday - 1))
  assert.equal(dueSchedule(c, monday)?.next, monday)
  assert.deepEqual([c.jobs, c.turns, c.files], [[], [], []])

  const at = monday + 2 * day + hour
  const dispatched = validateSnapshot(JSON.parse(JSON.stringify(send(c, run(c), at))))
  const [job] = dispatched.jobs
  assert.equal(dispatched.jobs.length, 1)
  assert.equal(job.kind, 'task')
  assert.equal(job.owner, owner)
  assert.equal(job.reviewer, 'E-01')
  assert.equal(job.occurrence, `schedule/${reference(c).id}/2026-12-30`)
  assert.equal(file(dispatched, job.source).body, save.brief)
  assert.equal(dispatched.turns.length, 0)
  assert.equal(ready(dispatched, at)?.id, job.id)
  assert.deepEqual(scheduledTime(dispatched, job.id), {
    action: 'run',
    id: reference(c).id,
    work: job.id,
    first: monday,
    latest: monday + 2 * day,
    next: monday + 3 * day,
    count: 3,
  })
  assert.throws(() => send(dispatched, run(c), at))
  assert.equal(dueSchedule(dispatched, monday + 5 * day), undefined)
  assert.throws(() => send(dispatched, run(dispatched), monday + 5 * day))

  const later = monday + 5 * day
  const claimed = send(dispatched, { type: 'claim', id: job.id, lease: 'first' }, later)
  const completed = send(
    claimed,
    { type: 'finish', lease: 'first', inputTokens: 180, outputTokens: 4, output: 'Handoff complete.' },
    later + 1,
  )
  const follow = validateSnapshot(send(completed, run(completed), later + 2))
  assert.equal(follow.jobs.length, 2)
  assert.equal(follow.jobs[0].stage, 'complete')
  assert.equal(scheduledTime(follow, follow.jobs[1].id)?.count, 3)
  assert.equal(schedules(follow)[0].next, monday + 6 * day)
})

test('Separate duties due together each queue once while an empty budget prevents any claim', () => {
  const c = send(published(), { ...save, owner: 'E-102' }, monday - 1)
  const limited = send(c, { type: 'budget', daily: 0, reserve: 0, burst: 0, hours: 8 })
  const one = send(limited, run(limited))
  const second = dueSchedule(one, monday)
  assert(second)
  const both = validateSnapshot(send(one, { type: 'dueTask', id: second.id, version: second.version }))
  assert.deepEqual(both.jobs.map((j) => j.owner).sort(), [owner, 'E-102'])
  assert.equal(ready(both), undefined)
  assert.throws(() => send(both, { type: 'claim', id: both.jobs[0].id, lease: 'unfunded' }))
  assert.equal(dueSchedule(both, monday + day), undefined)
  assert.equal(both.turns.length, 0)
})

test('Veto closes one request. Reassignment and an old worker cannot bypass the open task or repeat it', () => {
  const c = published()
  const a = send(c, run(c))
  const id = a.jobs[0].id
  const shifted = validateSnapshot(send(a, { type: 'reassign', id, owner: 'E-102' }))
  assert.equal(dueSchedule(shifted, monday + day), undefined)
  const stopped = send(shifted, { type: 'veto', id, reason: 'Skip this handoff.' })
  assert.equal(dueSchedule(stopped, monday), undefined)
  assert.throws(() => send(stopped, { type: 'retryTask', id }))
  assert.throws(() => send(stopped, run(c), monday + day))
  const next = validateSnapshot(send(stopped, run(stopped), monday + day))
  assert.equal(next.jobs[0].stage, 'vetoed')
  assert.equal(next.jobs[1].owner, owner)
  assert.notEqual(next.jobs[1].occurrence, next.jobs[0].occurrence)
  assert.notEqual(next.jobs[1].source, next.jobs[0].source)
})

test('A stale preview, duplicate rule or stale edit cannot replace a saved schedule or repeat a consumed day', () => {
  assert.throws(() => send(create(), save))
  const c = published()
  assert.throws(() => send(c, save, monday - 1))
  const fired = send(c, run(c))
  const stopped = send(fired, { type: 'veto', id: fired.jobs[0].id, reason: 'No handoff today.' })
  const edit = {
    ...save,
    replace: reference(stopped),
    calendar: { ...save.calendar, time: '19:00' },
    next: monday + hour + day,
  }
  assert.throws(() => send(stopped, { ...edit, replace: reference(c) }))
  assert.throws(() => send(stopped, { ...edit, next: monday + hour }))
  assert.throws(() => send(stopped, { ...edit, owner: 'E-102' }))
  const edited = validateSnapshot(send(stopped, edit))
  assert.equal(dueSchedule(edited, monday + hour), undefined)
  assert.equal(dueSchedule(edited, edit.next)?.id, reference(c).id)
  assert.throws(() => send(edited, edit))
  assert.throws(() => send(edited, { type: 'scheduleControl', ...reference(stopped), action: 'cancel' }))
})

test('Pause, all hands, disconnection and profile changes all fence a due worker', () => {
  const c = published()
  for (const command of [
    { type: 'pause', value: true },
    { type: 'pause', id: owner, value: true },
    { type: 'memo', kind: 'address', body: 'Announcements' },
    { type: 'bind', model, enabled: false },
  ] satisfies Command[]) {
    const held = send(c, command)
    assert.equal(dueSchedule(held, monday), undefined)
    assert.throws(() => send(held, run(c)))
  }
  const edited = send(c, { type: 'edit', ...analysts[0], id: owner, model, name: 'Pat' })
  assert.equal(dueSchedule(edited, monday), undefined)
  assert.throws(() => send(edited, run(c)))
  const replace = { ...save, replace: reference(c), next: monday + day }
  assert.throws(() => send(edited, replace))
  const approved = validateSnapshot(send(edited, { ...replace, profile: 2 }))
  assert.equal(dueSchedule(approved, monday + day)?.profile, 2)
})

test('A changed profile needs an explicit retry for queued work and a separate edit for future runs', () => {
  const c = published()
  const queued = send(c, run(c))
  const id = queued.jobs[0].id
  const edited = send(queued, { type: 'edit', ...analysts[0], id: owner, model, name: 'Pat' })
  assert.equal(edited.jobs[0].stage, 'blocked')
  assert.equal(ready(edited), undefined)
  assert.throws(() => send(edited, { type: 'claim', id, lease: 'stale' }))
  const retried = validateSnapshot(send(edited, { type: 'retryTask', id }))
  assert.equal(ready(retried)?.id, id)
  const claimed = send(retried, { type: 'claim', id, lease: 'current' })
  assert.equal(claimed.turns[0].taskProfile, 2)
  const done = send(claimed, {
    type: 'finish',
    lease: 'current',
    output: 'All clear.',
    inputTokens: 18,
    outputTokens: 3,
  })
  assert.equal(validateSnapshot(done).jobs[0].stage, 'complete')
  assert.equal(dueSchedule(done, monday + day), undefined)
})

test('Resume requires a fresh preview, skip consumes one run and cancel releases the employee', () => {
  const c = published()
  const pause = send(c, { type: 'scheduleControl', ...reference(c), action: 'pause' })
  const later = monday + 3 * day
  assert.equal(dueSchedule(pause, later), undefined)
  assert.throws(() => send(pause, { type: 'retire', id: owner }, later))
  const resume = {
    type: 'scheduleControl',
    ...reference(pause),
    action: 'resume',
    next: later + day,
  } as const
  assert.throws(() => send(pause, { ...resume, next: later }, later))
  const active = send(pause, resume, later)
  assert.equal(dueSchedule(active, later), undefined)
  const skip = send(active, { type: 'scheduleControl', ...reference(active), action: 'skip' }, later)
  assert.equal(dueSchedule(skip, resume.next), undefined)
  assert.equal(dueSchedule(skip, resume.next + day)?.next, resume.next + day)
  assert.throws(() => send(skip, { type: 'retire', id: owner }, later))
  const canceled = send(skip, { type: 'scheduleControl', ...reference(skip), action: 'cancel' }, later)
  const retired = validateSnapshot(send(canceled, { type: 'retire', id: owner }, later))
  assert.deepEqual(schedules(retired), [])
  assert.equal(retired.jobs.length, 0)
  assert.throws(() => send(retired, run(skip), later + 2 * day))
})

test('A manager cannot dismiss an employee responsible for a paused schedule', () => {
  const manager = 'E-102'
  const lead = send(
    create(),
    {
      type: 'supervision',
      id: manager,
      manager: 'E-01',
      rank: 'manager',
      staffing: true,
    },
    monday - hour,
  )
  const team = send(lead, { type: 'supervision', id: owner, manager, staffing: false }, monday - hour)
  assert.deepEqual(staffChoices(team, manager, monday).dismiss, [owner])
  const scheduled = send(team, save, monday - 1)
  const paused = send(scheduled, { type: 'scheduleControl', ...reference(scheduled), action: 'pause' })
  assert.deepEqual(staffChoices(paused, manager, monday).dismiss, [])
  const canceled = send(paused, { type: 'scheduleControl', ...reference(paused), action: 'cancel' })
  assert.deepEqual(staffChoices(validateSnapshot(canceled), manager, monday).dismiss, [owner])
})

test('The owner cannot supply a worker dispatch. Snapshots bind each run to its time, actor, work and request', () => {
  const c = published()
  assert(!CommandSchema.safeParse(run(c)).success)
  assert(!CommandSchema.safeParse({ ...save, brief: 'password=never-store' }).success)
  const valid = validateSnapshot(send(c, run(c)))
  function rejects(change: (copy: Company) => void) {
    const copy = structuredClone(valid)
    change(copy)
    assert.throws(() => validateSnapshot(copy))
  }
  rejects((copy) => {
    copy.events[copy.revision - 1].actor = 'E-01'
  })
  rejects((copy) => {
    delete copy.events.at(-1)?.schedule
  })
  rejects((copy) => {
    copy.jobs[0].occurrence += '-changed'
  })
  rejects((copy) => {
    const src = file(copy, copy.jobs[0].source)
    src.body = 'Different instructions'
    src.digest = digest(src.body)
  })
  for (const patch of [{ latest: monday + day }, { next: monday }, { first: monday - day }, { work: 'W-2' }])
    rejects((copy) => {
      const event = copy.events.at(-1)?.schedule
      assert(event?.action === 'run')
      Object.assign(event, patch)
    })
})

test('Direct schedule commands validate and normalize the brief before recording it', () => {
  const c = create()
  for (const brief of ['  ', 'password=example', 'bad\0brief', 'x'.repeat(4001)]) {
    assert.throws(() => send(c, { ...save, brief }, monday - 1), /without credentials/)
  }
  const normalized = send(c, { ...save, brief: '  Handoff  ' }, monday - 1)
  assert.equal(schedules(validateSnapshot(normalized))[0].brief, 'Handoff')
})

test('Skipping a backlog consumes its latest local date even if the time is edited later that day', () => {
  const c = published()
  const now = monday + 3 * day
  const skipped = send(c, { type: 'scheduleControl', ...reference(c), action: 'skip' }, now)
  const edit = {
    ...save,
    replace: reference(skipped),
    calendar: { ...save.calendar, time: '19:00' },
    next: now + hour,
  }
  assert.throws(() => send(skipped, edit, now))
  const saved = validateSnapshot(send(skipped, { ...edit, next: now + hour + day }, now))
  assert.equal(schedules(saved)[0].through, now)
})
