import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { backup, unlock } from '../src/browser/backup'
import { commit } from '../src/core/company'
import { nextQuestion } from '../src/core/conversation'
import { digest, sample } from '../src/core/inventory'
import { validateSnapshot } from '../src/core/restore'
import { analysts, ceo, offline } from '../src/core/team'
import type { Company, Command, WorkerCommand } from '../src/core/types'
import { ready } from '../src/core/work'
import { Store } from '../src/runner/store'

const at = Date.UTC(2026, 11, 20)
const create = { type: 'create', name: 'Warehouse', positions: 16, zone: 'UTC', owner: 'Lee' } as const
const pair = { owner: 'E-101', reviewer: 'E-102' }
const assign = { type: 'assign', ...pair, title: 'Stock', csv: sample, target: 12 } as const
const local = 'model@digest'
function send(c: Company | undefined, x: Command | WorkerCommand, time = at) {
  return commit(c, c?.id ?? 'source', x, time, randomUUID())
}
function company(model = offline) {
  let c = send(undefined, create)
  if (model !== offline) c = send(c, { type: 'bind', enabled: true, model })
  return send(c, { type: 'hire', people: analysts.map((e) => ({ ...e, model })) })
}
function complete(c: Company, output?: string) {
  const lease = randomUUID()
  return send(send(c, { type: 'claim', id: ready(c, at)?.id ?? '', lease }), {
    type: 'finish',
    lease,
    output,
    ...(output ? { inputTokens: 105, outputTokens: 36 } : {}),
  })
}
function restore(snapshot: Company) {
  return commit(undefined, 'copy', { type: 'restore', snapshot }, at, randomUUID())
}
function reject(c: Company, ...changes: Array<(bad: Company) => unknown>) {
  for (const change of changes) {
    const bad = structuredClone(c)
    change(bad)
    assert.throws(() => restore(bad), change.toString())
  }
}

test('valid transfers preserve old identities, completed proof, old names, all hands and stale inputs', () => {
  let c = complete(complete(send(company(), assign)))
  c = send(c, { ...analysts[1], type: 'edit', id: pair.reviewer, name: 'June' })
  c = send(c, { type: 'transfer', id: pair.owner, swap: true })
  c = send(c, { type: 'retire', id: pair.reviewer })
  c = send(c, { type: 'memo', kind: 'address', body: 'Shift change.' })
  const copy = commit(undefined, 'copy', { type: 'restore', snapshot: c }, at + 86400001, randomUUID())
  assert.equal(ceo(copy).id, pair.owner)
  assert.ok(copy.allHands && copy.reviewOnly && copy.paused && !copy.background)
  assert.deepEqual(copy.events.slice(0, -1), c.events)
  assert.deepEqual(copy.files, c.files)
  assert.equal(restore(copy).revision, copy.revision + 1)
  assert.throws(() => send(copy, { type: 'pause', value: false }))
  const invalid = send(company(), { ...assign, csv: 'bad header' })
  const blocked = send(invalid, { type: 'claim', id: 'W-1', lease: 'bad' })
  const repaired = send(blocked, { type: 'repair', id: 'W-1', csv: sample })
  assert.equal(restore(blocked).jobs[0].stage, 'blocked')
  assert.equal(restore(complete(complete(repaired))).jobs[0].stage, 'complete')
})

test('stock reports from before and after the offline purchase retain their historical counts', () => {
  let c = send(undefined, { type: 'example' })
  assert.equal(restore(c).jobs[0].stage, 'approval')
  c = complete(complete(send(c, { type: 'run', revision: 5 })))
  c = send(c, { type: 'decide', id: 'W-42', decision: 'approve' })
  c = complete(complete(send(c, { type: 'run', revision: 5 })))
  assert.deepEqual(restore(c).files, c.files)
  reject(
    c,
    (b) => b.spent++,
    (b) => (b.incoming = 0),
    (b) => b.models.push(local),
    (b) => (b.workflows[0].source = 'F-2'),
  )
})

