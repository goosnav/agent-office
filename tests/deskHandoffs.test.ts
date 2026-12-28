import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { ready } from '../src/core/work'
import { Store } from '../src/runner/store'

const lead = 'E-101'
const first = 'E-102'
const second = 'E-103'
const model = `test@${'a'.repeat(64)}`
function office(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-handoffs-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const snapshot = () => store.get(company)
  const send = (command: Command) =>
    store.apply({
      command,
      company,
      expected: command.type === 'create' ? 0 : snapshot().revision,
      request: randomUUID(),
    }).snapshot
  send({
    type: 'create',
    name: 'Studio',
    positions: 16,
    owner: 'Lee',
    zone: 'UTC',
    model,
    people: [
      { ...analysts[0], rank: 'manager', model },
      { ...analysts[1], rank: 'specialist', model },
      { ...analysts[1], rank: 'operator', name: 'Ash', model },
    ],
  })
  for (const id of [first, second]) send({ type: 'supervision', id, manager: lead, staffing: false })
  const claim = (id: string) => {
    const lease = randomUUID()
    store.step(company, { type: id.startsWith('W-') ? 'claim' : 'answer', id, lease })
    return lease
  }
  const turn = (id: string, output?: string, error?: string) => {
    const lease = claim(id)
    return store.step(company, { type: 'finish', output, error, lease, inputTokens: 60, outputTokens: 20 })
  }
  const path = (id: string, ...parts: string[]) => join(root, 'company-001', 'desks', id, ...parts)
  function notes(id: string, folder = 'company-001') {
    const dir = join(root, folder, 'desks', id, 'messages')
    return readdirSync(dir)
      .filter((s) => s.includes('-handoff-'))
      .sort()
      .map((s) => readFileSync(join(dir, s), 'utf8'))
  }
  function restart() {
    store.close()
    store = new Store(root)
    return snapshot()
  }
  function copy() {
    const id = randomUUID()
    store.apply({
      company: id,
      request: randomUUID(),
      expected: 0,
      command: { type: 'importCompany', snapshot: snapshot(), files: {} },
    })
    for (const command of [
      { type: 'bind', model, enabled: true },
      { type: 'pause', value: false },
    ] as const)
      store.apply({ company: id, request: randomUUID(), expected: store.get(id).revision, command })
    return restart()
  }
  return { send, claim, turn, notes, path, restart, copy }
}

test('A batch links each brief and verified result only on its sender and recipient desks', (t) => {
  const f = office(t)
  f.send({ type: 'task', owner: lead, brief: 'Coordinate the launch.' })
  f.turn(
    'W-1',
    'Original analysis.\n@task E-102 Inspect @library/source.md\n@task E-103 Draft a launch card.',
  )
  const done = f.turn('W-2', 'The private result body.')
  const child = done.jobs[1]
  const sent = f.notes(lead)
  assert.equal(sent.length, 3)
  assert.equal(f.notes(first).length, 2)
  assert.equal(f.notes(second).length, 1)
  assert.match(f.notes(second)[0], /W-3 · Assigned\nFrom E-101 to E-103 · Source W-1/)
  const result = f.notes(first)[1]
  assert(sent.includes(result))
  assert.match(result, /W-2 · Complete\nFrom E-101 to E-102 · Source W-1/)
  assert(result.includes(`Brief ${child.source} · desks/E-101/files/${child.source}-task.txt`))
  assert(result.includes(`Result ${child.report} · desks/E-102/files/${child.report}-result.md`))
  assert.doesNotMatch(sent.join(''), /private result|Original analysis|@library|launch card|differs/)
  assert.deepEqual(readdirSync(f.path(first, 'inbox')), [])
  assert.equal(f.restart().revision, done.revision)
  assert.deepEqual(f.notes(lead), sent)
  assert.equal(f.copy().revision, done.revision)
  for (const id of [lead, first, second]) assert.deepEqual(f.notes(id, 'company-002'), [])
})

