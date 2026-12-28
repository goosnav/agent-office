import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { commit } from '../src/core/company'
import { dialogue, questionPrompt } from '../src/core/conversation'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { CommandSchema } from '../src/core/types'
import { Approvals } from '../src/runner/approvals'
import { Store } from '../src/runner/store'

const proposal = {
  action: 'payment',
  target: 'Carton supplier',
  cents: 4800,
  subject: 'Invoice 234',
  body: 'Credit the cartons to the western warehouse.',
}
const result = { decision: 'approve', reason: 'Matches the approved quote.' }
function setup(t: TestContext, rule = 'E-101 E-102') {
  const home = mkdtempSync(join(tmpdir(), 'ao-approval-'))
  let s = new Store(home)
  const id = randomUUID()
  const model = `model@${'a'.repeat(64)}`
  t.after(() => {
    s.close()
    rmSync(home, { recursive: true, force: true })
  })
  s.apply({
    company: id,
    request: randomUUID(),
    expected: 0,
    command: {
      type: 'create',
      name: 'Warehouse',
      owner: 'Eric',
      positions: 16,
      zone: 'UTC',
      model,
      people: analysts.map((e) => ({ ...e, model })),
    },
  })
  function rules(who: string) {
    writeFileSync(
      join(s.workspace(id).path ?? assert.fail(), 'PRL.csv'),
      `Action,Target,UpToUSD,Approvers\npayment,*,50,${who}\n`,
    )
  }
  rules(rule)
  const service = () => new Approvals(s)
  const binding = service().preview(id, proposal).binding
  const request = () => service().submit(id, { proposal, binding })
  function answer(body: unknown) {
    const lease = randomUUID()
    const q = s.get(id).memos.find((m) => m.state === 'waiting')
    assert(q)
    const c = s.step(id, { type: 'answer', id: q.id, lease })
    const text = questionPrompt(c, q.id)
    assert.match(text, /Carton supplier/)
    assert.doesNotMatch(text, /Matches the approved quote/)
    s.step(id, { type: 'finish', lease, inputTokens: 160, outputTokens: 20, output: JSON.stringify(body) })
    return service().poll(s.get(id)).approvals?.at(-1)
  }
  return {
    id,
    binding,
    rules,
    request,
    answer,
    service,
    get: () => s.get(id),
    reopen() {
      s.close()
      s = new Store(home)
    },
  }
}
test('Independent decisions require the exact proposal and each named reviewer, survive restart and cannot be forged by a memo', (t) => {
  const f = setup(t)
  assert.throws(() =>
    f.service().submit(f.id, { proposal: { ...proposal, cents: 4900 }, binding: f.binding }),
  )
  assert.equal(f.request(), 'A-1')
  assert.throws(f.request)
  assert.throws(() => f.service().decide(f.id, { id: 'A-1', decision: 'approve' }))
  assert(
    !CommandSchema.safeParse({
      type: 'memo',
      kind: 'message',
      recipient: 'E-101',
      body: 'approve',
      review: 'A-1',
    }).success,
  )
  assert.equal(f.answer(result)?.state, 'pending')
  f.reopen()
  assert.equal(f.answer(result)?.state, 'approved')
  const c = f.get()
  assert.equal(c.spent, 0)
  assert.deepEqual(
    c.turns.map((t) => t.employee),
    ['E-101', 'E-102'],
  )
  assert.equal(dialogue(c, 'E-101').length, 0)
  validateSnapshot(c)
  const bad = structuredClone(c)
  if (bad.approvals) bad.approvals[0].approvers[1].reason = 'Forged'
  assert.throws(() => validateSnapshot(bad))
})
test('Owner and employee both required. Imports never re-activate the pending review.', (t) => {
  const f = setup(t, 'owner E-101')
  f.request()
  assert.equal(f.answer(result)?.state, 'pending')
  const copy = commit(
    undefined,
    randomUUID(),
    { type: 'importCompany', snapshot: f.get(), files: {} },
    Date.now(),
    randomUUID(),
  )
  assert.equal(copy.approvals?.[0].state, 'canceled')
  f.service().decide(f.id, { id: 'A-1', decision: 'approve' })
  assert.equal(f.get().approvals?.[0].state, 'approved')
  validateSnapshot(f.get())
  validateSnapshot(copy)
})
test('An edited spreadsheet, rejection or unstructured reply stops further review', (t) => {
  for (const kind of ['edit', 'reject', 'malformed']) {
    const f = setup(t)
    f.request()
    if (kind === 'edit') f.rules('owner')
    const a = f.answer(
      kind === 'malformed' ? 'approve' : { ...result, decision: kind === 'reject' ? 'reject' : 'approve' },
    )
    assert.equal(a?.state, kind === 'reject' ? 'rejected' : 'canceled')
    assert.equal(f.get().turns.length, 1)
    assert(!f.get().memos.some((m) => m.state === 'waiting'))
    validateSnapshot(f.get())
  }
})
