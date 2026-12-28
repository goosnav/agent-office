// Opt-in Codex plan trial. One synthetic connection probe and at most nine
// employee turns. Only the conversation and one internal email supply work.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetState } from '../src/core/budget'
import { handoff, originDigest } from '../src/core/initiative'
import { rankOf } from '../src/core/ranks'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import type { Command, Company, Job } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { prepareCodex } from '../src/runner/plan'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'ao-initiative-'))
const company = randomUUID()
const session = randomUUID()
const writer = 'E-101'
const designer = 'E-102'
const offer = `PIER${randomInt(1000, 10000)}`
const placement = `BAY-${randomInt(100, 1000)}`
const limit = 9
let store = new Store(home)

// The owner never supplies an assignment, a job ID, or a delegation command.
async function send(command: Extract<Command, { type: 'create' | 'play' | 'ask' | 'mail' }>) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
  return store.get(company)
}

async function turn(model: string) {
  const before = store.get(company).turns.length
  assert(before < limit, 'Exceeded the initiative trial turn limit.')
  let context: string | undefined
  let inspected = false
  let readOriginal = false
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
        assert(!context, 'Expected one generation per turn.')
        context = digest(prompt)
        const c = store.get(company)
        const work = c.turns[before].work
        const reading = c.memos.find((m) => m.id === work)
        if (reading?.triage) {
          const original = c.memos.find((m) => m.id === reading.triage)
          readOriginal = !!original?.mail && prompt.includes(original.body)
        }
        const job = c.jobs.find((j) => j.id === work)
        if (job?.origin?.work.startsWith('W-')) {
          const prior = handoff(c, job)
          inspected = !!prior && prior.includes(offer) && prompt.includes(prior)
        }
        return app.infer(prompt, ...params)
      },
    }
  })
  try {
    await scheduler.tick()
  } finally {
    scheduler.shutdown()
  }
  // Recover from disk without a browser visit or any in-memory queue.
  store.close()
  store = new Store(home)
  const c = validateSnapshot(store.get(company))
  assert.equal(c.turns.length, before + 1, deferred ?? 'No work claimed after restart.')
  const t = c.turns[before]
  const message = c.memos.find((m) => m.id === t.work)
  const job = c.jobs.find((j) => j.id === t.work)
  const reason = t.taskIssue ?? message?.failure ?? job?.reason
  console.log(t.employee, t.work, t.input, t.output, t.spawned, reason, t.response?.slice(0, 240))
  assert(t.status === 'verified' && t.input && t.output && t.hold && context, reason)
  assert.equal(t.model, model)
  if (message?.triage) assert(readOriginal, 'The recipient did not see the original announcement.')
  if (!message?.triage || t.contextDigest) assert.equal(t.contextDigest, context)
  assert(!t.taskIssue, reason)
  if (job?.origin?.work.startsWith('W-')) assert(inspected, 'The designer did not receive the finished copy.')
  return c
}

function spawned(c: Company, work: string, by: string, to: string) {
  const linked = c.jobs.filter((j) => j.origin?.work === work)
  assert.equal(linked.length, 1, `Expected one new assignment from ${work} by ${by} for ${to}.`)
  const job = linked[0]
  const origin = job.origin
  assert(origin && origin.by === by && origin.to === to && job.owner === to && job.kind === 'task')
  const turn = c.turns.find((t) => t.lease === origin.lease)
  assert(turn?.status === 'verified' && turn.employee === by && turn.work === work && turn.spawned === job.id)
  const brief = file(c, job.source)
  assert.equal(brief.author, by)
  assert.equal(origin.digest, originDigest(turn, job.id, to, brief.body, origin.access))
  console.log('Assignment', work, job.id, by, to, brief.body)
  return job
}

function result(c: Company, job: Job) {
  assert.equal(job.stage, 'complete', job.reason)
  const report = file(c, job.report)
  assert.equal(report.author, job.owner)
  assert.equal(report.name, 'result.md')
  assert.equal(
    readFileSync(join(home, 'company-001', 'desks', job.owner, 'files', `${report.id}-result.md`), 'utf8'),
    report.body,
  )
  assert(!report.body.includes('@task '))
  console.log('Result', job.id, report.body)
  return report.body
}

