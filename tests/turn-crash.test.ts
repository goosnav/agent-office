import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { nextQuestion } from '../src/core/conversation'
import { nextDispatch } from '../src/core/management'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Envelope } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Store } from '../src/runner/store'

const model = `fixture:1b@${'a'.repeat(64)}`
const recipient = 'E-101'
const question = { type: 'ask', recipient, body: 'Which orders still need labels?' } as const

// The child dies synchronously only after SQLite confirms the requested
// checkpoint. No worker, model, polling interval or grace period is involved.
function crash(root: string, input: Envelope, lease: string, mode: string) {
  const { company } = input
  const store = new Store(root)
  const send = (command: Command) =>
    store.apply({ company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 })
  const profiles =
    mode === 'briefing'
      ? [analysts[0]]
      : [...analysts, { ...analysts[1], name: 'Kai', roles: ['Operations manager'] }]
  send({
    type: 'create',
    name: 'Shipping',
    owner: 'Ada',
    zone: 'UTC',
    positions: 16,
    model,
    initiative: mode === 'briefing',
    people: profiles.map((e) => ({ ...e, model })),
  })
  if (mode === 'briefing') {
    store.step(company, { type: 'answer', id: 'M-1', lease })
    const { receipt } = store.apply(input)
    // A separate, private review also waits at this desk.
    const { snapshot } = send({
      type: 'mail',
      recipient,
      cc: [],
      subject: 'Label stock',
      body: 'A new roll arrived.',
      reply: false,
      assess: true,
    })
    assert.deepEqual(
      snapshot.memos.map((m) => m.state),
      ['running', 'waiting', undefined, 'waiting'],
    )
    writeSync(1, JSON.stringify(receipt))
  } else {
    assert.equal(mode, 'manager')
    send({ type: 'management', manager: 'E-103', objective: 'Review each handover.', enabled: true })
    for (const n of [1, 2]) {
      send({ type: 'task', owner: `E-10${n}`, brief: `Locate labels for order ${n}.` })
      const jobLease = randomUUID()
      store.step(company, { type: 'claim', id: `W-${n}`, lease: jobLease })
      store.step(company, {
        type: 'finish',
        lease: jobLease,
        inputTokens: 100,
        outputTokens: 11,
        output: `Check rack ${n}.`,
      })
    }
    const c = store.step(company, { type: 'dispatch', id: 'D-1', lease })
    assert.deepEqual(
      c.dispatches?.map((d) => d.state),
      ['running', 'waiting'],
    )
    writeSync(1, 'null')
  }
  process.kill(process.pid, 'SIGKILL')
}

function killedStore(t: TestContext, mode: 'briefing' | 'manager') {
  const root = mkdtempSync(join(tmpdir(), 'ao-turn-crash-'))
  let store: Store | undefined
  t.after(() => {
    store?.close()
    rmSync(root, { recursive: true, force: true })
  })
  const company = randomUUID(),
    lease = randomUUID()
  const input: Envelope = { company, request: randomUUID(), expected: 2, command: question }
  const child = spawnSync(
    process.execPath,
    ['--import', 'tsx', import.meta.filename, '--crash', root, JSON.stringify(input), lease, mode],
    { encoding: 'utf8' },
  )
  assert.ifError(child.error)
  if (process.platform === 'win32') assert.notEqual(child.status, 0, child.stderr)
  else assert.equal(child.signal, 'SIGKILL', child.stderr)
  const receipt = JSON.parse(child.stdout)
  function reopen() {
    store?.close()
    store = new Store(root)
    assert.deepEqual(store.issues(), [])
    return validateSnapshot(store.get(company))
  }
  const recovered = reopen()
  return {
    recovered,
    reopen,
    company,
    lease,
    input,
    receipt,
    get store() {
      assert(store)
      return store
    },
  }
}