test('historical targets, corrections with old reports and revoked defaults stay scoped', () => {
  const ask = { ...assign, target: undefined }
  let c = send(send(company(), ask), { type: 'reply', id: 'W-1', target: 12, remember: true })
  c = complete(complete(c))
  c = complete(send(c, ask))
  c = send(c, { type: 'reviseTarget', version: 1, units: 21 })
  assert.equal(restore(c).jobs[1].report, undefined)
  c = complete(complete(c))
  c = send(send(c, ask), { type: 'reviseTarget', version: 2 })
  assert.deepEqual(
    restore(c).jobs.map((j) => j.target),
    [12, 21, undefined],
  )
  assert.deepEqual(restore(c).files, c.files)
  reject(
    c,
    (b) => b.targets?.pop(),
    (b) => (b.jobs[1].targetVersion = 1),
    (b) => (b.jobs[2].targetVersion = 3),
    (b) => {
      if (b.targets) b.targets[0].location = 'East'
    },
    (b) => {
      if (b.targets) b.targets[1].source = 'F-4'
    },
    (b) => {
      if (b.targets) b.targets[0].work = 'W-2'
    },
  )
})

test('a pre-Library schema-1 review and pre-budget model receipts still open', () => {
  const reply = JSON.stringify({
    available: 8,
    incoming: 0,
    target: 12,
    shortfall: 4,
    note: 'Confirm stock.',
  })
  const c = complete(complete(send(company(local), assign), reply), reply)
  for (const t of c.turns) delete t.hold
  const review = c.files[2]
  review.body = review.body.replace('Target supplied for this assignment.\n', '')
  review.digest = digest(review.body)
  assert.equal(restore(c).files[2].body, review.body)
  reject(
    c,
    (b) => (b.turns[1].response = JSON.stringify({ available: 14 })),
    (b) => {
      b.files[2].body = `Unrelated\n${review.body}`
      b.files[2].digest = digest(b.files[2].body)
    },
  )
})

test('tampering with IDs, provenance, verified bytes, decisions or totals fails before persistence', () => {
  const c = complete(complete(send(company(), assign)))
  reject(
    c,
    (b) => b.events[1].seq++,
    (b) => (b.events[0].request = b.events[1].request),
    (b) => (b.zone = 'Invalid/Zone'),
    (b) => b.released.push('C01'),
    (b) => b.employees.push({ ...b.employees[0], archived: true, id: 'E-04' }),
    (b) => (b.jobs[0].owner = b.jobs[0].reviewer),
    (b) => (b.jobs[0].reviewer = 'unknown'),
    (b) => b.jobs.push({ ...b.jobs[0], id: 'W-2' }),
    (b) => (b.jobs[0].workflow = 3),
    (b) => (b.files[0].name = '../inventory.csv'),
    (b) => b.files.push(b.files[0]),
    (b) => (b.files[0].body = 'changed'),
    (b) => (b.files[1].author = pair.reviewer),
    (b) => (b.files[1].work = 'W-2'),
    (b) => (b.jobs[0].result = undefined),
    (b) => (b.jobs[0].result = 'F-2'),
    (b) => (b.turns[1].lease = b.turns[0].lease),
    (b) => (b.turns[0].employee = pair.reviewer),
    (b) => b.turns.pop(),
    (b) => (b.jobs[0].lease = 'unbacked'),
    (b) => (b.spent = 4800),
    (b) => {
      b.files[1].body += '0'
      b.files[1].digest = digest(b.files[1].body)
    },
    (b) => {
      b.files[2].body = 'Approved.'
      b.files[2].digest = digest(b.files[2].body)
    },
  )
})

test('writing revisions retain exact draft, feedback, bounded responses and decisions', () => {
  const start = send(company(local), {
    ...pair,
    type: 'write',
    title: 'Shift',
    brief: 'Invite the team on Friday.',
  })
  const first = complete(start, 'Please join us on Friday.')
  const correction = complete(
    first,
    JSON.stringify({ decision: 'revise', reason: 'Mention the team explicitly.' }),
  )
  const second = complete(correction, 'Team, please join us on Friday.')
  const c = complete(
    second,
    JSON.stringify({ decision: 'accept', reason: 'Friday is correct and the team is named.' }),
  )
  for (const state of [start, first, correction, second, c])
    assert.deepEqual(restore(state).files, state.files)
  reject(
    c,
    (b) => (b.jobs[0].firstDraft = b.jobs[0].report),
    (b) => (b.jobs[0].feedback = undefined),
    (b) => (b.turns[0].response = 'Different words.'),
    (b) => (b.turns[1].output = undefined),
    (b) => (b.jobs[0].stage = 'blocked'),
    (b) => (b.turns[0].hold = { tokens: 2, protected: 1, at }),
    (b) => {
      b.files[2].body += '\nChanged'
      b.files[2].digest = digest(b.files[2].body)
    },
  )
})

