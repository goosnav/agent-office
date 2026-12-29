// Characterization of c82f3f4. Passing means the audit reproduced the behavior,
// including defects. Keep these outside the acceptance suite. No live provider.
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { status, workFor } from '../src/browser/shared'
import { nextQuestion } from '../src/core/conversation'
import { nextDispatch } from '../src/core/management'
import { validateSnapshot } from '../src/core/restore'
import { ownerGuidance } from '../src/core/steering'
import { analysts, person } from '../src/core/team'
import type { Command } from '../src/core/types'
import { nativeActivity } from '../src/runner/codexWorkspace'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'
import { recentVisits } from '../src/views/workTravel'

const model = `codex+plan/default@${'a'.repeat(64)}`
const owner = 'E-101'
const other = 'E-102'
const task = (brief: string, assignee = owner) => ({ type: 'task', owner: assignee, brief }) as const

function lab(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'office-audit-')))
  let db = new Store(root)
  const calls: { input: string; employee?: string }[] = []
  const replies: string[] = []
  let gate: Promise<void> | undefined
  const scheduler = new Scheduler(db, async () => ({
    ready: true,
    async infer(input, _signal, begin, _limit, _fields, workspace) {
      begin()
      calls.push({ input, employee: workspace?.employee })
      await gate
      return { inputTokens: 48, outputTokens: 9, output: replies.shift() ?? 'Report returned.' }
    },
  }))
  t.after(() => {
    scheduler.shutdown()
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  function create(initiative = false, staff = false) {
    const company = randomUUID()
    const read = () => db.get(company)
    const send = (command: Command, expected = read().revision) =>
      db.apply({ company, request: randomUUID(), expected, command }).snapshot
    send(
      {
        type: 'create',
        owner: 'Lee',
        name: 'Disposable',
        positions: 16,
        zone: 'UTC',
        model,
        initiative,
        people: staff
          ? [
              { ...analysts[0], model, station: 'O01', rank: 'manager', staffing: true },
              { ...analysts[1], model, station: 'O02', rank: 'operator', reportsTo: 'O01' },
            ]
          : analysts.map((e) => ({ ...e, model })),
      },
      0,
    )
    send({ type: 'play' })
    return { company, read, send }
  }
  return {
    create,
    db,
    calls,
    replies,
    approvals: scheduler.approvals,
    tick: () => scheduler.tick(),
    async hold() {
      const latch = Promise.withResolvers<void>()
      gate = latch.promise
      const pending = scheduler.tick()
      await new Promise((resolve) => setImmediate(resolve))
      assert.equal(calls.length, 1)
      return async () => {
        latch.resolve()
        await pending
        gate = undefined
      }
    },
    reopen() {
      // Simulate an abandoned claim without issuing an orderly scheduler shutdown.
      db.close()
      db = new Store(root)
      return db
    },
  }
}

test('A1 · a non-delivery becomes a verified response and completed job on disk', async (t) => {
  const f = lab(t)
  const { read, send } = f.create()
  send(task('Deliver the signed-off sales forecast in forecast.csv.'))
  const refusal = 'I cannot start. I am missing the figures.'
  f.replies.push(refusal)
  await f.tick()
  f.reopen()
  const c = read()
  validateSnapshot(c)
  assert.equal(c.turns[0].status, 'verified')
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(c.files.find((x) => x.id === c.jobs[0].report)?.body, refusal)
  assert(!c.files.some((x) => x.taskFile === 'forecast.csv'))
})

test('A2 · a file receipt buys another generation with a reconstructed prompt', async (t) => {
  const f = lab(t)
  const { read, send } = f.create()
  send(task('Save memo.txt and tell me when done.'))
  f.replies.push('@tools/save memo.txt\nBluebird-482', 'Done.')
  await f.tick()
  assert.equal(read().jobs[0].stage, 'prepare')
  assert.equal(read().turns[0].status, 'verified')
  assert(read().turns[0].observation)
  await f.tick()
  assert.equal(f.calls.length, 2)
  assert.match(f.calls[1].input, /Bluebird-482/)
  assert.notEqual(read().turns[0].lease, read().turns[1].lease)
  assert.equal(read().jobs[0].stage, 'complete')
})

test('A3 · one call blocks an independent company and finishes before owner steering', async (t) => {
  const f = lab(t)
  const a = f.create(),
    b = f.create()
  const version = a.send(task('Write the release note.')).revision
  b.send(task('Check expenses.', other))
  const release = await f.hold()
  assert.throws(() => a.send({ type: 'pause', value: true }, version), /updated the company/)
  const c = a.send({ type: 'ask', recipient: owner, body: 'W-1 should cover only June.' })
  assert.equal(c.memos[0].steering?.work, 'W-1')
  assert.equal(ownerGuidance(c, c.jobs[0], 960), '')
  await f.tick()
  assert.equal(b.read().turns.length, 0)
  await release()
  assert.equal(a.read().jobs[0].stage, 'complete')
  assert.equal(a.read().memos[0].state, 'waiting')
  await f.tick()
  await f.tick()
  assert.equal(b.read().jobs[0].stage, 'complete')
})

test('A4 · all hands interrupts work, cancels a question and adjourn leaves the job blocked', async (t) => {
  const f = lab(t)
  const { send, read } = f.create()
  send(task('Draft the report.'))
  const release = await f.hold()
  send({ type: 'ask', recipient: other, body: 'What is the deadline?' })
  send({ type: 'memo', kind: 'address', body: 'Team announcement.' })
  const c = send({ type: 'adjourn' })
  assert.equal(c.jobs[0].stage, 'blocked')
  assert.equal(c.turns[0].status, 'unknown')
  assert.equal(c.memos[0].state, 'canceled')
  await release()
  assert.equal(read().jobs[0].report, undefined)
})

test('A5 · exact UI selectors show the wrong worker and choose different transfer IDs', (t) => {
  const { db, create } = lab(t)
  const { company, send, read } = create()
  send(task('Audit shipments.'))
  const claim = (id: string) => db.step(company, { type: 'claim', id, lease: randomUUID() })
  const a = claim('W-1')
  assert.equal(status(a, person(a, 'E-01')), 'Working')
  assert.equal(a.turns[0].employee, owner)
  db.settle(company, {
    type: 'finish',
    lease: a.turns[0].lease,
    error: 'Missing file.',
    inputTokens: 10,
    outputTokens: 1,
  })
  send(task('Inspect refunds.'))
  const b = claim('W-2')
  db.settle(company, {
    type: 'finish',
    lease: b.turns[1].lease,
    inputTokens: 10,
    outputTokens: 1,
    output: 'Reviewed.',
  })
  send({ type: 'retryTask', id: 'W-1' })
  const c = claim('W-1')
  assert.equal(status(c, person(c, owner)), 'Result returned')
  // Mirror main.tsx ViewProps.task and ViewProps.reassign, without pointer automation.
  const shown = workFor(c, owner)[0]
  const selected = workFor(c, owner).find((j) => j.owner === owner && !j.report)
  assert.equal(shown.id, 'W-2')
  assert.equal(selected?.id, 'W-1')
  send({ type: 'reassign', id: selected.id, owner: other })
  assert.equal(read().jobs[0].owner, other)
  assert.equal(read().turns[2].status, 'unknown')
})

test('A6 · chat appears available and an inert mention can produce a Library visit', (t) => {
  const { db, create } = lab(t)
  const { company, send, read } = create()
  send({ type: 'ask', recipient: owner, body: 'How are things?' })
  const lease = randomUUID()
  const c = db.step(company, { type: 'answer', id: 'M-1', lease })
  assert.equal(status(c, person(c, owner)), 'Available')
  const cue = nativeActivity('printf "No library work needed"')
  // The string above is never executed. Supply a synthetic successful receipt.
  db.settle(company, {
    type: 'finish',
    lease,
    inputTokens: 48,
    outputTokens: 9,
    output: 'Fine.',
    nativeSteps: 1,
    workspaceActivity: cue,
    contextDigest: 'a'.repeat(64),
  })
  assert.equal(recentVisits(read(), Date.now())[0]?.section, 'library')
})

test('A7 · pending mail and manager review lose every selection to a task backlog', async (t) => {
  const f = lab(t)
  const { read, send } = f.create()
  send({ type: 'management', manager: other, objective: 'Review incoming work.', enabled: true })
  for (let i = 1; i <= 14; i++) send(task(`Review shipment ${i}`))
  await f.tick()
  send({ type: 'mail', recipient: other, cc: [], subject: 'Deadline', body: 'Please confirm.', reply: true })
  for (let i = 2; i <= 14; i++) {
    assert.equal(nextQuestion(read(), Date.now())?.id, 'M-1')
    assert.equal(nextDispatch(read(), Date.now())?.id, 'D-1')
    await f.tick()
    assert.equal(read().turns.at(-1)?.work, `W-${i}`)
  }
  await f.tick()
  assert.equal(read().turns.at(-1)?.work, 'M-1')
})

test('A8 · restart interrupts abandoned work. A new play command does not resume it', (t) => {
  const f = lab(t)
  const { company, send, read } = f.create()
  send(task('Prepare quarterly statements.'))
  const lease = randomUUID()
  f.db.step(company, { type: 'claim', id: 'W-1', lease })
  const db = f.reopen()
  assert.equal(read().turns[0].status, 'unknown')
  assert.equal(send({ type: 'play' }).jobs[0].stage, 'blocked')
  db.settle(company, { type: 'finish', lease, inputTokens: 30, outputTokens: 3, output: 'Late result.' })
  assert.equal(read().turns[0].status, 'failed')
  assert.equal(read().jobs[0].report, undefined)
})

test('A9 · an event duty and its follow-up receive different workspace eligibility', {
  skip: !['linux', 'darwin'].includes(process.platform),
}, async (t) => {
  const f = lab(t)
  const { company, read } = f.create()
  const folder = f.db.workspace(company).path
  assert(folder)
  const publicKey = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('base64')
  const duties = [{ id: 'intake', topic: 'arrival', owner, profile: 1, brief: 'Review the record.' }]
  writeFileSync(
    join(folder, 'permissions', 'events', 'desk.json'),
    JSON.stringify({ company, source: 'desk', publicKey, duties }),
  )
  const config = f.db.eventSource(company, 'desk')
  assert(config)
  // Start at the store boundary, after the transport's authentication step.
  assert.equal(f.db.acceptEvent(config, { id: 'one', topic: 'arrival', text: 'Sample receipt.' }).status, 201)
  f.replies.push('Recorded.\n@task self Compare the receipt to the packing list.')
  await f.tick()
  assert.equal(read().jobs[1]?.origin?.work, 'W-1')
  await f.tick()
  assert.deepEqual(
    f.calls.map((x) => x.employee),
    [undefined, owner],
  )
  validateSnapshot(read())
})

test('A10 · a manager delegation during review creates an analysis dispatch, no new job', async (t) => {
  const f = lab(t)
  const { read, send } = f.create()
  send({ type: 'management', manager: other, objective: 'Review incoming work.', enabled: true })
  send(task('Review shipment.'))
  f.replies.push(
    'Draft submitted.',
    JSON.stringify({ action: 'delegate', recipient: owner, body: 'Check the original dates.' }),
  )
  await f.tick()
  await f.tick()
  const c = read()
  assert.equal(c.jobs.length, 1)
  assert.equal(c.dispatches?.[1].kind, 'analysis')
  assert.equal(c.dispatches?.[1].work, 'W-1')
  assert.equal(f.calls[1].employee, undefined)
})

test('A11 · preserve independent staffing review and archival of the proposed report', async (t) => {
  const f = lab(t)
  const { company, read, send } = f.create(false, true)
  send({ type: 'ask', recipient: owner, body: 'Propose closing the seasonal desk.' })
  f.replies.push('@dismiss E-102 The seasonal work is finished.')
  await f.tick()
  assert.equal(read().approvals?.[0].state, 'pending')
  assert.equal(person(read(), other).archived, false)
  f.approvals.decide(company, { id: 'A-1', decision: 'approve' })
  f.reopen()
  const c = read()
  assert.equal(c.approvals?.[0].state, 'approved')
  assert.equal(c.employees.find((e) => e.id === other)?.archived, true)
  validateSnapshot(c)
})

test('A12 · private startup planning gets a native workspace despite its text restriction', {
  skip: !['linux', 'darwin'].includes(process.platform),
}, async (t) => {
  const f = lab(t)
  const { read } = f.create(true)
  f.replies.push('PASS')
  await f.tick()
  assert.equal(read().memos[0].context?.kind, 'briefing')
  assert.match(f.calls[0].input, /No external actions/)
  assert.equal(f.calls[0].employee, owner)
})
