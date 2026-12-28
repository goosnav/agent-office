// Opt-in local trial. No production company, external communications or purchases.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { file } from '../src/core/records'
import { taskWindow } from '../src/core/adaptivePlan'

const home = mkdtempSync(join(tmpdir(), 'office-long-'))
const company = randomUUID(),
  session = randomUUID()
let store = new Store(home)
async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}
async function run() {
  const scheduler = new Scheduler(store)
  try {
    await scheduler.tick()
  } finally {
    scheduler.shutdown()
  }
  store.close()
  store = new Store(home)
  return validateSnapshot(store.get(company))
}
try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Plan probe', inputTokens, outputTokens)
  const employee = {
    ...analysts[0],
    name: 'Miles',
    roles: ['Production analyst'],
    model,
    personality: 'Clear, concise.',
    charter: 'Audit reports independently and use direct evidence.',
  }
  await send({
    type: 'create',
    positions: 16,
    owner: 'John',
    name: 'Field Operations',
    model,
    zone: 'UTC',
    people: [employee],
  })
  const dir = join(home, 'company-001', 'library', 'dockets')
  mkdirSync(dir, { recursive: true })
  const codes = Array.from({ length: 7 }, (_, index) => {
    const code = randomUUID().slice(0, 6)
    writeFileSync(join(dir, `${index + 1}.md`), `Docket ${index + 1}\nLot code ${code}.`)
    return code
  })
  await send({
    type: 'task',
    owner: 'E-101',
    brief:
      'Reconcile our seven production dockets. Read each of library/dockets/1.md through library/dockets/7.md. I need an ordered list of all seven exact lot codes. Preserve findings as you go and keep working until all seven are verified.',
  })
  await send({ type: 'play' })
  let c = store.get(company)
  while (c.jobs[0].stage === 'prepare') {
    const before = c.turns.length
    assert(before < 14 && usageSummary(c).input < 51000, 'Trial turn or input limit reached')
    c = await run()
    assert.equal(c.turns.length, before + 1)
    const t = c.turns.at(-1)
    assert(t)
    console.log(t.work, t.input, t.output, t.observation ? t.response?.split(' ')[0] : t.status)
  }
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  const report = file(c, job.report).body
  const steps = taskWindow(c.turns, job.id)
  assert(steps.used > 6 && steps.limit > 6, 'Expected a continued task.')
  let last = -1
  for (const code of codes) {
    assert(c.turns.some((t) => t.response?.startsWith('@tools/files') && t.observation?.includes(code)))
    const index = report.indexOf(code)
    assert(index > last, 'Missing lot code or wrong order.')
    last = index
  }
  assert.equal(usageSummary(c).missing, 0)
  console.log(
    'PASS · All seven random lot codes verified in order on one assignment, with a cold restart after each generation.',
  )
} finally {
  if (store.list().length) console.log('Usage', usageSummary(store.get(company)))
  store.close()
  rmSync(home, { force: true, recursive: true })
}
