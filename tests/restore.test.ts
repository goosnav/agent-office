import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { backup, openZip, saveZip, unlock } from '../src/browser/backup'
import { commit } from '../src/core/company'
import { nextQuestion } from '../src/core/conversation'
import { toolLimit } from '../src/core/task'
import { observations } from '../src/core/guidance'
import { interviews } from '../src/core/interview'
import { digest, sample } from '../src/core/inventory'
import { dispatchDigest } from '../src/core/management'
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
  c = send(c, { ...analysts[1], type: 'edit', id: pair.reviewer, name: 'John' })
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

const task = { type: 'task', owner: pair.owner, brief: 'Compare the two routes.' } as const
function observe(c: Company, output = '@tools/route west') {
  const lease = randomUUID()
  return send(send(c, { type: 'claim', id: 'W-1', lease }), {
    type: 'finish',
    lease,
    inputTokens: 160,
    outputTokens: 24,
    output,
    observation: 'Four stops',
  })
}

test('Task transfers preserve the requester and the sole completed response, including later discussion', () => {
  const open = send(company(local), task)
  assert.equal(restore(open).jobs[0].stage, 'prepare')
  const done = complete(open, '  The west route has fewer stops.  ')
  assert.equal(restore(done).jobs[0].stage, 'complete')
  const long = send(send(open, { type: 'claim', id: 'W-1', lease: 'long' }), {
    type: 'finish',
    lease: 'long',
    output: 'Travel log. '.repeat(1000),
    inputTokens: 473,
    outputTokens: 2048,
  })
  assert.equal(restore(long).files[1].body.length, 11999)
  const asking = send(done, { type: 'ask', recipient: pair.owner, body: 'Which route?' })
  const topic = send(asking, { type: 'answer', id: 'M-1', lease: 'question' })
  assert.equal(restore(topic).memos[0].evidence, done.jobs[0].report)
  reject(
    done,
    (b) => (b.jobs[0].reviewer = pair.reviewer),
    (b) => (b.jobs[0].result = b.jobs[0].report),
    (b) => (b.jobs[0].target = 1),
    (b) => (b.jobs[0].workflow = 1),
    (b) => b.jobs[0].collaborators.push(pair.reviewer),
    (b) => (b.jobs[0].stage = 'review'),
    (b) => (b.files[0].name = 'brief.txt'),
    (b) => (b.files[1].author = pair.reviewer),
    (b) => (b.files[1].name = 'stock.csv'),
    (b) => (b.turns[0].input = 8193),
    (b) => (b.turns[0].output = 2049),
    (b) => (b.turns[0].taskProfile = 999),
    (b) => (b.turns[0].observation = 'New request'),
    (b) => (b.turns[0].response = 'Different answer.'),
    (b) => {
      b.files[1].body = 'Changed'
      b.files[1].digest = digest(b.files[1].body)
    },
  )
})

test('A ZIP preserves observations as data, cancels a running lease and carries no tool permissions', async () => {
  const one = observe(send(company(local), task))
  const two = observe(one, '@"tools/route helper" east')
  const three = observe(two)
  const running = send(three, { type: 'claim', id: 'W-1', lease: 'old' })
  const password = randomUUID()
  const bundle = await openZip(await saveZip(running, password), password)
  const copy = send(undefined, {
    type: 'importCompany',
    ...bundle,
    snapshot: { ...bundle.snapshot, id: 'old' },
  })
  assert.equal(copy.jobs[0].stage, 'blocked')
  assert.equal(copy.paused, true)
  assert.deepEqual(copy.models, [])
  assert.equal(ready(copy), undefined)
  assert.equal(copy.turns.at(-1)?.status, 'unknown')
  assert.equal(copy.turns.filter((t) => t.observation).length, 3)
  assert.throws(() => send(copy, { type: 'finish', lease: 'old', output: 'late answer' }))
  const done = complete(three, 'The west route has four stops.')
  assert.deepEqual(restore(done).files, done.files)
  reject(
    done,
    (b) => (b.turns[0].observation = undefined),
    (b) => (b.turns[0].observation = '\0'),
    (b) => (b.turns[0].response = 'An ordinary answer'),
    (b) => (b.turns[0].status = 'failed'),
    (b) => b.turns.unshift({ ...b.turns[0], lease: 'extra' }),
  )
  reject(complete(complete(send(company(), assign))), (b) => (b.turns[0].observation = 'Unexpected'))
})