test('Blocked and retried work has separate notices and local changes never become evidence', (t) => {
  const f = office(t)
  f.send({ type: 'ask', recipient: lead, body: 'Private owner message.' })
  f.turn('M-1', 'Private answer.\n@task E-102 Review the proofs.')
  const issued = f.notes(lead)[0]
  assert.match(issued, /W-1 · Assigned\nFrom E-101 to E-102 · Source M-1/)
  f.turn('W-1', undefined, 'Provider error at /confidential @library/secret.md')
  const blocked = f.notes(first).find((s) => s.includes(' · Blocked'))
  assert(blocked && f.notes(lead).includes(blocked))
  assert.match(blocked, /No completed result/)
  f.send({ type: 'retryTask', id: 'W-1' })
  const result = f.path(first, 'files', 'F-2-result.md')
  writeFileSync(result, 'Local annotation')
  f.turn('W-1', 'Official answer.')
  const notes = f.notes(first)
  assert.equal(notes.length, 4)
  assert(notes.includes(blocked) && notes.includes(issued))
  assert(notes.some((s) => s.includes('Retry queued')))
  assert(notes.some((s) => s.includes('Result F-2') && s.includes('Desk copy differs')))
  assert.doesNotMatch(notes.join(''), /Private|proofs|confidential|secret|Official|annotation|@/)
  assert.equal(readFileSync(result, 'utf8'), 'Local annotation')
  const dir = f.path(first, 'messages')
  const preserved = join(dir, readdirSync(dir).find((s) => s.endsWith('-complete.txt')) ?? '')
  writeFileSync(preserved, 'Desk note')
  f.restart()
  assert.equal(readFileSync(preserved, 'utf8'), 'Desk note')
  assert.equal(f.notes(first).length, 4)
  assert.deepEqual(f.notes(lead), notes)
})

test('Reassignment, even back to the original recipient, and changed reporting stop further shared notes', (t) => {
  const f = office(t)
  f.send({ type: 'task', owner: lead, brief: 'Organize the release.' })
  f.turn('W-1', 'Plans ready.\n@task E-102 Request the files.\n@task E-103 Verify dimensions.')
  const issued = f.notes(lead)
  f.send({ type: 'reassign', id: 'W-2', owner: second })
  f.send({ type: 'reassign', id: 'W-2', owner: first })
  let state = f.send({ type: 'supervision', id: second, manager: 'E-01', staffing: false })
  for (let i = 0; i < 2; i++) {
    const next = ready(state)
    assert(next)
    state = f.turn(next.id, 'Different team result.')
  }
  f.restart()
  assert.equal(issued.length, 2)
  assert.deepEqual(f.notes(lead), issued)
  for (const id of [first, second]) assert.equal(f.notes(id).length, 1)
})

test('Self-assigned work from a silent mail assessment gets no shared handoff notes', (t) => {
  const f = office(t)
  f.send({
    type: 'mail',
    recipient: first,
    cc: [],
    subject: 'Proofs',
    body: 'Check the cover.',
    reply: false,
    assess: true,
  })
  f.turn('M-2', '@task self Check next edition.')
  f.turn('W-1', 'Cover changed.')
  f.restart()
  for (const id of [first, second, lead]) assert.deepEqual(f.notes(id), [])
})

test('A paused handoff records an interruption once after restart and resume, without another call', (t) => {
  const f = office(t)
  f.send({ type: 'task', owner: lead, brief: 'Prepare a shipment.' })
  f.turn('W-1', 'Start now.\n@task E-102 Check the labels.')
  f.claim('W-2')
  const paused = f.send({ type: 'pause', value: true })
  assert.equal(paused.jobs[1].stage, 'blocked')
  f.restart()
  assert.equal(f.notes(first).length, 1)
  f.send({ type: 'pause', value: false })
  const notes = f.notes(first)
  assert.equal(notes.length, 2)
  assert(notes.some((s) => s.includes(' · Blocked') && /interrupt/i.test(s)))
  assert.deepEqual(f.notes(lead), notes)
  f.send({ type: 'pause', id: lead, value: true })
  f.send({ type: 'pause', id: lead, value: false })
  assert.deepEqual(f.restart().turns, paused.turns)
  assert.deepEqual(f.notes(lead), notes)
  assert.deepEqual(f.notes(first), notes)
})
