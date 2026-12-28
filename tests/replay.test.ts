import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { checklist } from '../src/core/checklist'
import { digest, sample } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import { transact } from '../src/core/transaction'
import { type Command, type Envelope, EnvelopeSchema } from '../src/core/types'
import { Store } from '../src/runner/store'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'ao-replay-'))
  const id = randomUUID()
  let store = new Store(root)
  function edit(fn: (db: DatabaseSync) => void, company = id) {
    const db = new DatabaseSync(join(root, `${company}.sqlite`))
    try {
      fn(db)
    } finally {
      db.close()
    }
  }
  return {
    id,
    root,
    edit,
    get store() {
      return store
    },
    reopen(change?: () => void) {
      store.close()
      change?.()
      store = new Store(root)
    },
    [Symbol.dispose]() {
      store.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}
function request(company: string, expected: number, command: Command, key: string = randomUUID()): Envelope {
  return { company, expected, command, request: key }
}
const create = { type: 'create', name: 'Depot', owner: 'John', positions: 16, zone: 'UTC' } as const
const hire = { type: 'hire', people: analysts } as const
const approve = { type: 'decide', decision: 'approve', id: 'W-42' } as const

test('T58 · veto replay survives restart and unrelated changes, remains local to a company', () => {
  using f = fixture()
  const other = randomUUID()
  const veto = request(f.id, 1, { type: 'veto', id: 'W-42', reason: 'Duplicate order.' })
  for (const id of [f.id, other]) f.store.apply(request(id, 0, { type: 'example' }))
  const saved = f.store.apply(veto)
  f.store.apply(request(f.id, 2, { type: 'rename', name: 'John' }))
  f.reopen()
  const result = f.store.apply({ ...veto, command: { reason: 'Duplicate order.', id: 'W-42', type: 'veto' } })
  assert(result.replay)
  assert.deepEqual(result.receipt, saved.receipt)
  assert.equal(result.snapshot.revision, 3)
  assert.equal(result.snapshot.jobs[0].stage, 'vetoed')
  assert.equal(f.store.get(other).jobs[0].stage, 'approval')
  assert.throws(() => f.store.apply({ ...veto, expected: 3 }))
  assert.throws(() => f.store.apply({ ...veto, command: approve }))
  assert.throws(() => transact(f.store.get(other), saved.receipt, veto, 0))
  const second = f.store.apply({ ...veto, company: other })
  assert(!second.replay)
  assert.notEqual(saved.receipt.binding, second.receipt.binding)
  assert.deepEqual(f.store.apply(veto).receipt, saved.receipt)
})

test('T58 · decision replays require the same active person and role, emergency controls survive handoff', () => {
  using f = fixture()
  f.store.apply(request(f.id, 0, { type: 'example' }))
  const decision = request(f.id, 1, approve)
  const first = f.store.apply(decision)
  for (const field of [{ reviewOnly: true }, { id: randomUUID() }]) {
    assert.throws(() => transact({ ...first.snapshot, ...field }, first.receipt, decision, 0))
  }
  for (const change of [
    { id: 'E-999' },
    { roles: ['Designer'] },
    { paused: true },
    { archived: true },
    { revision: 3 },
  ]) {
    const copy = structuredClone(first.snapshot)
    Object.assign(copy.employees[0], change)
    assert.throws(() => transact(copy, first.receipt, decision, 0))
  }
  const stop = request(f.id, 2, { type: 'pause', value: true })
  const receipt = f.store.apply(stop).receipt
  const transfer = request(f.id, 3, { type: 'transfer', id: 'E-17', swap: true })
  f.store.apply(transfer)
  f.reopen()
  assert.throws(() => f.store.apply(decision), /cannot be replayed/)
  assert.deepEqual(f.store.apply(stop).receipt, receipt)
  assert(f.store.apply(transfer).replay)
  assert.equal(f.store.get(f.id).spent, 4800)
  f.store.apply(request(f.id, 4, { type: 'transfer', id: 'E-01', swap: true }))
  assert.throws(() => f.store.apply(decision), /cannot be replayed/)
  assert.equal(f.store.get(f.id).revision, 5)
})

test('unscoped receipts cannot authorize replay and a restored copy cannot mutate the original', () => {
  using f = fixture()
  const key = request(f.id, 0, create)
  const { snapshot } = f.store.apply(key)
  const copy = request(randomUUID(), 0, { type: 'restore', snapshot })
  f.store.apply(copy)
  f.reopen(() => f.edit((db) => db.prepare('UPDATE receipts SET binding=?').run(digest(JSON.stringify(key)))))
  assert.deepEqual(f.store.issues(), [])
  assert.throws(() => f.store.apply(key), /cannot be replayed/)
  assert(f.store.apply(copy).replay)
  assert.throws(() => f.store.apply(request(copy.company, 2, { type: 'rename', name: 'Read only' })))
  assert.equal(f.store.get(f.id).name, create.name)
})

test('T58 · malformed evidence cannot strand a receipt after restart or consume the request ID', () => {
  using f = fixture()
  const prior = f.store.apply(request(f.id, 0, { ...create, people: analysts })).snapshot
  const assign = { type: 'assign', owner: 'E-101', reviewer: 'E-102', title: 'Boxes' } as const
  const bad = EnvelopeSchema.parse(request(f.id, 1, { ...assign, csv: sample.replace(',,', ',\ud83d,') }))
  assert.throws(() => f.store.apply(bad), /Unicode/)
  assert.equal(f.store.replay(bad), undefined)
  assert.deepEqual(f.store.get(f.id), prior)

  const csv = sample.replace(',,', ',📦,')
  const corrected = request(f.id, 1, { ...assign, csv }, bad.request)
  const saved = f.store.apply(corrected)
  assert(!saved.replay)
  f.reopen()
  assert.deepEqual(f.store.issues(), [])
  assert.deepEqual(f.store.replay(corrected)?.receipt, saved.receipt)
  assert.throws(() => f.store.apply(bad), /cannot be replayed/)
  assert.equal(f.store.get(f.id).files[0].body, csv)
  assert.equal(f.store.get(f.id).jobs.length, 1)

  const snapshot = structuredClone(saved.snapshot)
  snapshot.files[0].body = csv.replace('📦', '\ud83d')
  snapshot.files[0].digest = digest(snapshot.files[0].body)
  const entries = readdirSync(f.root)
  for (const command of [
    { type: 'restore', snapshot },
    { type: 'importCompany', snapshot, files: {} },
  ] as const) {
    assert.throws(() => f.store.apply(request(randomUUID(), 0, command)), /Unicode/)
    assert.deepEqual(readdirSync(f.root), entries)
  }
})

test('T58 · malformed worker evidence preserves both billed usage and the original assignment receipt', () => {
  using f = fixture()
  const model = `fixture@${'1'.repeat(64)}`
  const people = analysts.map((e) => ({ ...e, model }))
  f.store.apply(request(f.id, 0, { ...create, model, people }))
  const write = request(f.id, 1, {
    type: 'write',
    owner: 'E-101',
    reviewer: 'E-102',
    title: 'Boxes',
    brief: 'Summarize the stock count.',
  })
  const saved = f.store.apply(write)
  const lease = randomUUID()
  f.store.step(f.id, { type: 'claim', id: 'W-1', lease })
  f.store.step(f.id, { type: 'finish', lease, inputTokens: 90, outputTokens: 23, output: 'Boxes \ud83d' })
  f.reopen()
  assert.deepEqual(f.store.issues(), [])
  assert.deepEqual(f.store.replay(write)?.receipt, saved.receipt)
  const c = f.store.get(f.id)
  assert.equal(c.files.length, 1)
  assert.equal(c.jobs[0].stage, 'blocked')
  assert.match(c.jobs[0].reason, /Unicode/)
  assert.deepEqual(
    c.turns.map((t) => [t.status, t.input, t.output]),
    [['failed', 90, 23]],
  )
})

test('startup isolates unreadable, incompatible, inconsistent and locked stores without overwriting them', () => {
  using f = fixture()
  const bad = randomUUID(),
    future = randomUUID(),
    wrong = randomUUID(),
    gap = randomUUID()
  f.store.apply(request(f.id, 0, create))
  for (const id of [future, wrong, gap]) f.store.apply(request(id, 0, { type: 'example' }))
  const bytes = Buffer.from('not a database')
  const path = join(f.root, `${bad}.sqlite`)
  f.reopen(() => {
    writeFileSync(path, bytes)
    f.edit((db) => db.exec('PRAGMA user_version=99'), future)
    f.edit((db) => db.exec("UPDATE evidence SET body='private corruption detail'"), wrong)
    f.edit((db) => db.exec('DELETE FROM events'), gap)
  })
  assert.deepEqual(
    f.store.list().map((c) => c.id),
    [f.id],
  )
  const issues = f.store.issues()
  assert.equal(issues.length, 4)
  assert.match(issues.find((i) => i.id === future)?.message ?? '', /Update/)
  assert(!JSON.stringify(issues).includes('private corruption'))
  for (const id of [bad, future, wrong, gap]) {
    assert.throws(() => f.store.apply(request(id, 0, create)))
    assert.throws(() => f.store.get(id))
  }
  assert.deepEqual(readFileSync(path), bytes)
  const second = new Store(f.root)
  try {
    assert.match(second.issues().find((i) => i.id === f.id)?.message ?? '', /locked/)
    assert.throws(() => second.apply(request(f.id, 0, create)))
  } finally {
    second.close()
  }
  f.store.apply(request(f.id, 1, hire))
  f.reopen()
  assert.equal(f.store.get(f.id).revision, 2)
})

test('SQLite write failure rolls back event, evidence, receipt and snapshot. The same request can retry.', () => {
  using f = fixture()
  f.store.apply(request(f.id, 0, create))
  const prior = f.store.apply(request(f.id, 1, hire)).snapshot
  const work = request(f.id, 2, {
    type: 'assign',
    owner: 'E-101',
    reviewer: 'E-102',
    title: 'Boxes',
    csv: sample,
  })
  f.reopen(() =>
    f.edit((db) =>
      db.exec("CREATE TRIGGER fail BEFORE INSERT ON state BEGIN SELECT RAISE(ABORT,'write failed'); END"),
    ),
  )
  assert.throws(() => f.store.apply(work), /write failed/)
  assert.deepEqual(f.store.get(f.id), prior)
  f.reopen(() =>
    f.edit((db) => {
      for (const [table, n] of [
        ['events', 2],
        ['receipts', 2],
        ['evidence', 0],
      ] as const) {
        assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, n)
      }
      db.exec('DROP TRIGGER fail')
    }),
  )
  assert.deepEqual(f.store.get(f.id), prior)
  assert(!f.store.apply(work).replay)
  f.reopen()
  assert(f.store.apply(work).replay)
  assert.equal(f.store.get(f.id).jobs.length, 1)
})

