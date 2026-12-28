import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openZip, saveZip } from '../src/browser/backup'
import { checklist } from '../src/core/checklist'
import { commit } from '../src/core/company'
import { contactFor, humanAnswer } from '../src/core/consult'
import { validateSnapshot } from '../src/core/restore'
import { schedules } from '../src/core/schedule'
import { analysts, offline } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { ready } from '../src/core/work'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const due = Date.parse('2026-12-02T09:00:00Z')
const model = `shift:1b@${'a'.repeat(64)}`
const task = { owner: 'E-101', brief: 'Prepare a packing note.' }
const role = (...roles: string[]): Command => ({
  type: 'edit',
  id: 'E-01',
  ...analysts[0],
  name: 'Owner',
  roles,
  model: offline,
})
const claim = { type: 'claim', id: 'W-1', lease: 'next' } as const
const retry = { type: 'retryTask', id: 'W-1' } as const
const connect = { type: 'bind', model, enabled: true } as const

function send(c: Company, x: Parameters<typeof commit>[2], at = due) {
  return commit(c, c.id, x, at, randomUUID())
}

function waiting(kind: 'schedule' | 'manual' | 'event' | 'employee' = 'schedule') {
  let c = commit(
    undefined,
    randomUUID(),
    {
      type: 'create',
      name: 'Harbor',
      owner: 'Owner',
      model,
      positions: 16,
      zone: 'UTC',
      people: analysts.map((e) => ({ ...e, model })),
    },
    due - 1000,
    randomUUID(),
  )
  c = send(c, role('CEO', 'Designer'), due - 1000)
  const usage = { inputTokens: 44, outputTokens: 12 }
  if (kind === 'schedule') {
    c = send(
      c,
      {
        type: 'scheduleTask',
        ...task,
        profile: 1,
        next: due,
        calendar: { zone: 'UTC', time: '09:00', cadence: 'daily' },
      },
      due - 1000,
    )
    const [{ id, version }] = schedules(c)
    c = send(c, { type: 'dueTask', id, version })
  } else if (kind === 'manual') c = send(c, { type: 'task', ...task })
  else if (kind === 'event') {
    c = send(c, {
      type: 'ingest',
      config: {
        company: c.id,
        source: 'desk',
        publicKey: 'fixture',
        duties: [{ ...task, id: 'prepare', profile: 1, topic: 'received' }],
      },
      payload: { id: 'slip-1', topic: 'received', text: 'Shipment' },
    })
  } else {
    c = send(c, { type: 'ask', recipient: task.owner, body: 'Check this shipment.' })
    c = send(c, { type: 'answer', id: 'M-1', lease: 'delegate' })
    c = send(c, { type: 'finish', lease: 'delegate', output: `Yes.\n@task self ${task.brief}`, ...usage })
  }
  c = send(c, { ...claim, lease: 'save' })
  c = send(c, { type: 'finish', lease: 'save', output: '@tools/save packing.md\nCrate 704', ...usage })
  c = send(c, { ...claim, lease: 'ask' })
  const output = '@tools/ask "Designer" Which color?'
  const contact = contactFor(c, task.owner, output)
  assert.equal(contact?.route, 'human')
  return validateSnapshot(send(c, { type: 'finish', lease: 'ask', output, contact, ...usage }))
}

function imported(c: Company) {
  const copy = commit(
    undefined,
    randomUUID(),
    { type: 'importCompany', snapshot: c, files: {} },
    due,
    randomUUID(),
  )
  return send(send(validateSnapshot(copy), connect), { type: 'play' })
}

test('T10 · a copied morning question can be answered offline but only Retry releases the saved work', async (t) => {
  t.mock.method(Date, 'now', () => due + 5000)
  const root = mkdtempSync(join(tmpdir(), 'office-morning-'))
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const restart = () => {
    store.close()
    store = new Store(root)
  }
  const source = waiting()
  const key = randomUUID()
  const bundle = await openZip(await saveZip(source, key, {}), key)
  const company = randomUUID()
  const apply = (command: Command) =>
    store.apply({ company, expected: store.list()[0]?.revision ?? 0, command, request: randomUUID() }).snapshot
  apply({ type: 'importCompany', ...bundle })
  restart()
  const [row] = checklist(store.get(company))
  assert.deepEqual(row, checklist(source)[0])
  const answer = { type: 'checklist', key: row.key, action: 'respond', body: 'Use green.' } as const
  apply(answer)
  assert.throws(() => apply(answer))
  apply(connect)
  apply({ type: 'play' })
  restart()
  const copy = validateSnapshot(store.get(company))
  assert.equal(copy.jobs[0].stage, 'blocked')
  assert.match(copy.jobs[0].reason, /imported scheduled task/)
  assert.equal(ready(copy), undefined)
  assert.throws(() => store.step(company, claim))
  assert(schedules(copy)[0].paused)
  assert.equal(ready(send(source, answer))?.id, 'W-1')
  const resumed = apply(retry)
  assert.equal(ready(resumed)?.id, 'W-1')
  assert.deepEqual(resumed.files, source.files)
  assert.deepEqual(resumed.turns, source.turns)
  const prompt = taskContext(store, resumed, resumed.jobs[0], 5952).input
  assert.match(prompt, /Use green/)
  assert.match(prompt, /packing.md/)
  const claimed = store.step(company, claim)
  const output = '@tools/ask "Designer" Which size?'
  const contact = contactFor(claimed, task.owner, output)
  const later = store.step(company, {
    type: 'finish',
    lease: claim.lease,
    output,
    contact,
    inputTokens: 55,
    outputTokens: 10,
  })
  const continued = apply({ ...answer, key: checklist(later)[0].key, body: 'Medium.' })
  assert.equal(ready(validateSnapshot(continued))?.id, 'W-1')
})

test('T11 · canceling, skipping or reassigning a copied question cannot run the original occurrence', () => {
  const c = imported(waiting())
  const key = checklist(c)[0].key
  assert.throws(() => send(c, retry))
  const commands: Command[] = [
    role('CEO'),
    { type: 'pause', id: 'E-01', value: true },
    { type: 'reassign', id: 'W-1', owner: 'E-102' },
    { type: 'checklist', action: 'complete', key },
    { type: 'checklist', action: 'remove', key },
  ]
  for (const command of commands) {
    const stopped = validateSnapshot(send(c, command))
    assert(!stopped.jobs[0].consult)
    assert.equal(stopped.jobs[0].stage, 'blocked')
    assert.throws(() => send(stopped, claim))
    assert.equal(ready(send(stopped, retry))?.id, 'W-1')
  }
  const vetoed = validateSnapshot(send(c, { type: 'veto', id: 'W-1', reason: 'Already handled.' }))
  assert.equal(vetoed.jobs[0].stage, 'vetoed')
  assert.throws(() => send(vetoed, retry))
})

test('Only automatic assignments require review after answering an imported question', () => {
  for (const kind of ['manual', 'employee', 'event'] as const) {
    const copy = imported(waiting(kind))
    const key = checklist(copy)[0].key
    const answered = validateSnapshot(
      send(copy, { type: 'checklist', key, action: 'respond', body: 'Use green.' }),
    )
    const question = answered.turns.at(-1)
    assert(question)
    assert.match(humanAnswer(answered, question) ?? '', /Use green/)
    assert.equal(answered.jobs[0].stage, kind === 'manual' ? 'prepare' : 'blocked')
    assert.equal(ready(answered)?.id, kind === 'manual' ? 'W-1' : undefined)
  }
})
