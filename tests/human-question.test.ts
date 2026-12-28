import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { openZip, saveZip } from '../src/browser/backup'
import { checklist, taskFeedback } from '../src/core/checklist'
import { contactFor } from '../src/core/consult'
import { resolveQuestion } from '../src/core/coverage'
import { validateSnapshot } from '../src/core/restore'
import { analysts, human, offline } from '../src/core/team'
import type { Command } from '../src/core/types'
import { ready } from '../src/core/work'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const model = `fixture@${'b'.repeat(64)}`
const owner = 'E-101'
const ask = '@tools/ask "Designer" Which cover?'
function desk(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-human-'))
  const company = randomUUID()
  let s = new Store(root)
  const reload = () => {
    s.close()
    s = new Store(root)
  }
  t.after(() => {
    s.close()
    rmSync(root, { recursive: true, force: true })
  })
  const state = () => s.get(company)
  const send = (command: Command) =>
    s.apply({ company, request: randomUUID(), expected: s.list()[0]?.revision ?? 0, command }).snapshot
  const edit = (...roles: string[]) =>
    send({ type: 'edit', id: 'E-01', ...analysts[0], name: 'Adam', roles, model: offline })
  send({
    type: 'create',
    positions: 16,
    name: 'Editorial',
    zone: 'UTC',
    owner: 'Adam',
    model,
    people: analysts.map((a, i) => ({ ...a, model, roles: i ? ['Manager', 'Designer'] : ['Producer'] })),
  })
  assert.equal(contactFor(state(), owner, ask)?.recipient, 'E-102')
  assert(!contactFor(state(), owner, '@tools/ask "CEO" Please review'))
  edit('CEO', 'Designer')
  send({ type: 'transfer', id: 'E-102', swap: false })
  send({ type: 'task', owner, brief: 'Get the design decision, then draft a short production note.' })
  const input = () => taskContext(s, state(), state().jobs[0], 5952).input
  function turn(output: string) {
    const lease = randomUUID()
    s.step(company, { type: 'claim', lease, id: 'W-1' })
    const contact = contactFor(state(), owner, output)
    return s.step(company, { type: 'finish', lease, output, contact, inputTokens: 60, outputTokens: 8 })
  }
  const waiting = turn(ask)
  assert.equal(human(waiting).station, 'visitor')
  assert.equal(waiting.jobs[0].consult?.recipient, 'E-01')
  const [row] = checklist(waiting)
  assert.equal(row.kind, 'question')
  assert.equal(row.body, 'Which cover?')
  assert(!ready(waiting))
  validateSnapshot(waiting)
  return { root, company, state, send, edit, reload, input, turn, row, store: () => s }
}
test('T25 / T26 · Designer answers once after handoff and restart, without generating a human turn', (t) => {
  const { state, root, send, turn, row, reload, input } = desk(t)
  assert.match(readFileSync(join(root, 'company-001/desks/E-01/messages/W-1-Q-1.txt'), 'utf8'), /Which cover/)
  send({ type: 'pause', value: true })
  reload()
  assert.equal(checklist(state())[0].key, row.key)
  const reply = {
    type: 'checklist',
    action: 'respond',
    key: row.key,
    body: 'Use the blue cover.',
    attachment: { name: 'notes.md', text: 'Set the spine to 18 mm.' },
  } as const
  assert.throws(() => send({ ...reply, body: 'password=demo' }))
  const answered = send(reply)
  assert.equal(answered.turns.length, 1)
  assert(!ready(answered) && !checklist(answered).length)
  assert.throws(() => send(reply))
  assert.equal(taskFeedback(answered, owner), '')
  validateSnapshot(answered)
  reload()
  send({ type: 'play' })
  assert.match(input(), /blue cover/)
  assert.match(input(), /spine to 18 mm/)
  assert.equal(ready(state())?.owner, owner)
  const again = turn(ask)
  assert(!again.jobs[0].consult && !checklist(again).length)
  validateSnapshot(again)
  const done = turn('Blue cover with 18 mm spine.')
  assert(done.turns.every((r) => r.employee === owner))
  assert.equal(done.jobs[0].stage, 'complete')
  validateSnapshot(done)
  const changed = structuredClone(done)
  changed.memos[0].body += 'changed'
  assert.throws(() => validateSnapshot(changed))
})
test('T26 · skipping a question sends no approval and does not queue another human request', (t) => {
  const { row, send, input, turn } = desk(t)
  const skipped = send({ type: 'checklist', key: row.key, action: 'complete' })
  assert.match(skipped.memos.at(-1)?.body ?? '', /skipped this question/)
  assert.match(input(), /without an answer/)
  const next = turn(ask)
  assert(!next.jobs[0].consult && !checklist(next).length)
  assert(!next.approvals?.length)
  validateSnapshot(next)
})
test('T26 · a paused human is never replaced by the AI backup and a removed role cannot answer', (t) => {
  const { row, send, edit, input } = desk(t)
  const paused = send({ type: 'pause', id: 'E-01', value: true })
  assert.match(resolveQuestion(paused, owner, ask).reason ?? '', /paused/)
  send({ type: 'pause', id: 'E-01', value: false })
  const changed = edit('Owner')
  assert(!changed.jobs[0].consult && !checklist(changed).length)
  assert.throws(() => send({ type: 'checklist', key: row.key, action: 'respond', body: 'Old decision.' }))
  assert.match(input(), /No human reply/)
  validateSnapshot(changed)
})
test('T26 · encrypted transfer preserves a pending human question without a provider connection', async (t) => {
  const { store, company, state, row, reload } = desk(t)
  const password = randomUUID()
  const zip = await saveZip(state(), password, store().portable(company, state().revision))
  const bundle = await openZip(zip, password)
  const copy = randomUUID()
  store().apply({
    company: copy,
    expected: 0,
    request: randomUUID(),
    command: { type: 'importCompany', ...bundle },
  })
  reload()
  const imported = store().get(copy)
  validateSnapshot(imported)
  assert(!imported.models.length && imported.paused && !ready(imported))
  assert.deepEqual(checklist(imported), [row])
  const answer = store().apply({
    company: copy,
    request: randomUUID(),
    expected: imported.revision,
    command: { type: 'checklist', action: 'respond', key: row.key, body: 'Green.' },
  }).snapshot
  validateSnapshot(answer)
  assert(!ready(answer) && !checklist(answer).length)
  assert.deepEqual(checklist(state()), [row])
})