test('running work and questions are fenced, pending charges retained, orphan attempts rejected', () => {
  let c = send(company(local), assign)
  c = send(c, { type: 'background', value: true })
  c = send(c, { type: 'claim', id: 'W-1', lease: 'job' })
  c = send(c, { type: 'ask', body: 'Ready?', recipient: pair.reviewer })
  c = send(c, { type: 'answer', id: 'M-1', lease: 'chat' })
  const copy = restore(c)
  assert.equal(nextQuestion(copy), undefined)
  assert.equal(ready(copy, at), undefined)
  assert.deepEqual(
    copy.turns.map((t) => t.status),
    ['unknown', 'unknown'],
  )
  assert.equal(copy.memos[0].state, 'canceled')
  assert.equal(copy.jobs[0].lease, undefined)
  assert.deepEqual(copy.turns[0].hold, c.turns[0].hold)
  assert.deepEqual(copy.models, [])
  assert.equal(copy.background, false)
  assert.equal(c.turns[0].status, 'running')
  assert.throws(() => send(copy, { type: 'finish', lease: 'job' }))
  reject(
    c,
    (b) => (b.jobs[0].lease = 'chat'),
    (b) => (b.turns[1].work = 'M-2'),
    (b) => (b.memos[0].recipient = pair.owner),
    (b) => (b.memos[0].state = 'waiting'),
    (b) => (b.turns[0].employee = pair.reviewer),
  )
  c = send(c, { type: 'finish', lease: 'chat', output: 'Waiting.', inputTokens: 20, outputTokens: 3 })
  assert.equal(restore(c).memos[1].replyTo, 'M-1')
  reject(
    c,
    (b) => (b.memos[1].replyTo = 'M-2'),
    (b) => (b.memos[1].author = pair.owner),
    (b) => b.memos.pop(),
  )
})

test('a malicious restore cannot create a partial SQLite company or overwrite a live company', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'office-import-'))
  const source = randomUUID(),
    target = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true })
  })
  const c = store.apply({ company: source, command: create, expected: 0, request: randomUUID() }).snapshot
  const envelope = {
    company: target,
    command: { type: 'restore' as const, snapshot: c },
    expected: 0,
    request: randomUUID(),
  }
  assert.throws(() => store.apply({ ...envelope, company: source, expected: 1 }))
  assert.throws(() =>
    store.apply({ ...envelope, command: { type: 'restore', snapshot: { ...c, zone: 'No/SuchZone' } } }),
  )
  assert.equal(store.list().length, 1)
  store.apply(envelope)
  store.close()
  store = new Store(root)
  assert.equal(store.apply(envelope).replay, true)
  assert.equal(store.get(target).reviewOnly, true)
  assert.equal(store.get(source).reviewOnly, false)
  assert.equal(store.get(source).revision, 1)
})

test('authenticated files round-trip, reject wrong keys, damaged bytes and embedded credentials', async () => {
  const c = complete(complete(send(company(), assign)))
  const password = randomUUID()
  const blob = await backup(c, password)
  assert.deepEqual(await unlock(blob, password), validateSnapshot(JSON.parse(JSON.stringify(c))))
  await assert.rejects(unlock(blob, randomUUID()))
  const data = new Uint8Array(await blob.arrayBuffer())
  data[data.length - 1] ^= 1
  await assert.rejects(unlock(new Blob([data]), password))
  await assert.rejects(unlock(blob.slice(0, 52), password))
  const secret = send(c, { type: 'memo', kind: 'board', body: '-----BEGIN PRIVATE KEY-----' })
  await assert.rejects(backup(secret, password), /credential/i)
})
