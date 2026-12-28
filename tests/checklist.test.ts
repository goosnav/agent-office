import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checklist, taskFeedback } from '../src/core/checklist'
import { commit } from '../src/core/company'
import { dialogue, nextQuestion, questionPrompt } from '../src/core/conversation'
import { sample } from '../src/core/inventory'
import { validatePortable } from '../src/core/portable'
import { validateSnapshot } from '../src/core/restore'
import { analysts, offline } from '../src/core/team'
import { CommandSchema, type Company } from '../src/core/types'
import { DeskDisk } from '../src/runner/disk'
import { Workspace } from '../src/runner/workspace'

const owner = 'E-101',
  reviewer = 'E-102'
const assign = { type: 'assign', owner, reviewer, title: 'Inventory', csv: sample } as const
function send(c: Company | undefined, command: Parameters<typeof commit>[2]) {
  return commit(c, 'office', command, 1000 + (c?.revision ?? 0), randomUUID())
}
function team(model = offline) {
  let c = send(undefined, { type: 'create', owner: 'John', positions: 16, zone: 'UTC', name: 'Depot' })
  if (model !== offline) c = send(c, { type: 'bind', model, enabled: true })
  return send(c, { type: 'hire', people: analysts.map((e) => ({ ...e, model })) })
}
function run(c: Company, management = false) {
  const lease = randomUUID()
  const started = send(c, { type: management ? 'dispatch' : 'claim', id: management ? 'D-1' : 'W-1', lease })
  const output = management
    ? { action: 'escalate', recipient: '', body: 'Can we use the paper log?' }
    : { available: 8, incoming: 0, target: 12, shortfall: 4, note: 'Check receipts.', mood: 'steady' }
  return send(started, {
    type: 'finish',
    lease,
    ...(c.models.length ? { output: JSON.stringify(output), inputTokens: 121, outputTokens: 40 } : {}),
  })
}
const update = (key: string, action: 'complete' | 'reopen' | 'remove' | 'respond') =>
  ({ type: 'checklist', key, action }) as const

test('personal actions only affect one observed reminder and never submit a target, approve or veto work', () => {
  const pending = send(team(), assign)
  const { key } = checklist(pending)[0]
  let c = send(pending, update(key, 'complete'))
  assert(checklist(c)[0].done)
  assert.throws(() => send(c, update(key, 'complete')))
  c = send(c, update(key, 'reopen'))
  assert(!checklist(c)[0].done)
  c = send(c, update(key, 'remove'))
  assert.deepEqual(checklist(c), [])
  assert.deepEqual(
    c.memos.map((m) => m.recipient),
    [owner, owner, owner],
  )
  const [done, reopened, removed] = c.memos
  assert.match(done.body, /marked this reminder complete/)
  assert.match(reopened.body, /reopened this reminder/)
  assert.match(removed.body, /removed this reminder/)
  assert(c.memos.every((m) => m.body.includes('No action is authorized.') && !m.state))
  assert.equal(nextQuestion(c), undefined)
  assert.match(taskFeedback(c, owner), /removed this reminder/)
  assert.equal(taskFeedback(c, reviewer), '')
  assert.deepEqual(c.jobs, pending.jobs)
  assert.deepEqual(c.files, pending.files)
  assert.throws(() => send(c, update(key, 'complete')))
  c = send(c, { type: 'reply', id: 'W-1', target: 12 })
  assert.deepEqual(checklist(c), [])
  c = run(run(c))
  const [next] = checklist(c)
  assert.equal(next.stage, 'complete')
  assert(!next.done)
  assert.notEqual(next.key, key)
  assert.throws(() => send(c, { ...update(key, 'respond'), body: 'stale' }))
  assert.deepEqual(validateSnapshot(c).events, c.events)
  const demo = send(undefined, { type: 'example' })
  const approval = send(demo, update(checklist(demo)[0].key, 'complete'))
  assert.equal(approval.jobs[0].stage, 'approval')
  assert.equal(approval.spent, 0)
  validateSnapshot(approval)
})

