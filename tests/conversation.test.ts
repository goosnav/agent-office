import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { dialogue, nextQuestion, questionPrompt } from '../src/core/conversation'
import { sourceHeader } from '../src/core/reference'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

function run(c: Company | undefined, x: Command | WorkerCommand) {
  return commit(c, 'test', x, 1000, randomUUID())
}
function setup() {
  let c = run(undefined, { type: 'create', name: 'Depot', positions: 16, owner: 'Lee', zone: 'UTC' })
  c = run(c, { type: 'bind', model: 'test-model', enabled: true })
  return run(c, { type: 'hire', people: analysts.map((p) => ({ ...p, model: 'test-model' })) })
}
const question = { type: 'ask', body: 'What is the current status?', recipient: 'E-101' } as const
const answer = { type: 'answer', id: 'M-1', lease: 'a' } as const
const finish = {
  type: 'finish',
  lease: 'a',
  inputTokens: 100,
  outputTokens: 12,
  output: 'No jobs yet.',
} as const
test('explicit files stay next to the question even when the desk exceeds the chat window', () => {
  const body = 'Summarize @library/changes.md'
  const c = run(run(setup(), { ...question, body }), answer)
  const text = `${'測試'.repeat(140)}END`
  const attached = `${sourceHeader}\n${JSON.stringify({ path: 'library/changes.md', text })}\n`
  const prompt = questionPrompt(c, 'M-1', 'old notes '.repeat(700), [], 1536, [], attached)
  assert(Buffer.byteLength(prompt) <= 1536)
  assert(prompt.includes(attached))
  assert.equal(prompt.split(sourceHeader).length, 2)
  assert(prompt.endsWith(`Current question: ${body}\nAnswer:`))
  assert(!prompt.slice(prompt.indexOf(sourceHeader)).includes('old notes'))
})
test('one scoped reply per question, no follow-up or side effects', () => {
  let c = setup()
  c = run(c, question)
  assert.throws(() => run(c, question))
  c = run(c, answer)
  assert.match(questionPrompt(c, 'M-1'), /Methodical/)
  c = run(c, finish)
  assert.equal(c.jobs.length, 0)
  assert.equal(c.spent, 0)
  assert.equal(dialogue(c, 'E-101').length, 2)
  assert.equal(nextQuestion(c), undefined)
  assert.throws(() => run(c, finish))
  c = run(c, { ...question, recipient: 'E-102' })
  c = run(c, { type: 'answer', id: 'M-3', lease: 'b' })
  assert.doesNotMatch(questionPrompt(c, 'M-3'), /No jobs yet|Methodical/)
})
test('stop, disconnect and cancellation fence replies but count late usage', () => {
  for (const stop of [
    { type: 'pause', value: true },
    { type: 'bind', enabled: false, model: 'test-model' },
    { type: 'cancelQuestion', id: 'M-1' },
  ] as const) {
    let c = run(run(setup(), question), answer)
    c = run(c, stop)
    c = run(c, finish)
    assert.equal(c.turns[0].input, 100)
    assert.equal(c.memos.length, 1)
    assert.equal(c.memos[0].state, 'canceled')
    assert.throws(() => run(c, finish))
  }
})

test('Budget questions see the employee and company meter without including unrelated work or another model turn', () => {
  let c = run(run(run(setup(), question), answer), finish)
  c = run(c, { ...question, recipient: 'E-102', body: 'What is our token budget?' })
  c = run(c, { type: 'answer', id: 'M-3', lease: 'b' })
  const prompt = questionPrompt(c, 'M-3')
  assert.match(prompt, /you 0\/0, company 100\/12/)
  assert.match(prompt, /Billed API daily token limit: 240000[\s\S]*Held: 0\. Pending receipts: 1/)
  assert.doesNotMatch(prompt, /No jobs yet/)
  assert.equal(c.turns.length, 2)
  assert.equal(c.turns[1].hold?.tokens, 2368)
})
