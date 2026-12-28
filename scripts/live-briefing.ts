// Opt-in Codex plan trial. One synthetic connection probe and up to seven
// employee turns, using only a fictional agency and its own company brief.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetState } from '../src/core/budget'
import { originDigest } from '../src/core/initiative'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { taskLimits } from '../src/core/task'
import type { Command, Company } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { prepareCodex } from '../src/runner/plan'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'ao-briefing-'))
const company = randomUUID()
const session = randomUUID()
const venue = `Pier ${randomInt(101, 999)}`
const purpose = `Lantern Studio prepares the launch of a free paper lantern workshop at ${venue} on Saturday from 2 to 3 pm. There are 16 seats, four tables and 24 paper kits. Our two areas are welcoming visitors and preparing the room. Internal planning only. No publication or outside contact.`
const limit = 8
const inputLimit = 35_000
let store = new Store(home)
let probeInput = 0
let probeOutput = 0

// There is intentionally no owner assignment, chat, mail or file drop.
async function start(command: Extract<Command, { type: 'create' | 'play' }>) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}
function reopen() {
  store.close()
  store = new Store(home)
  return validateSnapshot(store.get(company))
}
async function advance(c: Company, model: string) {
  const before = c.turns.length
  const usage = usageSummary(c)
  assert(before + 1 < limit, 'Trial turn limit reached, including the connection test.')
  assert(
    usage.input + probeInput + taskLimits.context <= inputLimit,
    'Insufficient remaining trial input budget.',
  )
  let context: string | undefined
  let deferred: string | undefined
  const scheduler = new Scheduler(store, async (...args) => {
    const app = await prepareCodex(...args)
    if (!app.ready) {
      deferred = app.reason
      return app
    }
    return {
      ready: true,
      infer(prompt, ...params) {
        assert(!context, 'Only one generation is allowed on each tick.')
        const turn = store.get(company).turns[before]
        const reading = c.memos.find((m) => m.id === turn.work)
        if (reading)
          assert(
            reading.context?.kind === 'briefing' && prompt.includes(venue),
            'Missing company purpose in briefing.',
          )
        context = digest(prompt)
        return app.infer(prompt, ...params)
      },
    }
  })
  try {
    await scheduler.tick()
  } finally {
    scheduler.shutdown()
  }
  const saved = reopen()
  assert.equal(saved.turns.length, before + 1, deferred ?? 'No pending work after restart.')
  const turn = saved.turns[before]
  const reading = saved.memos.find((m) => m.id === turn.work)
  const job = saved.jobs.find((j) => j.id === turn.work)
  const reason = turn.taskIssue ?? reading?.failure ?? job?.reason
  assert(turn.status === 'verified' && turn.input && turn.output && turn.hold && context, reason)
  assert.equal(turn.model, model)
  assert.equal(turn.contextDigest, context)
  assert(!turn.taskIssue, reason)
  if (reading) {
    assert.equal(reading.state, 'answered')
    assert.equal(reading.recipient, turn.employee)
    const started = saved.jobs.find((j) => j.id === turn.spawned)
    assert(
      started?.origin && started.stage === 'prepare',
      'The employee did not start a task from the briefing.',
    )
    const origin = started.origin
    const request = file(saved, started.source)
    assert.equal(origin.work, reading.id)
    assert.equal(origin.by, turn.employee)
    assert.equal(origin.to, turn.employee)
    assert.equal(started.owner, turn.employee)
    assert.equal(request.author, turn.employee)
    assert.equal(origin.digest, originDigest(turn, started.id, turn.employee, request.body))
    console.log('Started', turn.employee, started.id, request.body)
  }
  console.log('Turn', turn.employee, turn.work, turn.input, turn.output)
  return saved
}

try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  probeInput = inputTokens
  probeOutput = outputTokens
  console.log('Codex plan probe', inputTokens, outputTokens)
  await start({
    type: 'create',
    owner: 'Rae',
    name: 'Lantern Studio',
    zone: 'UTC',
    positions: 16,
    model,
    purpose,
    people: [
      {
        name: 'Nora',
        roles: ['Visitor copywriter'],
        rank: 'specialist',
        charter:
          'Own concise visitor-facing invitation copy. Keep the venue, activity, time, price and capacity accurate. Your work is a finished plain text draft for internal review only.',
        personality: 'Warm and clear. Use supplied facts only, no research or handoffs.',
        color: '#417692',
        model,
      },
      {
        name: 'Ezra',
        roles: ['Workshop production planner'],
        rank: 'specialist',
        charter:
          'Own practical room setup and kit allocation plans. Keep the venue and counts explicit. Your deliverables are short internal plain text checklists.',
        personality: 'Concrete and economical. Use supplied facts only, no research or handoffs.',
        color: '#438465',
        model,
      },
    ],
  })
  await start({ type: 'play', bootstrap: true })
  let c = reopen()
  assert.equal(c.initiative, true)
  assert.deepEqual(c.models, [model])
  assert.equal(c.jobs.length, 0)
  assert.equal(c.turns.length, 0)
  assert.equal(c.memos.length, 2)
  assert(c.memos.every((m) => m.context?.kind === 'briefing' && m.state === 'waiting'))
  assert.deepEqual(
    c.memos.map((m) => m.recipient),
    ['E-101', 'E-102'],
  )
  const work = c.memos.map((m) => m.id)
  while (c.memos.some((m) => m.state === 'waiting') || c.jobs.some((j) => j.stage === 'prepare'))
    c = await advance(c, model)
  assert.equal(c.memos.length, 2)
  assert.equal(c.jobs.length, 2)
  const results = work.map((id, index) => {
    const job = c.jobs.find((j) => j.origin?.work === id)
    assert(job?.report && job.stage === 'complete', job?.reason)
    const report = file(c, job.report)
    assert.equal(report.author, job.owner)
    const text = readFileSync(
      join(home, 'company-001', 'desks', job.owner, 'files', `${report.id}-result.md`),
      'utf8',
    )
    assert.equal(text, report.body)
    assert(text.includes(venue), 'Missing trial venue.')
    if (index === 0)
      assert(/lantern/i.test(text) && /free|no charge/i.test(text), 'Expected a visitor invitation.')
    else
      assert(/table/i.test(text) && /kit/i.test(text) && /16/.test(text), 'Expected a grounded setup plan.')
    console.log('Result', job.id, text.slice(0, 380))
    return report.digest
  })
  assert.notEqual(results[0], results[1])
  const usage = usageSummary(c)
  assert.equal(usage.missing, 0)
  assert.equal(usage.plan, usage.input + usage.output)
  assert(usage.input + probeInput <= inputLimit)
  assert.equal(budgetState(c, Date.now()).pending, 0)
  console.log('PASS · Both employees independently started and completed grounded work across restarts.')
} finally {
  try {
    if (store.list().length) {
      const c = store.get(company)
      const used = usageSummary(c)
      console.log('Including probe', {
        turns: c.turns.length + 1,
        input: probeInput + used.input,
        output: probeOutput + used.output,
      })
    }
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
}