test('a checklist response and plain attachment are durable only for the owner and assigned employee', (t) => {
  const pending = send(team(), assign)
  const { key } = checklist(pending)[0]
  const attachment = { name: 'Dock list.csv', text: 'order,qty\r\nC-1,12\r\n' }
  const first = send(pending, { ...update(key, 'respond'), body: 'Check this.', attachment })
  assert.equal(first.memos.length, 1)
  assert.equal(first.memos[0].recipient, owner)
  assert.deepEqual(first.memos[0].attachment, attachment)
  assert(first.memos[0].body.includes('M-1-Dock list.csv'))
  assert(!first.memos[0].body.includes(attachment.text))
  assert.match(taskFeedback(first, owner), /Dock list.csv/)
  assert.equal(taskFeedback(first, reviewer), '')
  assert.equal(nextQuestion(first), undefined)
  assert(!checklist(first)[0].done)
  const second = send(send(first, update(key, 'complete')), {
    ...update(key, 'respond'),
    attachment: { name: 'Note.md', text: 'For tomorrow.' },
  })
  const [row] = checklist(second)
  assert(row.done && row.replies.length === 2 && row.reply?.memo === 'M-3')
  assert.match(taskFeedback(second, owner), /For tomorrow/)
  assert.deepEqual(dialogue(second, owner), second.memos)
  assert.deepEqual(dialogue(second, reviewer), [])
  assert.deepEqual(second.jobs, pending.jobs)
  assert.deepEqual(second.files, pending.files)
  assert.deepEqual(second.turns, pending.turns)
  const c = send(second, update(key, 'remove'))
  assert.match(taskFeedback(c, owner), /removed this reminder/)
  assert.match(taskFeedback(c, owner), /For tomorrow/)
  const root = mkdtempSync(join(tmpdir(), 'checklist-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const disk = new DeskDisk(root)
  const path = disk.allocate()
  const workspace = new Workspace(disk, path)
  workspace.sync(validateSnapshot(c))
  const received = (employee: string) =>
    disk.read([path, 'desks', employee, 'files', 'M-1-Dock list.csv'], 8192)
  assert.equal(received(owner), attachment.text)
  assert.throws(() => received('E-01'))
  assert.throws(() => received(reviewer))
  assert(!Object.keys(workspace.portable(c)).some((file) => file.includes('M-1-')))
  assert.match(
    disk.read([path, 'desks', owner, 'messages', 'M-2.txt'], 8192),
    /marked this reminder complete/,
  )
  assert.match(disk.read([path, 'desks', owner, 'messages', 'M-4.txt'], 8192), /removed this reminder/)
  const delivered = (id: string) => disk.read([path, 'desks', id, 'messages', 'M-1.txt'], 8192)
  assert(delivered(owner).includes('M-1-Dock list.csv'))
  assert(!delivered(owner).includes(attachment.text))
  assert.equal(delivered('E-01'), delivered(owner))
  assert.throws(() => delivered(reviewer))
})

test('invalid or unsafe input never creates a memo, changes the recipient or grants authority', () => {
  const c = send(team(), assign)
  const command = { ...update(checklist(c)[0].key, 'respond'), body: 'Please review.' }
  assert.doesNotThrow(() =>
    CommandSchema.parse({ ...command, attachment: { name: 'Resume.txt', text: '台'.repeat(43690) } }),
  )
  for (const patch of [
    { body: ' ' },
    { body: 'x'.repeat(1201) },
    { body: 'x\0' },
    { recipient: reviewer },
    { action: 'complete' },
    ...['../note.md', 'commands.js', 'token.txt', 'C:task.csv', '.env', 'CON.txt'].map((name) => ({
      attachment: { name, text: 'OK' },
    })),
    ...['', 'zero\0', '台'.repeat(43691), 'api_key=secret', '\ud801'].map((text) => ({
      attachment: { name: 'File.txt', text },
    })),
  ]) {
    assert.throws(() => CommandSchema.parse({ ...command, ...patch }))
    assert.throws(() => send(c, { ...command, ...patch } as typeof command))
  }
  assert.equal(c.memos.length, 0)
  const snapshot = send(c, command)
  for (const corrupt of [
    (b: Company) => {
      b.memos[0].body += ' altered'
    },
    (b: Company) => {
      b.memos[0].recipient = reviewer
    },
    (b: Company) => {
      b.events[b.events.length - 1].actor = 'runner'
    },
    (b: Company) => {
      delete b.events[b.events.length - 1].checklist
    },
    (b: Company) => {
      b.memos.pop()
    },
  ]) {
    const copy = structuredClone(snapshot)
    corrupt(copy)
    assert.throws(() => validateSnapshot(copy))
  }
})

test('manager escalation response is a single scoped note, with no new model turn', () => {
  const configured = send(team('test@local'), {
    type: 'management',
    manager: owner,
    objective: 'Improve our inventory.',
    enabled: true,
  })
  const c = run(run(run(send(configured, { ...assign, target: 12 }))), true)
  const escalation = checklist(c).find((x) => x.kind === 'escalation')
  assert(escalation && escalation.employee === owner)
  const message = { ...update(escalation.key, 'respond'), body: 'Use signed counts only.' }
  const answered = send(c, message)
  assert(!checklist(answered).some((x) => x.kind === 'escalation'))
  assert.equal(answered.responses?.[0].body, answered.memos[0].body)
  assert.equal(answered.turns.length, c.turns.length)
  assert.throws(() => send(answered, message))
  assert.throws(() => send(answered, { type: 'respond', dispatch: 'D-1', body: 'Repeat.' }))
  validateSnapshot(answered)
  const marked = send(c, update(escalation.key, 'complete'))
  assert(!checklist(marked).some((item) => item.kind === 'escalation' && !item.done))
  const reopened = send(marked, update(escalation.key, 'reopen'))
  assert(checklist(reopened).some((item) => item.kind === 'escalation' && !item.done))
  const removed = send(reopened, update(escalation.key, 'remove'))
  assert.deepEqual(removed.dispatches, c.dispatches)
  assert.match(removed.responses?.[0].body ?? '', /removed this reminder/)
  assert(!checklist(removed).some((item) => item.kind === 'escalation'))
  assert.throws(() => send(removed, { type: 'respond', dispatch: escalation.id, body: 'late' }))
  assert.equal(removed.memos.length, 3)
  validateSnapshot(removed)
})

test('blocked work resurfaces on retry and locked approval rows remain available independently', () => {
  const blocked = send(send(team(), { ...assign, target: 10, csv: 'bad header' }), {
    type: 'claim',
    id: 'W-1',
    lease: 'first',
  })
  const [item] = checklist(blocked)
  assert.equal(item.stage, 'blocked')
  const fixed = send(send(blocked, update(item.key, 'remove')), { type: 'repair', id: item.id, csv: sample })
  assert.equal(checklist(run(run(fixed)))[0].stage, 'complete')
  const review = send(blocked, {
    type: 'requestApproval',
    review: {
      action: 'email',
      from: 'me@example.org',
      target: 'test@example.org',
      subject: 'Stocks',
      body: 'Internal simulation.',
      binding: 'a'.repeat(64),
      approvers: [{ id: 'E-01', revision: 1 }],
    },
  })
  const locked = (c: Company) => {
    const row = checklist(c).find((x) => x.kind === 'approval')
    assert(row)
    for (const action of ['complete', 'remove', 'reopen', 'respond'] as const)
      assert.throws(() => send(c, update(row.key, action)))
    validateSnapshot(c)
    return row
  }
  assert.equal(locked(review).stage, 'pending')
  // Core state transitions only. No SMTP transport or network exists here.
  const unknown = send(send(review, { type: 'vote', id: 'A-1', decision: 'approve' }), {
    type: 'submitMail',
    id: 'A-1',
  })
  assert.equal(locked(unknown).stage, 'unknown')
})

test('large UTF-8 attachment is checked on restore, quoted briefly in a single desk and excluded from editable ZIP files', () => {
  const c = send(team('fixture@local'), assign)
  const text = `${'Check the blue bin.\n'.padEnd(128 * 1024 - 6, 'b')}End123`
  const attachment = { name: 'Bins.txt', text }
  const sent = send(c, { ...update(checklist(c)[0].key, 'respond'), attachment })
  assert.equal(sent.memos[0].body.includes('M-1-Bins.txt · 131072 bytes'), true)
  assert.equal(sent.turns.length, 0)
  assert.deepEqual(validateSnapshot(sent).memos[0].attachment, attachment)
  assert.throws(() => validatePortable(sent, { 'desks/E-101/files/M-1-Bins.txt': 'duplicate' }))
  const ask = (recipient: string) => {
    const queued = send(sent, { type: 'ask', recipient, body: 'What was the latest update?' })
    return questionPrompt(send(queued, { type: 'answer', id: 'M-2', lease: 'typed' }), 'M-2')
  }
  assert.match(ask(owner), /Check the blue bin/)
  assert.doesNotMatch(ask(owner), /End123/)
  assert.doesNotMatch(ask(reviewer), /Bins.txt|blue bin/)
  for (const altered of [
    { ...attachment, name: 'Copy.txt' },
    { ...attachment, text: `x${text.slice(1)}` },
    undefined,
  ]) {
    const copy = structuredClone(sent)
    copy.memos[0].attachment = altered
    assert.throws(() => validateSnapshot(copy))
  }
  const forged = send(c, { type: 'memo', kind: 'message', recipient: owner, body: 'Generic message.' })
  forged.memos[0].attachment = attachment
  assert.throws(() => validateSnapshot(forged))
})

test('a reassignment keeps the old response private and rejects a stale recipient, even within one clock tick', () => {
  let c = send(team(), { type: 'hire', people: [{ ...analysts[0], name: 'Rob' }] })
  c = send(c, assign)
  const key = checklist(c)[0].key
  const cmd = { ...update(key, 'respond'), body: 'Earlier update' }
  const first = commit(c, c.id, cmd, c.jobs[0].updated, randomUUID())
  const changed = commit(
    first,
    c.id,
    { type: 'reassign', id: 'W-1', owner: 'E-103' },
    c.jobs[0].updated,
    randomUUID(),
  )
  validateSnapshot(changed)
  assert.equal(checklist(changed)[0].employee, 'E-103')
  assert.equal(checklist(changed)[0].replies.length, 0)
  assert.equal(taskFeedback(changed, 'E-103'), '')
  assert.match(taskFeedback(changed, owner), /Earlier update/)
  assert.throws(() => send(changed, cmd))
})

test('review-only copies and archived recipients remain inactive', () => {
  const complete = run(run(send(team(), { ...assign, target: 12 })))
  const retired = send(complete, { type: 'retire', id: owner })
  const [item] = checklist(retired)
  assert.equal(item.employee, undefined)
  assert.throws(() => send(retired, { ...update(item.key, 'respond'), body: 'No.' }))
  const checked = send(retired, update(item.key, 'complete'))
  assert.equal(checked.memos.length, 0)
  const copy = send(undefined, { type: 'restore', snapshot: checked })
  assert(checklist(copy)[0].done)
  assert.throws(() => send(copy, update(item.key, 'remove')))
})