if (process.argv[2] === '--crash') {
  crash(process.argv[3], JSON.parse(process.argv[4]), process.argv[5], process.argv[6])
} else {
  test('T11, T20, T58 · SIGKILL during a briefing preserves the acknowledged owner question and mail review', (t) => {
    const f = killedStore(t, 'briefing')
    const { company, input, lease, recovered, store } = f
    assert.equal(recovered.turns.length, 1)
    assert.equal(recovered.turns[0].lease, lease)
    assert.equal(recovered.turns[0].status, 'unknown')
    assert.equal(recovered.memos[0].context?.kind, 'briefing')
    assert.equal(recovered.memos[0].state, 'canceled')
    assert.equal(nextQuestion(recovered)?.id, 'M-2')
    assert.equal(recovered.memos[3].triage, 'M-3')
    assert.equal(recovered.memos[3].state, 'waiting')
    const replay = store.apply(input)
    assert(replay.replay)
    assert.deepEqual(replay.receipt, f.receipt)
    assert.equal(replay.snapshot.revision, recovered.revision)
    assert.throws(
      () => store.apply({ ...input, command: { ...question, body: 'Changed' } }),
      /cannot be replayed/,
    )

    const fresh = randomUUID()
    store.step(company, { type: 'answer', id: 'M-2', lease: fresh })
    const late = store.step(company, {
      type: 'finish',
      lease,
      inputTokens: 93,
      outputTokens: 12,
      output: '@task self Duplicate the lost briefing.',
    })
    assert.equal(late.turns[0].status, 'failed')
    assert.equal(late.turns[0].response, undefined)
    assert.equal(late.memos[1].state, 'running')
    assert.equal(late.jobs.length, 0)
    assert.throws(() =>
      store.step(company, {
        type: 'finish',
        lease,
        inputTokens: 93,
        outputTokens: 12,
        output: 'Second late answer.',
      }),
    )

    const answer = 'Orders four and five.'
    const delivered = store.step(company, {
      type: 'finish',
      lease: fresh,
      inputTokens: 112,
      outputTokens: 8,
      output: answer,
    })
    assert.equal(nextQuestion(delivered)?.id, 'M-4')
    const review = randomUUID()
    store.step(company, { type: 'answer', id: 'M-4', lease: review })
    store.step(company, { type: 'finish', lease: review, inputTokens: 66, outputTokens: 1, output: 'PASS' })
    const c = f.reopen()
    assert.equal(c.memos[1].state, 'answered')
    assert.equal(c.memos[3].state, 'answered')
    assert.deepEqual(
      c.memos.filter((m) => m.replyTo).map((m) => [m.replyTo, m.body]),
      [['M-2', answer]],
    )
    assert.deepEqual(
      c.turns.map((t) => t.work),
      ['M-1', 'M-2', 'M-4'],
    )
    assert.equal(nextQuestion(c), undefined)
    assert.equal(usageSummary(c).input, 271)
    assert.equal(usageSummary(c).output, 21)
    assert.equal(budgetState(c, Date.now()).pending, 0)
    assert.deepEqual(f.store.replay(input)?.receipt, f.receipt)
    assert.equal(f.store.get(company).revision, c.revision)
  })

  test('T11, T20 · SIGKILL during a manager review preserves the next review for that manager', (t) => {
    const f = killedStore(t, 'manager')
    const { recovered, company, lease, store } = f
    assert.deepEqual(
      recovered.dispatches?.map((d) => d.state),
      ['canceled', 'waiting'],
    )
    assert.equal(nextDispatch(recovered, Date.now())?.id, 'D-2')
    store.step(company, {
      type: 'finish',
      lease,
      inputTokens: 102,
      outputTokens: 12,
      output: JSON.stringify({ action: 'message', recipient, body: 'Ignore this stale message.' }),
    })
    const fresh = randomUUID()
    store.step(company, { type: 'dispatch', id: 'D-2', lease: fresh })
    store.step(company, {
      type: 'finish',
      lease: fresh,
      inputTokens: 143,
      outputTokens: 22,
      output: JSON.stringify({ action: 'hold', recipient: '', body: 'The handover is clear.' }),
    })
    const c = f.reopen()
    assert.deepEqual(
      c.dispatches?.map((d) => [d.state, d.action]),
      [
        ['canceled', undefined],
        ['complete', 'hold'],
      ],
    )
    assert.equal(nextDispatch(c, Date.now()), undefined)
    assert(!c.attention?.length)
    assert.equal(budgetState(c, Date.now()).pending, 0)
  })
}