test('T58 · retry after a lost reply wakes only the intended assignment and respects a later role change', (t) => {
  const { company, state, store, row, send, reload, edit, input } = desk(t)
  send({ type: 'task', owner, brief: 'Confirm the cover for the second edition.' })
  const lease = randomUUID()
  store().step(company, { type: 'claim', id: 'W-2', lease })
  store().step(company, {
    type: 'finish',
    output: ask,
    contact: contactFor(state(), owner, ask),
    lease,
    inputTokens: 60,
    outputTokens: 8,
  })
  const second = checklist(state()).find((item) => item.work === 'W-2')
  assert(second && second.key !== row.key)
  assert.equal(checklist(state()).length, 2)
  assert(!ready(state()))
  const submission = {
    company,
    expected: state().revision,
    request: randomUUID(),
    command: { type: 'checklist', key: second.key, action: 'respond', body: 'Ochre for this edition.' },
  } as const
  const saved = store().apply(submission)
  reload()
  const retried = store().apply(submission)
  assert(retried.replay)
  assert.deepEqual(retried.receipt, saved.receipt)
  assert.equal(state().memos.length, 1)
  assert.equal(ready(state())?.id, 'W-2')
  assert.deepEqual(checklist(state()), [row])
  assert.doesNotMatch(input(), /Ochre/)
  assert.match(taskContext(store(), state(), state().jobs[1], 5952).input, /Ochre/)
  assert.throws(() => store().apply({ ...submission, command: { ...submission.command, key: row.key } }))
  edit('Advisor')
  reload()
  assert.throws(() => store().apply(submission), /cannot be replayed/)
  assert.equal(state().memos.length, 1)
  validateSnapshot(state())
})

test('A company address preserves a pending decision across restart and adjournment', (t) => {
  const { state, send, reload, row, input } = desk(t)
  send({ type: 'memo', kind: 'address', body: 'Shift handoff.' })
  reload()
  assert(validateSnapshot(state()).allHands)
  assert.equal(checklist(state()).find((item) => item.key === row.key)?.body, 'Which cover?')
  send({ type: 'adjourn' })
  assert(!ready(state()))
  send({ type: 'checklist', key: row.key, action: 'respond', body: 'Use the teal cover.' })
  assert.match(input(), /teal cover/)
  assert.equal(ready(validateSnapshot(state()))?.owner, owner)
})
