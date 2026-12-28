// Opt-in signed-in Terra trial. One probe and at most eight turns in a disposable office.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetState, taskTokens, writingTokens } from '../src/core/budget'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { latestTaskFiles } from '../src/core/taskFiles'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { prepareCodex } from '../src/runner/plan'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'ao-review-evidence-'))
const desks = join(home, 'company-001', 'desks')
const company = randomUUID()
const session = randomUUID()
const clerk = 'E-101'
const manager = 'E-102'
const receipt = `RX-${randomInt(700000, 1000000)}`
const manifest = [
  'shipment,location,cargo,status,receipt',
  ...Array.from(
    { length: 18 },
    (_, i) => `Inbound-${100 + i},Western distribution center,Sealed cartons,Accepted,RX-${200000 + i}`,
  ),
  `Meridian,East depot,Textiles,Accepted,${receipt}`,
].join('\n')
let store = new Store(home)

async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}

// Observe the actual prompt, including desk context, without changing the provider or its reply.
const prompts: string[] = []
async function turn(model: string, employee: string, work: string, visible: boolean) {
  const before = store.get(company).turns.length
  assert(before < 8, 'Reached the eight-turn trial limit.')
  const runner = new Scheduler(store, async (...args) => {
    const app = await prepareCodex(...args)
    if (!app.ready) return app
    return {
      ready: true,
      infer(prompt, ...params) {
        assert.equal(prompts.length, before)
        assert.equal(prompt.includes(receipt), visible, 'Unexpected receipt visibility in the model prompt.')
        prompts.push(digest(prompt))
        return app.infer(prompt, ...params)
      },
    }
  })
  try {
    await runner.tick()
  } finally {
    runner.shutdown()
  }
  store.close()
  store = new Store(home)
  const c = validateSnapshot(store.get(company))
  const reason = c.dispatches?.[0]?.failure ?? c.jobs[0].reason
  assert.equal(c.turns.length, before + 1, reason)
  const t = c.turns[before]
  console.log(t.employee, t.work, t.input, t.output, t.response?.split('\n')[0], reason)
  assert(t.status === 'verified' && t.input && t.output && t.response, reason)
  assert.equal(t.model, model)
  assert.equal(t.employee, employee)
  assert.equal(t.work, work)
  assert.equal(t.hold?.tokens, employee === clerk ? taskTokens : writingTokens)
  assert.equal(prompts.length, c.turns.length)
  assert.equal(t.contextDigest, prompts[before])
  return c
}

try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Probe', { inputTokens, outputTokens })
  await send({
    type: 'create',
    name: 'West Pier Receiving',
    owner: 'Lee',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      {
        name: 'Sam',
        roles: ['Receiving clerk'],
        charter: 'Copy inbound shipment records exactly as received.',
        personality: 'Careful and concise.',
        color: '#417692',
        model,
      },
      {
        name: 'Dean',
        roles: ['Manager'],
        rank: 'manager',
        charter: 'Verify shipment receipts in the completed manifest before recording a private note.',
        personality: 'Direct and precise.',
        color: '#438465',
        model,
      },
    ],
  })
  writeFileSync(join(desks, clerk, 'files', 'inbound.csv'), manifest)
  await send({
    type: 'management',
    manager,
    enabled: true,
    guidance: '',
    objective:
      'Verify the receipt for shipment Meridian in manifest.csv. First use action "inspect" with the file ID of manifest.csv as recipient and "last" as body. Once you see the final row, use action "hold" with an empty recipient and record Meridian and its exact receipt ID in the private note. Do not contact anyone.',
  })
  await send({
    type: 'task',
    owner: clerk,
    brief:
      'Copy @desk/inbound.csv verbatim, including the header and all 19 rows, into manifest.csv. Start with @tools/save manifest.csv on its own line and the raw CSV below. After saving, reply only "Manifest saved." Omit the shipment details from your reply. Do not contact anyone.',
  })
  await send({ type: 'play' })
  let c = store.get(company)
  while (c.jobs[0].stage === 'prepare') {
    assert(c.turns.length < 6, 'Reserve two turns for the manager.')
    c = await turn(model, clerk, c.jobs[0].id, true)
  }
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  assert(!file(c, job.report).body.includes(receipt))
  const [saved] = latestTaskFiles(c, job)
  assert.equal(saved?.taskFile, 'manifest.csv')
  assert.equal(saved.body.trim().replaceAll('\r\n', '\n'), manifest)
  assert(Buffer.byteLength(saved.body.slice(0, saved.body.indexOf(receipt))) > 1100)
  assert.equal(readFileSync(join(desks, clerk, 'files', `${saved.id}-${saved.name}`), 'utf8'), saved.body)
  const review = c.dispatches?.[0]
  assert(review?.state === 'waiting' && review.work === job.id && review.evidence.includes(saved.id))
  const note = (employee: string) => join(desks, employee, 'messages', `${review.id}.txt`)
  c = await turn(model, manager, review.id, false)
  const inspection = c.turns.at(-1)
  assert(inspection?.response && inspection.observation)
  const request = JSON.parse(inspection.response)
  assert.equal(request.action, 'inspect')
  assert.equal(request.recipient, saved.id)
  const evidence = JSON.parse(inspection.observation)
  assert.equal(evidence.id, saved.id)
  assert.equal(evidence.file, saved.taskFile)
  assert(evidence.offset > 0 && evidence.text.includes(receipt) && saved.body.endsWith(evidence.text))
  assert.equal(c.dispatches?.[0].state, 'waiting')
  assert(!existsSync(note(manager)))

  c = await turn(model, manager, review.id, true)
  const decision = c.dispatches?.[0]
  assert(decision?.state === 'complete' && decision.action === 'hold' && !decision.recipient)
  assert(decision.body)
  assert(decision.body.includes(receipt) && /Meridian/i.test(decision.body))
  assert(readFileSync(note(manager), 'utf8').includes(decision.body))
  assert(!existsSync(note(clerk)))
  assert.equal(c.dispatches?.length, 1)
  assert.equal(new Set(c.turns.map((t) => t.lease)).size, c.turns.length)
  const usage = usageSummary(c)
  assert.equal(usage.missing, 0)
  assert.equal(usage.plan, usage.input + usage.output)
  assert.equal(budgetState(c, Date.now()).pending, 0)
  console.log('PASS · Saved manifest, inspected final row, private manager note and restart.')
} finally {
  try {
    if (store.list().length) console.log('Assignment and review', usageSummary(store.get(company)))
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
}
