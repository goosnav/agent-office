// One real local Talk call in a disposable company. A fresh owner setting
// must reach the employee even if their desk contains a very large document.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetState } from '../src/core/budget'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const tag = process.env.AO_BUDGET_MODEL ?? 'qwen3:0.6b'
const home = mkdtempSync(join(tmpdir(), 'office-budget-'))
const company = randomUUID()
const daily = randomInt(130000, 230000)
const store = new Store(home)
const send = (command: Command) =>
  store.apply({
    company,
    command,
    expected: store.list()[0]?.revision ?? 0,
    request: randomUUID(),
  })
const local = globalThis.fetch
const endpoint = 'http://127.0.0.1:11434/api/'
let attempts = 0
let receipt: { prompt_eval_count: number; eval_count: number; response: string } | undefined
globalThis.fetch = async (url, options) => {
  if (url === endpoint + 'tags') return local(url, options)
  assert.equal(url, endpoint + 'generate')
  const request = JSON.parse(String(options?.body))
  assert.equal(request.model, tag)
  assert.equal(++attempts, 1)
  assert.equal(request.options.num_ctx, 2048)
  assert.equal(request.options.num_predict, 320)
  assert.equal(request.think, false)
  assert(request.prompt.includes(`Company daily token limit: ${daily}`))
  assert(!request.prompt.includes('oversized'))
  assert(Buffer.byteLength(request.prompt) <= 1536)
  const result = await local(url, options)
  receipt = await result.clone().json()
  return result
}
try {
  const model = (await models()).find((m) => m.model.startsWith(tag + '@'))?.model
  assert(model, 'Install the chosen local Ollama model first.')
  send({
    type: 'create',
    owner: 'Adam',
    name: 'Workshop',
    positions: 16,
    zone: 'UTC',
    model,
    people: [{ ...analysts[0], model }],
  })
  send({ type: 'budget', daily, reserve: 20000, burst: 32768, hours: 8, managerHires: 0 })
  writeFileSync(join(home, 'company-001', 'desks', 'E-101', 'job.md'), 'oversized background\n'.repeat(10000))
  send({
    type: 'ask',
    recipient: 'E-101',
    body: 'What is our daily token budget? State the exact company daily token limit in a short sentence.',
  })
  const runner = new Scheduler(store)
  runner.visit(company)
  await runner.tick()
  const c = store.get(company)
  const turn = c.turns[0]
  assert.equal(c.turns.length, 1)
  assert(receipt, c.memos[0].failure)
  assert.equal(turn.status, 'verified', c.memos[0].failure)
  assert.equal(turn.input, receipt.prompt_eval_count)
  assert.equal(turn.output, receipt.eval_count)
  const usage = budgetState(c, Date.now())
  assert.equal(usage.spent, receipt.prompt_eval_count + receipt.eval_count)
  assert.equal(usage.remaining, daily - usage.spent)
  assert.equal(usage.pending, 0)
  const reply = c.memos.find((m) => m.replyTo === 'M-1')
  assert.equal(reply?.body, receipt.response.trim())
  console.log(
    tag,
    'daily',
    daily,
    'input',
    turn.input,
    'output',
    turn.output,
    'remaining',
    usage.remaining,
    'reply',
    reply?.body,
  )
  assert(reply?.body.replaceAll(',', '').includes(String(daily)))
} finally {
  globalThis.fetch = local
  store.close()
  rmSync(home, { recursive: true, force: true })
}
