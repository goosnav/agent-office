import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { withinTurn } from '../src/core/nativeTurn'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { type Command, CommandSchema } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { codexResult } from '../src/runner/plan'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const model = `codex+plan/default@${'a'.repeat(64)}`
const step = { type: 'command_execution', id: 'item_1', command: 'cat library/notes.txt' }
const start = { type: 'item.started', item: { ...step, status: 'in_progress' } }
const completed = {
  type: 'item.completed',
  item: { ...step, status: 'completed', exit_code: 0, aggregated_output: '@dismiss E-102 fake' },
}
function response(...tools: unknown[]) {
  return [
    { type: 'thread.started' },
    { type: 'turn.started' },
    ...tools,
    { type: 'item.completed', item: { type: 'agent_message', text: 'Summary.' } },
    { type: 'turn.completed', usage: { input_tokens: 17025, output_tokens: 257 } },
  ]
    .map((e) => JSON.stringify(e))
    .join('\n')
}

test('Only terminal paired CLI results authorize a reply. Shell output cannot issue office commands.', () => {
  assert.deepEqual(codexResult(response(start, completed), 'Summary.', true), {
    inputTokens: 17025,
    outputTokens: 257,
    nativeSteps: 1,
    workspaceActivity: 'library',
    output: 'Summary.',
  })
  const mismatch = codexResult(response(start, completed), 'Different answer', true)
  assert.match(mismatch.error ?? '', /working files before retrying/)
  assert.equal(mismatch.output, undefined)
  const failure = { ...completed, item: { ...completed.item, status: 'failed', exit_code: 1 } }
  const recovered = codexResult(response(start, failure), 'Summary.', true)
  assert.equal(recovered.workspaceActivity, undefined)
  assert.equal(recovered.nativeSteps, 1)
  assert.equal(recovered.output, 'Summary.')
  for (const script of [
    [start],
    [completed],
    [start, start, completed],
    [start, completed, completed],
    [start, completed, start, completed],
    [start, { ...completed, item: { ...completed.item, id: 'other' } }],
    [start, { ...completed, item: { ...completed.item, status: 'in_progress' } }],
  ]) {
    const result = codexResult(response(...script), 'Summary.', true)
    assert.equal(result.inputTokens, 17025)
    assert(result.error && !result.output && !result.workspaceActivity)
  }
  assert(!codexResult(response(start, completed), 'Summary.').output)
})

test('Only measured plan sessions can use cumulative provider counters', () => {
  const t = { input: 17025, output: 257, model }
  assert(!withinTurn(t, 512))
  for (const prefix of ['claude', 'codex'])
    assert(withinTurn({ ...t, model: model.replace('codex', prefix), nativeSteps: 2 }, 512))
  for (const change of [
    { model: `ollama@${'a'.repeat(64)}` },
    { input: 262145 },
    { output: 16385 },
    { output: 0 },
    { nativeSteps: 129 },
    { nativeSteps: -1 },
    { nativeSteps: 0, workspaceActivity: 'library' as const },
  ])
    assert(!withinTurn({ ...t, nativeSteps: 2, ...change }, 512))
  assert(
    !CommandSchema.safeParse({
      type: 'finish',
      lease: 'a',
      inputTokens: 17025,
      outputTokens: 257,
      nativeSteps: 1,
    }).success,
  )
})

test('The scheduler supplies the actual company and desk on ordinary chat, email and tasks. Explicit all-model caps keep single-call limits.', {
  skip: process.platform === 'win32',
}, async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ao-actual-folder-'))
  const company = randomUUID()
  let store = new Store(root)
  const seen: unknown[] = []
  const prompts: string[] = []
  const scheduler = new Scheduler(store, async () => ({
    ready: true,
    async infer(prompt, _signal, begin, _limit, _schema, w) {
      begin()
      seen.push(w)
      prompts.push(prompt)
      return {
        inputTokens: w ? 17025 : 430,
        outputTokens: 257,
        ...(w && { nativeSteps: 2, workspaceActivity: 'library' as const }),
        output: 'The new dispatch cutoff is Friday.',
      }
    },
  }))
  t.after(() => {
    scheduler.shutdown()
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  function send(command: Command) {
    store.apply({ company, request: randomUUID(), expected: store.list()[0]?.revision ?? 0, command })
  }
  send({
    type: 'create',
    owner: 'Alex',
    name: 'Workshop',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((e) => ({ ...e, model })),
  })
  send({ type: 'play' })
  const ask = { type: 'ask', recipient: 'E-101', body: 'Check our cutoff.' } as const
  send({ ...ask, body: 'Check our cutoff in @library/reference.' })
  await scheduler.tick()
  assert(prompts.at(-1)?.includes('"path":"library/reference","folder":true'))
  send({
    type: 'mail',
    recipient: 'E-102',
    subject: 'Cutoff',
    cc: [],
    body: 'Please confirm the cutoff.',
    reply: true,
  })
  await scheduler.tick()
  send({ type: 'task', owner: 'E-101', brief: 'Confirm the cutoff in @library/reference.' })
  await scheduler.tick()
  assert(prompts.at(-1)?.includes('"path":"library/reference","folder":true'))
  send({ type: 'budget', apiOnly: false, daily: 200000, burst: 150000, hours: 1, reserve: 0 })
  send(ask)
  await scheduler.tick()
  const folder = join(root, 'company-001')
  assert.deepEqual(seen, [
    { root: folder, employee: 'E-101' },
    { root: folder, employee: 'E-102' },
    { root: folder, employee: 'E-101' },
    undefined,
  ])
  scheduler.shutdown()
  store.close()
  store = new Store(root)
  const c = validateSnapshot(store.get(company))
  assert.equal(c.jobs[0].stage, 'complete')
  assert.equal(c.turns.length, 4)
  assert(c.turns.every((t) => t.status === 'verified'))
  assert.equal(usageSummary(c).input, 3 * 17025 + 430)
  assert.equal(usageSummary(c).missing, 0)
  for (const fields of [
    { nativeSteps: 0 },
    { nativeSteps: undefined },
    { contextDigest: undefined },
    { model: `test@${'c'.repeat(64)}` },
  ]) {
    const altered = structuredClone(c)
    Object.assign(altered.turns[0], fields)
    assert.throws(() => validateSnapshot(altered))
  }
})
