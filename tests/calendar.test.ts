import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Calendar, dueOccurrences, nextOccurrence, validCalendar } from '../src/core/calendar'

const at = Date.parse
const daily: Calendar = { cadence: 'daily', zone: 'America/New_York', time: '02:30' }

test('Only named zones, exact 24-hour times and cadence-specific weekdays are accepted', () => {
  assert(validCalendar(daily))
  assert(validCalendar({ ...daily, cadence: 'weekly', weekday: 6, zone: 'UTC', time: '23:59' }))
  for (const change of [
    { time: '9:00' },
    { time: '24:00' },
    { time: '23:60' },
    { time: '01:05:00' },
    { zone: 'Mars/Olympus' },
    { zone: '+05:30' },
    { weekday: 1 },
    { cadence: 'weekdays', weekday: 2 },
    { cadence: 'weekly' },
    { cadence: 'weekly', weekday: -1 },
    { cadence: 'weekly', weekday: 7 },
    { cadence: 'weekly', weekday: 1.5 },
    { cadence: 'monthly' },
  ]) {
    const rule = { ...daily, ...change } as Calendar
    assert.equal(validCalendar(rule), false, JSON.stringify(change))
    assert.throws(() => nextOccurrence(rule, 0), RangeError)
  }
  assert.throws(() => nextOccurrence(daily, Number.NaN), RangeError)
})

test('A spring gap runs at its end, then returns to the intended time', () => {
  const first = at('2026-03-07T07:30Z')
  const gap = at('2026-03-08T07:00Z')
  const last = at('2026-03-09T06:30Z')
  assert.equal(nextOccurrence(daily, first), gap)
  assert.equal(nextOccurrence(daily, gap - 1), gap)
  assert.equal(nextOccurrence(daily, gap), last)
  assert.deepEqual(dueOccurrences(daily, first, last), {
    latest: last,
    next: at('2026-03-10T06:30Z'),
    count: 3,
  })
})

test('A weekly Sunday fold runs on the first reading only, even after the clock turns back', () => {
  const rule: Calendar = { ...daily, cadence: 'weekly', weekday: 0, time: '01:30' }
  const first = at('2026-10-25T05:30Z')
  const early = at('2026-11-01T05:30Z')
  const next = at('2026-11-08T06:30Z')
  assert.equal(nextOccurrence(rule, first), early)
  assert.equal(nextOccurrence(rule, early), next)
  assert.equal(nextOccurrence(rule, at('2026-11-01T06:15Z')), next)
  assert.deepEqual(dueOccurrences(rule, first, early + 3_600_000), { latest: early, next, count: 2 })
})

test('Half-hour transitions and quarter-hour offsets use the local calendar date', () => {
  const rule = { ...daily, zone: 'Australia/Lord_Howe', time: '02:10' }
  assert.equal(nextOccurrence(rule, at('2026-10-03T12:00Z')), at('2026-10-03T15:30Z'))
  assert.equal(nextOccurrence({ ...rule, time: '01:45' }, at('2026-04-04T12:00Z')), at('2026-04-04T14:45Z'))
  const midnight: Calendar = { cadence: 'weekdays', zone: 'Asia/Kathmandu', time: '00:00' }
  assert.equal(nextOccurrence(midnight, at('2026-11-01T18:14Z')), at('2026-11-01T18:15Z'))
})

test('A skipped Friday in Apia is due at the first real instant on Saturday', () => {
  const rule: Calendar = { cadence: 'weekdays', zone: 'Pacific/Apia', time: '09:00' }
  const friday = at('2011-12-30T10:00Z')
  assert.equal(nextOccurrence(rule, at('2011-12-29T19:00Z')), friday)
  assert.deepEqual(dueOccurrences(rule, friday, friday), {
    latest: friday,
    next: at('2012-01-01T19:00Z'),
    count: 1,
  })
})

test('Sleeping over a weekend includes Friday and waits for Monday at the new offset', () => {
  const rule: Calendar = { ...daily, cadence: 'weekdays', time: '09:00' }
  const first = at('2026-03-04T14:00Z')
  const next = at('2026-03-09T13:00Z')
  assert.deepEqual(dueOccurrences(rule, first, next - 1), {
    latest: at('2026-03-06T14:00Z'),
    next,
    count: 3,
  })
  assert.deepEqual(dueOccurrences(rule, next, next), {
    latest: next,
    next: at('2026-03-10T13:00Z'),
    count: 1,
  })
})

test('A long absence counts whole weeks across leap years and century boundaries', () => {
  const first = at('2000-01-03T00:00Z')
  const next = at('2400-01-03T00:00Z')
  const rule: Calendar = { cadence: 'weekdays', zone: 'UTC', time: '00:00' }
  assert.deepEqual(dueOccurrences(rule, first, next - 1), {
    latest: at('2399-12-31T00:00Z'),
    next,
    count: 20_871 * 5,
  })
})
