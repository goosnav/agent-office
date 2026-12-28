import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { dialogue, nextQuestion, questionPrompt } from '../src/core/conversation'
import { checklist, taskFeedback } from '../src/core/checklist'
import { commit } from '../src/core/company'
import { validateSnapshot } from '../src/core/restore'
import { type Command, EnvelopeSchema } from '../src/core/types'
import { workRead } from '../src/core/workReader'
import { Store } from '../src/runner/store'

const id = 'E-101'
const model = `local@${'a'.repeat(64)}`

function office(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-role-memory-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const send = (command: Command) =>
    store.apply(
      EnvelopeSchema.parse({
        company,
        command,
        expected: command.type === 'create' ? 0 : current().revision,
        request: randomUUID(),
      }),
    ).snapshot
  const begin = (work: string) => {
    const lease = randomUUID()
    store.step(company, { type: work.startsWith('W-') ? 'claim' : 'answer', id: work, lease })
    return lease
  }
  const finish = (lease: string, output: string) =>
    store.step(company, { type: 'finish', lease, output, inputTokens: 90, outputTokens: 12 })
  send({
    type: 'create',
    name: 'Press',
    positions: 16,
    zone: 'UTC',
    owner: 'Adam',
    model,
    people: [
      { name: 'Ben', roles: ['Editor'], color: '#417692', personality: 'Brief', charter: 'Write.', model },
    ],
  })
  send({ type: 'transfer', id, swap: false })
  send({ type: 'ask', recipient: id, body: 'Review the Cedar acquisition.' })
  finish(begin('M-1'), 'The agreed valuation is Birch.')
  send({ type: 'task', owner: id, brief: 'Compare Sequoia offers.' })
  finish(begin('W-1'), 'Board decision: Maple.')
  return {
    send,
    current,
    begin,
    finish,
    next(briefing = false) {
      store.close()
      store = new Store(root)
      const c = validateSnapshot(current())
      assert.match(c.files.at(-1)?.body ?? '', /Maple/)
      assert.equal(dialogue(c, id).length, 2)
      if (briefing) send({ type: 'initiative', enabled: true })
      else send({ type: 'ask', recipient: id, body: 'What is next?' })
      const m = nextQuestion(current())
      assert(m && m.recipient === id)
      assert.equal(!!m.context, briefing)
      begin(m.id)
      const active = validateSnapshot(current())
      return {
        prompt: questionPrompt(active, m.id),
        evidence: active.memos.at(-1)?.evidence,
        work: workRead(active, id, '@tools/work W-1'),
      }
    },
  }
}

test('Pausing and resuming the same CEO preserves chat and completed work after restart', (t) => {
  const f = office(t)
  f.send({ type: 'pause', id, value: true })
  f.send({ type: 'pause', id, value: false })
  const { prompt, work, evidence } = f.next()
  assert.match(work, /Maple/)
  assert.match(prompt, /Cedar/)
  assert.match(prompt, /Birch/)
  assert.match(prompt, /Maple/)
  assert.equal(evidence, 'F-2')
})

test('New mail and feedback stay in the current appointment even within an existing thread', (t) => {
  const f = office(t)
  const item = checklist(f.current()).find((i) => i.work === 'W-1')
  assert(item)
  f.send({ type: 'checklist', key: item.key, action: 'respond', body: 'Finance feedback.' })
  assert.match(taskFeedback(f.current(), id), /Finance feedback/)
  const email = { type: 'mail', recipient: id, subject: 'Notes', reply: true } as const
  f.send({ ...email, cc: [], body: 'Finance minutes.' })
  f.finish(f.begin('M-4'), 'Board amendments.')
  f.send({ type: 'transfer', id: 'E-01', swap: false })
  assert.equal(taskFeedback(f.current(), id), '')
  f.send({ ...email, cc: [], parent: 'M-4', body: 'Next publication.' })
  f.finish(f.begin('M-6'), 'Article revisions.')
  f.send({ ...email, cc: [], parent: 'M-6', body: 'Current date?' })
  f.begin('M-8')
  const current = validateSnapshot(f.current())
  const prompt = questionPrompt(current, 'M-8')
  assert.match(prompt, /Next publication/)
  assert.match(prompt, /Article revisions/)
  assert.doesNotMatch(prompt, /Finance|Board amendments/)
  const mark = current.employees[1].historyFrom
  assert(mark)
  mark.memos = 0
  assert.throws(() => validateSnapshot(current), /history boundary/)
})

test('Legacy profiles with no reliable chat boundary start fresh and remember subsequent answers', (t) => {
  const f = office(t)
  const c = structuredClone(f.current())
  delete c.employees[1].historyFrom
  let company = validateSnapshot(c)
  const at = company.events[company.events.length - 1].at
  for (const n of [3, 5]) {
    const lease = randomUUID()
    company = commit(
      company,
      company.id,
      { type: 'ask', recipient: id, body: 'New appointment.' },
      at,
      randomUUID(),
    )
    company = commit(company, company.id, { type: 'answer', id: `M-${n}`, lease }, at, randomUUID())
    const prompt = questionPrompt(validateSnapshot(company), `M-${n}`)
    assert.doesNotMatch(prompt, /Cedar|Birch/)
    assert.equal(prompt.includes('New answer.'), n === 5)
    company = commit(
      company,
      company.id,
      { type: 'finish', lease, output: 'New answer.', inputTokens: 50, outputTokens: 9 },
      at,
      randomUUID(),
    )
  }
})

for (const route of ['chat', 'briefing'] as const) {
  test(`T25 · a former CEO's ${route} does not automatically replay executive history after handback`, (t) => {
    const f = office(t)
    f.send({ type: 'transfer', id: 'E-01', swap: false })
    const { prompt, work, evidence } = f.next(route === 'briefing')
    assert.match(work, /^Unavailable/)
    assert.match(prompt, /Editor/)
    assert.doesNotMatch(prompt, /Cedar|Birch|Sequoia|Maple/)
    assert.equal(evidence, undefined)
  })
}

test('Changing providers cannot send earlier executive chat or completed results to the new model', (t) => {
  const f = office(t)
  const hosted = `openai+env/text@${'b'.repeat(64)}`
  f.send({ type: 'bind', enabled: true, model: hosted })
  f.send({ type: 'supervision', id, manager: '', staffing: false, model: hosted })
  const { prompt, work, evidence } = f.next()
  assert.match(work, /^Unavailable/)
  assert.doesNotMatch(prompt, /Cedar|Birch|Sequoia|Maple/)
  assert.equal(evidence, undefined)
})