test('T20 · a My work journal survives nested field reordering but rejects changed message evidence', () => {
  for (const change of ['event', 'reply', 'duplicate']) {
    using f = fixture()
    const c = f.store.apply(request(f.id, 0, { type: 'example' })).snapshot
    const key = checklist(c)[0].key
    const respond = request(f.id, 1, {
      type: 'checklist',
      action: 'respond',
      key,
      body: 'Ask the supplier for dates.',
      attachment: { name: 'note.txt', text: 'Before Friday.' },
    })
    const saved = f.store.apply(respond)
    // The historical writer emits hash before memo. The schema reads memo
    // first. Both sequences occur after a company has been transferred.
    f.reopen()
    assert.deepEqual(f.store.issues(), [])
    assert.deepEqual(f.store.replay(respond)?.receipt, saved.receipt)
    f.store.apply(request(f.id, 2, { type: 'checklist', action: 'complete', key }))
    f.reopen()
    assert(checklist(f.store.get(f.id))[0].done)
    f.reopen(() =>
      f.edit((db) => {
        if (change === 'event')
          db.exec("UPDATE events SET body=json_set(body,'$.checklist.memo','M-91') WHERE seq=2")
        else if (change === 'reply')
          db.exec(
            "UPDATE state SET snapshot=json_set(snapshot,'$.memos[0].attachment.text','After Friday.') WHERE k=1",
          )
        else db.exec(`UPDATE events SET body=replace(body, '"seq":2,', '"seq":1,"seq":2,') WHERE seq=2`)
      }),
    )
    assert.equal(f.store.issues().length, 1, change)
    assert.throws(() => f.store.get(f.id))
  }
})