try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Codex plan probe', { inputTokens, outputTokens })
  await send({
    type: 'create',
    name: 'Pier Roasters',
    owner: 'Lee',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      {
        name: 'Miles',
        roles: ['Copywriter'],
        rank: 'specialist',
        charter:
          'Write promotional copy and pass final wording to the ad designer for layout when requested.',
        personality: 'Warm and concise. Keep offer codes exact.',
        color: '#417692',
        model,
      },
      {
        name: 'Noah',
        roles: ['Ad designer'],
        rank: 'specialist',
        charter:
          'Turn supplied copy into production-ready ad layouts and write placement notes. Preserve the approved wording.',
        personality: 'Precise and visual.',
        color: '#438465',
        model,
      },
    ],
  })
  await send({ type: 'play' })
  let c = await send({
    type: 'ask',
    recipient: writer,
    body: `Miles, could you take on the copy for our Saturday coffee promotion? Just acknowledge here and work on it separately. We need a headline and a short call to action offering 15% off cold brew with code ${offer}. Once you finish the copy, pass it to Noah, our ad designer, to turn it into a square social ad. Ask him for a text mockup with your exact offer code and directions for the layout and colors. Keep it internal.`,
  })
  assert(rankOf(c, writer) === 'specialist' && rankOf(c, designer) === 'specialist')
  assert.equal(c.jobs.length, 0)
  const chat = c.memos.at(-1)
  assert(chat?.recipient === writer && chat.state === 'waiting')
  c = await turn(model)
  const reply = c.memos.find((m) => m.replyTo === chat.id)
  console.log('Chat', reply?.body)
  assert(reply?.body && reply.author === writer && !reply.body.includes('@task '))
  const first = spawned(c, chat.id, writer, writer)
  while (c.jobs.find((j) => j.id === first.id)?.stage === 'prepare') {
    assert(c.turns.length < limit - 4, 'Reserve a design turn, two mail assessments and a follow-up.')
    c = await turn(model)
  }
  const copy = result(c, spawned(c, chat.id, writer, writer))
  assert(copy.includes(offer) && /cold brew/i.test(copy) && /15\s*%/.test(copy), 'Missing offer in copy.')
  const second = spawned(c, first.id, writer, designer)
  while (c.jobs.find((j) => j.id === second.id)?.stage === 'prepare') {
    assert(c.turns.length < limit - 3, 'Reserve two mail assessments and a follow-up.')
    c = await turn(model)
  }
  const ad = result(c, spawned(c, first.id, writer, designer))
  assert(
    ad.includes(offer) &&
      ad !== copy &&
      /layout|background|palette|colou?r|typography|font|contrast/i.test(ad),
    'Expected an ad layout with the original offer.',
  )
  assert.equal(c.jobs.length, 2)

  // The primary recipient has nothing to do. The copied employee must
  // independently recognize a new responsibility without replying to all.
  c = await send({
    type: 'mail',
    recipient: writer,
    cc: [designer],
    everyone: true,
    assess: true,
    reply: false,
    subject: 'New print placement for Saturday',
    body: `The campaign wording is approved. No copy edits or replies needed. Design only, please prepare a separate production note for print placement ${placement}, a 90 x 50 mm counter card. Include that placement ID, both dimensions, and instructions for margins and contrast. Keep it internal.`,
  })
  const mail = c.memos.find((m) => m.mail?.everyone)
  assert(mail && !mail.state)
  const readings = c.memos.filter((m) => m.triage === mail.id)
  assert.deepEqual(readings.map((m) => m.recipient).sort(), [writer, designer])
  assert(readings.every((m) => m.state === 'waiting'))
  assert.equal(c.jobs.length, 2)
  while (
    c.memos.some((m) => m.triage === mail.id && m.state === 'waiting') ||
    c.jobs.some((j) => j.stage === 'prepare')
  )
    c = await turn(model)
  assert.equal(c.memos.filter((m) => m.mail).length, 1)
  assert(!c.memos.some((m) => m.replyTo === mail.id || readings.some((r) => r.id === m.replyTo)))
  for (const reading of readings) {
    assert.equal(c.memos.find((m) => m.id === reading.id)?.state, 'answered')
    const turns = c.turns.filter((t) => t.work === reading.id)
    assert.equal(turns.length, 1)
    assert.equal(turns[0].employee, reading.recipient)
    if (reading.recipient === writer)
      assert(!turns[0].spawned, 'The copywriter should leave locked copy alone.')
    else {
      const note = result(c, spawned(c, reading.id, designer, designer))
      assert(
        note.includes(placement) &&
          note.includes('90') &&
          note.includes('50') &&
          /margin|safe area|inset|trim/i.test(note),
      )
    }
  }
  assert.equal(c.jobs.length, 3)
  assert.equal(new Set(c.turns.map((t) => t.lease)).size, c.turns.length)
  const usage = usageSummary(c)
  assert.equal(usage.missing, 0)
  assert.equal(usage.plan, usage.input + usage.output)
  assert.equal(budgetState(c, Date.now()).pending, 0)
  console.log(
    'PASS · Chat created copy work, a peer produced the ad, and only design took on the email follow-up.',
  )
} finally {
  try {
    if (store.list().length) console.log('Employee usage', usageSummary(store.get(company)))
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
}