test('Task restoration checks the claim count and the tool ceiling independently', () => {
  let c = send(company(local), task)
  for (let i = 0; i < toolLimit; i++) c = observe(c, `@tools/desk files/dispatch.md#${i + 1}`)
  const done = complete(c, 'West route.')
  assert.equal(restore(done).turns.length, toolLimit + 1)
  reject(
    done,
    (b) => {
      b.jobs[0].attempts++
    },
    (b) => {
      b.jobs[0].attempts++
      b.turns.unshift({ ...b.turns[0], lease: 'extra' })
    },
  )
})

test('Reassignment, retries and manager interviews remain valid for an unreviewed task', () => {
  const managed = send(company(local), delegation)
  let c = send(managed, task)
  c = send(c, { type: 'reassign', id: 'W-1', owner: pair.reviewer })
  c = complete(c, 'West has four stops.')
  const waiting = decision(c, 'interview', pair.reviewer)
  assert.equal(waiting.dispatches?.[1].kind, 'interview')
  const closed = answerInterview(send(waiting, interviewTurn))
  assert.equal(interviews(restore(closed))[0].employee, pair.reviewer)
  const blocked = complete(send(company(local), task))
  assert.equal(restore(blocked).jobs[0].stage, 'blocked')
  const retry = send(blocked, { type: 'retryTask', id: 'W-1' })
  assert.equal(restore(complete(retry, 'West.')).jobs[0].stage, 'complete')
  assert.equal(restore(send(retry, { type: 'veto', id: 'W-1', reason: 'Canceled' })).jobs[0].stage, 'vetoed')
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

const counted = (mood: string) =>
  JSON.stringify({ available: 8, incoming: 0, target: 12, shortfall: 4, note: 'Check receipts.', mood })
const note = {
  type: 'followUp',
  employee: pair.owner,
  work: 'W-1',
  source: 'reported',
  observed: at,
  body: 'Retain the warehouse checklist.',
} as const

test('only verified inventory and editor responses can supply the restored task mood', () => {
  const stock = complete(complete(send(company(local), assign), counted('happy')), counted('unknown'))
  assert.deepEqual(
    restore(stock).turns.map((t) => t.mood),
    ['happy', undefined],
  )
  reject(
    stock,
    (b) => (b.turns[0].mood = 'stuck'),
    (b) => (b.turns[1].mood = 'steady'),
    (b) => (b.turns[0].response = counted('frustrated')),
    (b) => (b.turns[0].interrupted = true),
  )
  const writing = send(company(local), {
    ...pair,
    type: 'write',
    title: 'Announcement',
    brief: 'Write an example JSON payload.',
  })
  const draft = complete(writing, '{"mood":"happy"}')
  const edited = complete(
    draft,
    JSON.stringify({ decision: 'accept', reason: 'The JSON is valid.', mood: 'steady' }),
  )
  assert.deepEqual(
    restore(edited).turns.map((t) => t.mood),
    [undefined, 'steady'],
  )
  reject(
    edited,
    (b) => (b.turns[0].mood = 'happy'),
    (b) => (b.turns[1].mood = 'stuck'),
  )
  const rules = complete(send(company(), assign), counted('happy'))
  reject(rules, (b) => (b.turns[0].mood = 'happy'))
  const failed = complete(send(company(local), assign), '{"mood":"stuck"}')
  reject(failed, (b) => (b.turns[0].mood = 'stuck'))
  const pending = send(company(local), { type: 'ask', recipient: pair.owner, body: 'Any update?' })
  const active = send(pending, { type: 'answer', id: 'M-1', lease: 'chat' })
  const replied = send(active, {
    type: 'finish',
    lease: 'chat',
    inputTokens: 18,
    outputTokens: 5,
    output: 'Ready.',
  })
  reject(replied, (b) => {
    b.turns[0].response = counted('happy')
    b.turns[0].mood = 'happy'
  })
  reject(send(active, { type: 'pause', value: true }), (b) => (b.turns[0].mood = 'frustrated'))
})

test('notes bind the original observation, owner and bytes after repair, reassignment and retirement', () => {
  let c = send(company(local), { type: 'hire', people: [{ ...analysts[0], name: 'Marco', model: local }] })
  c = send(complete(send(c, assign), counted('happy')), note, at + 1)
  c = send(c, { type: 'claim', id: 'W-1', lease: 'review' }, at + 2)
  c = send(c, { type: 'interrupt', lease: 'review', reason: 'Provider unavailable.' }, at + 3)
  c = send(
    c,
    { ...note, employee: pair.reviewer, source: 'blocked', observed: at + 3, body: 'Repair provider.' },
    at + 4,
  )
  c = send(c, { type: 'repair', id: 'W-1', csv: sample.replace(',8,', ',9,') }, at + 5)
  c = send(c, { type: 'reassign', id: 'W-1', owner: 'E-103' }, at + 6)
  c = send(c, { type: 'veto', id: 'W-1', reason: 'New count required.' }, at + 7)
  c = send(c, { type: 'retire', id: pair.owner }, at + 8)
  assert.deepEqual(restore(c).followUps, c.followUps)
  for (const patch of [
    { employee: 'E-103' },
    { employee: 'E-01' },
    { work: 'W-2' },
    { author: pair.owner },
    { body: 'Altered.' },
    { body: ' ' },
    { body: 'a'.repeat(401) },
    { observed: at - 1 },
    { observed: at + 2 },
    { source: 'blocked' as const },
  ])
    reject(c, (b) => {
      if (b.followUps) Object.assign(b.followUps[0], patch)
    })
  reject(
    c,
    (b) => b.followUps?.pop(),
    (b) => delete b.followUps,
    (b) => {
      const e = b.events.find((e) => e.followUp)
      if (e) delete e.followUp
    },
    (b) => {
      const event = b.events.find((e) => e.followUp)
      assert(event && b.followUps)
      b.events.push({ ...event, request: randomUUID(), seq: ++b.revision })
      b.followUps.push(b.followUps[0])
    },
    (b) => {
      const event = b.events.find((e) => e.followUp)
      assert(event?.followUp && b.followUps)
      event.followUp.observed = b.followUps[0].observed = at + 1
    },
  )
})

test('a blocked assignment with no model turn can keep its note after the input is corrected', () => {
  const task = send(company(), { ...assign, csv: 'invalid' })
  const blocked = send(task, { type: 'claim', id: 'W-1', lease: 'bad' }, at + 1)
  const saved = send(blocked, { ...note, source: 'blocked', observed: at + 1, body: 'Update CSV.' }, at + 2)
  const fixed = send(saved, { type: 'repair', id: 'W-1', csv: sample }, at + 3)
  assert.equal(fixed.turns.length, 0)
  assert.deepEqual(restore(fixed).followUps, saved.followUps)
  reject(fixed, (b) => {
    const e = b.events.find((e) => e.followUp)
    assert(e?.followUp && b.followUps)
    e.followUp.observed = b.followUps[0].observed = at - 1
  })
})

const delegation = {
  type: 'management',
  manager: pair.owner,
  objective: 'Improve our internal reporting.',
  enabled: true,
} as const
function managed() {
  const team = send(company(local), delegation)
  return complete(complete(send(team, assign), counted('happy')), counted('frustrated'))
}
function decision(c: Company, action: string, recipient = '', observation?: string) {
  const next = send(c, { type: 'dispatch', id: 'D-1', lease: 'lead' })
  return send(next, {
    type: 'finish',
    lease: 'lead',
    inputTokens: 325,
    outputTokens: 42,
    output: JSON.stringify({
      action,
      recipient,
      observation,
      body: 'Compare the receiving log with the count.',
    }),
  })
}
test('review copies fence waiting and active manager work without releasing token holds', () => {
  const waiting = managed()
  assert.equal(waiting.dispatches?.[0].state, 'waiting')
  assert.equal(restore(waiting).dispatches?.[0].state, 'canceled')
  const active = send(waiting, { type: 'dispatch', id: 'D-1', lease: 'mgr' })
  const held = active.turns.at(-1)?.hold
  assert.equal(held?.tokens, 8704)
  const copy = restore(active)
  assert.equal(copy.dispatches?.[0].state, 'canceled')
  assert.equal(copy.dispatches?.[0].lease, undefined)
  assert.equal(copy.turns.at(-1)?.status, 'unknown')
  assert.deepEqual(copy.turns.at(-1)?.hold, held)
  assert.deepEqual(restore(copy).management, active.management)
  assert.throws(() => send(copy, { type: 'retryDispatch', id: 'D-1' }))
  reject(
    active,
    (b) => delete b.dispatches,
    (b) => delete b.management,
    (b) => {
      if (b.dispatches) b.dispatches[0].lease = 'other'
    },
    (b) => {
      b.turns[2].hold = undefined
    },
    (b) => (b.turns[2].employee = pair.reviewer),
  )
})
test('delegated analysis keeps its parent, evidence, recipient and independently metered response', () => {
  const delegated = decision(managed(), 'delegate', pair.reviewer)
  assert.equal(delegated.dispatches?.[1].parent, 'D-1')
  const active = send(delegated, { type: 'dispatch', id: 'D-2', lease: 'child' })
  assert.equal(restore(active).dispatches?.[1].state, 'canceled')
  const closed = send(active, {
    type: 'finish',
    lease: 'child',
    inputTokens: 240,
    outputTokens: 28,
    output: 'The receiving log mentions a second delivery. Please request an updated count.',
  })
  assert.equal(closed.dispatches?.[1].state, 'complete')
  const historical = send(closed, { ...delegation, enabled: false })
  assert.deepEqual(restore(historical).dispatches, closed.dispatches)
  reject(
    historical,
    (b) => b.dispatches?.pop(),
    (b) => b.turns.pop(),
    (b) => {
      if (b.management) b.management[0].objective = 'Different instructions.'
    },
    (b) => {
      if (b.management) b.management[0].author = pair.reviewer
    },
    (b) => {
      if (b.dispatches) b.dispatches[0].id = 'D-2'
    },
    (b) => {
      if (b.dispatches) b.dispatches[0].action = 'hold'
    },
    (b) => {
      if (b.dispatches) b.dispatches[0].recipient = pair.owner
    },
    (b) => {
      if (b.dispatches) b.dispatches[0].evidence.reverse()
    },
    (b) => {
      if (b.dispatches) b.dispatches[1].parent = 'D-2'
    },
    (b) => {
      if (b.dispatches) b.dispatches[1].body = 'Altered answer.'
    },
    (b) => {
      if (b.dispatches) b.dispatches[1].recipient = 'E-01'
    },
    (b) => (b.turns[2].mood = 'stuck'),
    (b) => (b.turns[3].mood = 'steady'),
    (b) => (b.turns[3].output = 513),
    (b) => (b.turns[3].work = 'D-7'),
  )
})
const answer = JSON.stringify({
  body: '  Checking shipments was difficult. The reviewer helped me find a duplicate.  ',
  report: 'I can check quantities independently. I would like an example of the new supplier format.',
})
function answerInterview(c: Company, output = answer) {
  return send(c, { type: 'finish', lease: 'participant', inputTokens: 200, outputTokens: 85, output })
}
const interviewTurn = { type: 'dispatch', id: 'D-2', lease: 'participant' } as const
test('an interview retains one verified answer and cannot become an analysis or a task mood', () => {
  const waiting = decision(managed(), 'interview', pair.reviewer)
  assert.equal(waiting.dispatches?.[1].kind, 'interview')
  assert.equal(restore(waiting).dispatches?.[1].state, 'canceled')
  const active = send(waiting, interviewTurn)
  const stopped = restore(active)
  assert.equal(stopped.turns.at(-1)?.status, 'unknown')
  assert.equal(stopped.dispatches?.[1].state, 'canceled')
  assert.deepEqual(interviews(restore(stopped)), [])
  const failed = restore(answerInterview(active, '{"body":"  "}'))
  assert.equal(failed.dispatches?.[1].state, 'failed')
  assert.deepEqual(interviews(failed), [])
  reject(failed, (b) => (b.turns[3].response = answer))

  const closed = send(answerInterview(active), { ...delegation, enabled: false })
  const copy = restore(closed)
  assert.equal(copy.dispatches?.length, 2)
  assert.equal(copy.turns.length, 4)
  assert.equal(copy.turns[3].response, answer)
  assert.equal(copy.turns[3].mood, undefined)
  const [report] = interviews(copy, pair.reviewer)
  assert.equal(report.answer.body, JSON.parse(answer).body.trim())
  assert.equal(report.answer.report, JSON.parse(answer).report)
  assert.equal(report.work, 'W-1')
  assert.equal(report.manager, pair.owner)
  assert.equal(report.question, copy.dispatches?.[0].body)
  assert.deepEqual(interviews(copy, pair.owner), [])

  reject(
    closed,
    (b) => b.dispatches?.pop(),
    (b) => {
      if (b.dispatches) b.dispatches[0].participants = [pair.reviewer]
    },
    (b) => {
      if (b.dispatches) b.dispatches[1].body = 'Another response.'
    },
    (b) => {
      if (b.dispatches) b.dispatches[1].recipient = 'E-01'
    },
    (b) => {
      if (b.dispatches) b.dispatches[1].action = 'interview'
    },
    (b) => {
      const d = b.dispatches?.[1]
      assert(d)
      d.kind = 'analysis'
      delete d.participants
      d.digest = dispatchDigest(b, d)
      b.turns[3].response = d.body
    },
    (b) => (b.turns[3].mood = 'happy'),
    (b) => (b.turns[3].response = 'not JSON'),
    (b) => (b.turns[3].response = '{"body":"  "}'),
    ...[
      undefined,
      [pair.owner],
      [pair.owner, pair.reviewer, pair.reviewer],
      ['E-01', pair.reviewer],
      ['E-700', pair.reviewer],
    ].map((participants) => (b: Company) => {
      const d = b.dispatches?.[1]
      assert(d)
      d.participants = participants
      d.digest = dispatchDigest(b, d)
    }),
  )
})

test('a reassigned job keeps the original respondent and never attributes the answer to the successor', () => {
  const staff = send(company(local), {
    type: 'hire',
    people: [{ ...analysts[0], name: 'Kai', model: local }],
  })
  const team = send(staff, { ...delegation, manager: pair.reviewer })
  const job = send(team, { ...assign, csv: 'Missing count.' })
  const blocked = send(job, { type: 'claim', id: 'W-1', lease: 'invalid' })
  const active = send(
    decision(blocked, 'interview', pair.owner, 'The stock count is missing.'),
    interviewTurn,
  )
  const closed = answerInterview(active, '{"body":"The count is missing."}')
  const changed = send(closed, { type: 'reassign', id: 'W-1', owner: 'E-103' }, at + 2)
  const copy = restore(changed)
  const [original] = interviews(copy, pair.owner)
  assert.equal(original.answer.body, 'The count is missing.')
  assert.equal(original.answer.report, undefined)
  assert.deepEqual(interviews(copy, 'E-103'), [])
  assert.equal(observations(copy, pair.owner)[0].body, 'The stock count is missing.')
  assert.deepEqual(observations(copy, 'E-103'), [])
  assert.equal(copy.dispatches?.[0].subject, pair.owner)
  assert.deepEqual(copy.dispatches?.[1].participants, [pair.owner, pair.reviewer])
  reject(
    copy,
    (b) => {
      const d = b.dispatches?.[1]
      assert(d)
      d.participants = ['E-103', pair.reviewer]
      d.digest = dispatchDigest(b, d)
    },
    (b) => {
      assert(b.dispatches)
      b.dispatches[0].subject = 'E-103'
      for (const d of b.dispatches) d.digest = dispatchDigest(b, d)
    },
  )
})

test('guidance and the observed task owner stay with the decision, including when disabled', () => {
  const policy = { ...delegation, manager: pair.reviewer, guidance: 'Consider the checked report.' }
  const staff = send(company(local), {
    type: 'hire',
    people: [{ ...analysts[0], name: 'Kai', model: local }],
  })
  const assigned = send(send(staff, policy), assign)
  const ready = complete(complete(assigned, counted('happy')), counted('steady'))
  const observation = 'Miles checked the count before submitting the report.'
  const delegated = decision(ready, 'delegate', pair.owner, observation)
  const closed = send(delegated, { ...policy, enabled: false })
  const copy = restore(closed)
  assert.equal(copy.management?.[1].guidance, policy.guidance)
  assert.equal(copy.dispatches?.[0].subject, pair.owner)
  assert.equal(copy.dispatches?.[1].subject, undefined)
  assert.equal(JSON.parse(copy.turns[2].response ?? '').observation, observation)
  assert.deepEqual(observations(copy), [
    { id: 'D-1', work: 'W-1', manager: pair.reviewer, employee: pair.owner, at, body: observation },
  ])
  assert.equal(copy.dispatches?.[0].body, 'Compare the receiving log with the count.')
  assert.deepEqual(interviews(copy), [])
  reject(
    copy,
    (b) => {
      assert(b.management)
      b.management[1].guidance = 'Changed instructions.'
    },
    ...[undefined, 'E-01', 'E-103', 'E-800'].map((subject) => (b: Company) => {
      assert(b.dispatches)
      b.dispatches[0].subject = subject
      for (const d of b.dispatches) d.digest = dispatchDigest(b, d)
    }),
    (b) => {
      const d = b.dispatches?.[1]
      assert(d)
      d.subject = pair.owner
      d.digest = dispatchDigest(b, d)
    },
  )
})

test('legacy decisions keep their original receipt without inherited guidance or a guessed subject', () => {
  const legacy = send(decision(managed(), 'interview', pair.reviewer), { ...delegation, enabled: false })
  assert(legacy.management && legacy.dispatches)
  for (const p of legacy.management) delete p.guidance
  for (const d of legacy.dispatches) {
    delete d.subject
    d.digest = dispatchDigest(legacy, d)
  }
  assert.deepEqual(restore(legacy).dispatches, legacy.dispatches)
  reject(legacy, (b) => {
    assert(b.dispatches)
    b.dispatches[0].subject = pair.owner
  })
})

test('internal notes, escalations and messages retain only the chosen audience', () => {
  const team = managed()
  for (const [action, recipient] of [
    ['hold', ''],
    ['escalate', ''],
    ['message', pair.reviewer],
  ]) {
    const c = decision(team, action, recipient)
    assert.equal(c.dispatches?.[0].action, action)
    assert.deepEqual(restore(c).dispatches, c.dispatches)
    reject(
      c,
      (b) => {
        if (b.dispatches) b.dispatches[0].recipient = pair.owner
      },
      (b) => (b.turns[2].response = JSON.stringify({ action, recipient, body: 'Changed message.' })),
    )
  }
})

test('one owner response is retained per delivered escalation without a new turn', () => {
  const escalated = decision(managed(), 'escalate')
  const reply = { type: 'respond', dispatch: 'D-1', body: 'Please use the signed receiving log.' } as const
  const answered = send(escalated, reply, at + 2)
  const opened = restore(answered)
  assert.deepEqual(opened.responses, answered.responses)
  assert.equal(opened.turns.length, escalated.turns.length)
  assert.throws(() => send(answered, reply))
  assert.throws(() => send(opened, reply))
  reject(
    answered,
    (b) => b.responses?.push(b.responses[0]),
    (b) => {
      if (b.responses) b.responses[0].author = pair.owner
    },
    (b) => {
      if (b.responses) b.responses[0].dispatch = 'D-2'
    },
    (b) => {
      if (b.responses) b.responses[0].at = at - 1
    },
  )
  const held = decision(managed(), 'hold')
  reject(held, (b) => (b.responses = answered.responses))
})

test('superseded work and unsuccessful management attempts keep their evidence without resuming', () => {
  const team = send(company(local), delegation)
  const invalid = send(team, { ...assign, csv: 'Missing count.' })
  const blocked = send(invalid, { type: 'claim', id: 'W-1', lease: 'bad' })
  assert.equal(blocked.dispatches?.[0].state, 'waiting')
  const repaired = send(blocked, { type: 'repair', id: 'W-1', csv: sample }, at + 1)
  assert.equal(restore(repaired).dispatches?.[0].state, 'canceled')
  reject(repaired, (b) => {
    const d = b.dispatches?.[0]
    assert(d)
    d.state = 'waiting'
    d.failure = undefined
  })
  const failed = decision(managed(), 'message', pair.owner)
  assert.equal(restore(failed).dispatches?.[0].state, 'failed')
  const reopened = send(failed, { type: 'retryDispatch', id: 'D-1' })
  const busy = send(reopened, { type: 'dispatch', id: 'D-1', lease: 'second' })
  const canceled = send(busy, { type: 'cancelDispatch', id: 'D-1' })
  const settled = send(canceled, { type: 'finish', lease: 'second', inputTokens: 150, outputTokens: 10 })
  assert.equal(restore(settled).dispatches?.[0].state, 'canceled')
  assert.equal(restore(settled).turns.at(-1)?.input, 150)
})
