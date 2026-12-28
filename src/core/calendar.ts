export type Cadence = 'daily' | 'weekdays' | 'weekly'
export type Calendar = { zone: string; time: string; cadence: Cadence; weekday?: number }

const day = 86_400_000
const clocks = new Map<string, Intl.DateTimeFormat>()

function clock(zone: string) {
  const existing = clocks.get(zone)
  if (existing) return existing
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  })
  if (clocks.size >= 64) clocks.clear()
  clocks.set(zone, formatter)
  return formatter
}

export function validCalendar(rule: Calendar): boolean {
  if (!rule || typeof rule.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) return false
  if (typeof rule.zone !== 'string' || !/^[A-Za-z]/.test(rule.zone)) return false
  try {
    clock(rule.zone)
  } catch {
    return false
  }
  const { cadence, weekday } = rule
  if (cadence === 'weekly')
    return weekday !== undefined && Number.isInteger(weekday) && weekday >= 0 && weekday <= 6
  return (cadence === 'daily' || cadence === 'weekdays') && weekday === undefined
}

// Encode wall time on a uniform scale for calendar arithmetic. Only the
// conversion to an instant uses zone offsets, so a local day can span 23 or 25 hours.
function wall(zone: string, at: number) {
  const parts = clock(zone).formatToParts(at)
  const read = (key: string) => Number(parts.find((part) => part.type === key)?.value)
  const date = new Date(0)
  date.setUTCFullYear(read('year'), read('month') - 1, read('day'))
  return date.setUTCHours(read('hour'), read('minute'), read('second'))
}

function instant(rule: Calendar, date: number) {
  const [hour, minute] = rule.time.split(':').map(Number)
  const target = date + (hour * 60 + minute) * 60_000
  // Try the offset before a possible transition first. This selects the
  // earlier reading during a fold, even if the caller is in the second one.
  const before = target - day
  let high = before + (target - wall(rule.zone, before))
  const shown = wall(rule.zone, high)
  if (shown === target) return high
  let low = high + (target - shown)
  if (wall(rule.zone, low) === target) return low

  // Neither offset maps to this time. Bisect the gap to find the transition
  // itself, including in zones that advance by less than an hour.
  while (high - low > 1000) {
    const middle = low + Math.floor((high - low) / 2000) * 1000
    if (wall(rule.zone, middle) < target) low = middle
    else high = middle
  }
  return high
}

function eligible(rule: Calendar, date: number) {
  const weekday = new Date(date).getUTCDay()
  if (rule.cadence === 'weekly') return rule.weekday === weekday
  return rule.cadence === 'daily' || (weekday > 0 && weekday < 6)
}

function upcoming(rule: Calendar, after: number) {
  if (!validCalendar(rule) || !Number.isFinite(after)) throw new RangeError('Invalid calendar or time')
  const today = Math.floor(wall(rule.zone, after) / day) * day
  for (let date = today; date <= today + 7 * day; date += day) {
    if (!eligible(rule, date)) continue
    const at = instant(rule, date)
    if (at > after) return { at, date }
  }
  throw new RangeError('No representable occurrence')
}

export function nextOccurrence(rule: Calendar, after: number): number {
  return upcoming(rule, after).at
}

// The persisted first occurrence is already due. Count intended local dates
// in [first, next), skipping whole weeks regardless of time spent asleep.
export function dueOccurrences(rule: Calendar, first: number, now: number) {
  if (first > now) throw new RangeError('First occurrence is not due')
  const start = upcoming(rule, first - 1).date
  const next = upcoming(rule, now)
  const weeks = Math.floor((next.date - start) / (7 * day))
  const perWeek = { daily: 7, weekdays: 5, weekly: 1 }
  let count = weeks * perWeek[rule.cadence]
  for (let date = start + weeks * 7 * day; date < next.date; date += day) {
    if (eligible(rule, date)) count++
  }
  let latest = next.date - day
  while (!eligible(rule, latest)) latest -= day
  return { latest: instant(rule, latest), next: next.at, count }
}
