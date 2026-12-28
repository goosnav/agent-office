import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { file } from '../src/core/inventory'
import { analysts, offline } from '../src/core/team'
import {
  CompanySchema,
  CommandSchema,
  type Company,
  type Command,
  type WorkerCommand,
} from '../src/core/types'
import { ready } from '../src/core/work'
import { writingLimits } from '../src/core/writing'
import { models } from '../src/runner/ollama'
import { writingPrompt } from '../src/runner/writing'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const now = Date.parse('2026-12-28T09:00:00Z')
const model = 'local-test@digest'
const create = {
  type: 'create',
  name: 'Local writing live test',
  owner: 'Adam',
  positions: 16,
  zone: 'UTC',
} as const
const staff = (profile: string) => [
  {
    ...analysts[0],
    name: 'Marco',
    roles: ['Writer'],
    charter: 'Write internal communications for the team.',
    personality: 'Friendly, concise and warm.',
    model: profile,
  },
  {
    ...analysts[1],
    name: 'Julian',
    roles: ['Editor'],
    charter: 'Check staff communications against the supplied facts.',
    personality: 'Practical and concise.',
    model: profile,
  },
]
const brief =
  'Invite the team to try our new coffee in the Willow room on Wednesday at 10 am. Ask them to bring a mug.'
const write = {
  type: 'write',
  owner: 'E-101',
  reviewer: 'E-102',
  title: 'Coffee tasting invitation',
  brief,
} as const
const draft = 'Join us for coffee on Wednesday at 10 am in the Willow room. Bring a mug.'
const accept = JSON.stringify({
  decision: 'accept',
  reason: 'The draft includes the Willow room and the mug request.',
})
const revise = JSON.stringify({ decision: 'revise', reason: 'Please include the request to bring a mug.' })
const retry = { type: 'retryWriting', id: 'W-1' } as const
function send(c: Company | undefined, command: Command | WorkerCommand, at = now) {
  return commit(c, 'company', command, at, randomUUID())
}
function team(profile = model) {
  const company = send(send(undefined, create), { type: 'bind', model, enabled: true })
  return send(company, { type: 'hire', people: staff(profile) })
}
function claim(c: Company, lease: string) {
  return send(c, { type: 'claim', id: 'W-1', lease })
}
function finish(lease: string, output: string) {
  return { type: 'finish', lease, inputTokens: 140, outputTokens: 65, output } as const
}
function turn(c: Company, text: string) {
  const lease = randomUUID()
  return send(claim(c, lease), finish(lease, text))
}
const start = () => send(team(), write)

test('writing needs a brief and two distinct, connected, non-example profiles', () => {
  assert(!CommandSchema.safeParse({ ...write, brief: ' ' }).success)
  assert(!CommandSchema.safeParse({ ...write, brief: 'x'.repeat(4001) }).success)
  assert.throws(() => send(team(), { ...write, reviewer: write.owner }), /separate/)
  assert.throws(() => send(team(offline), write), /Local rules/)
  assert.throws(() => send(send(undefined, { type: 'example' }), write))
  const c = send(start(), { type: 'bind', model, enabled: false })
  const waiting = claim(c, 'denied')
  assert.equal(waiting.jobs[0].stage, 'blocked')
  assert.equal(waiting.turns.length, 0)
  assert.throws(() => send(waiting, { type: 'repair', id: 'W-1', csv: 'not inventory' }))
})

test('the editor reads the exact metered draft and can request one evidenced revision', () => {
  let c = start()
  const j = c.jobs[0]
  assert.equal(j.kind, 'writing')
  assert.equal(j.stage, 'prepare')
  assert.equal(file(c, j.source).body, brief)
  assert.match(writingPrompt(c, j), /Friendly, concise and warm/)
  c = turn(c, 'Join our Wednesday coffee tasting at 10 am in the Willow room.')
  const v1 = file(c, c.jobs[0].report)
  assert.equal(v1.author, write.owner)
  assert.equal(c.jobs[0].stage, 'review')
  const reviewPrompt = writingPrompt(c, c.jobs[0])
  assert(reviewPrompt.includes(v1.body) && reviewPrompt.includes(brief))
  assert(!reviewPrompt.includes('Friendly, concise and warm'))
  assert(reviewPrompt.includes('"Marco" wrote the draft. You are the independent reviewer.'))
  c = turn(c, revise)
  const changes = file(c, c.jobs[0].feedback)
  assert.equal(changes.author, write.reviewer)
  assert(changes.body.includes(v1.digest))
  assert.equal(c.jobs[0].stage, 'prepare')
  assert.equal(c.jobs[0].report, undefined)
  assert.match(writingPrompt(c, c.jobs[0]), /Please include the request/)
  c = turn(c, draft)
  c = turn(c, accept)
  const approved = c.jobs[0]
  assert.equal(approved.stage, 'complete')
  assert.equal(file(c, approved.firstDraft).digest, v1.digest)
  const v2 = file(c, approved.report)
  assert.equal(v2.body, draft)
  assert.notEqual(v2.digest, v1.digest)
  assert(file(c, approved.result).body.includes(v2.digest))
  assert.deepEqual(
    c.turns.map((t) => t.employee),
    [write.owner, write.reviewer, write.owner, write.reviewer],
  )
  assert.equal(
    c.turns.reduce((n, t) => n + (t.input ?? 0) + (t.output ?? 0), 0),
    820,
  )
  assert.equal(ready(c), undefined)
  assert(!send(undefined, { type: 'restore', snapshot: CompanySchema.parse(c) }).models.length)
})

test('repeated correction request or explicit refusal blocks final acceptance', () => {
  const altered = turn(turn(turn(turn(start(), draft), revise), `Team, ${draft}`), revise)
  const refused = turn(
    turn(start(), draft),
    JSON.stringify({ decision: 'block', reason: 'Cannot resolve two conflicting dates.' }),
  )
  for (const c of [altered, refused]) {
    assert.equal(c.jobs[0].stage, 'blocked')
    assert.equal(ready(c), undefined)
    assert.throws(() => send(c, retry), /turn limit/)
  }
})

test('a completion claim, missing receipts, altered bytes and unsupported amounts cannot pass', () => {
  const empty = turn(start(), 'Done.')
  assert.equal(empty.jobs[0].stage, 'blocked')
  assert.equal(empty.files.length, 1)
  const noUsage = send(claim(start(), 'none'), { type: 'finish', lease: 'none', output: draft })
  assert.equal(noUsage.jobs[0].stage, 'blocked')
  assert.equal(noUsage.turns[0].status, 'unknown')
  const tampered = turn(start(), draft)
  file(tampered, tampered.jobs[0].report).body = 'different'
  const denied = claim(tampered, 'tampered')
  assert.equal(denied.jobs[0].stage, 'blocked')
  assert.equal(denied.turns.length, 1)
  const unsupported = turn(turn(start(), `${draft} Admission is $25.`), accept)
  assert.equal(unsupported.jobs[0].stage, 'prepare')
  assert.match(unsupported.jobs[0].reason, /\$25/)
  const malformed = turn(turn(start(), draft), 'Looks good!')
  assert.equal(malformed.jobs[0].stage, 'blocked')
  assert.equal(send(malformed, retry).jobs[0].stage, 'review')
})

test('pause fences a late result and preserves usage once, even after a retry', () => {
  const active = claim(start(), 'a')
  let c = send(active, { type: 'pause', value: true })
  assert.equal(c.turns[0].status, 'unknown')
  assert.equal(c.jobs[0].stage, 'blocked')
  c = send(send(c, { type: 'pause', value: false }), retry)
  c = claim(c, 'b')
  c = send(c, finish('a', 'This must never become the draft.'))
  assert.equal(c.turns[0].input, 140)
  assert.equal(c.jobs[0].lease, 'b')
  assert.equal(c.files.length, 1)
  assert.throws(() => send(c, finish('a', draft)), /expired/)
  c = send(c, finish('b', draft))
  assert.equal(file(c, c.jobs[0].report).body, draft)
})

test('turn and timeout limits survive repeated explicit retries', () => {
  const long = send(claim(start(), 'slow'), finish('slow', draft), now + 91000)
  assert.equal(long.jobs[0].stage, 'blocked')
  const over = send(claim(start(), 'over'), {
    ...finish('over', draft),
    outputTokens: writingLimits.output + 1,
  })
  assert.equal(over.jobs[0].stage, 'blocked')
  assert.equal(over.turns[0].output, writingLimits.output + 1)
  let c = turn(start(), draft)
  for (let i = 0; i < 3; i++) {
    c = turn(c, 'invalid review')
    if (i < 2) c = send(c, retry)
  }
  assert.throws(() => send(c, retry), /turn limit/)
  assert.equal(c.turns.length, 4)
})

// Explicit opt-in only. No automated test can download an engine or start a cloud call.
if (process.env.AO_LIVE_WRITING === '1')
  test('local Ollama writing survives a fresh store and scheduler between turns', async () => {
    const profile = (await models()).find((m) => m.model.startsWith('llama3.2:1b@'))?.model
    assert(profile, 'Install llama3.2:1b locally first.')
    const home = mkdtempSync(join(tmpdir(), 'office-writing-'))
    let db = new Store(home)
    const company = randomUUID()
    let revision = 0
    function apply(command: Command) {
      revision = db.apply({ company, expected: revision, request: randomUUID(), command }).snapshot.revision
    }
    try {
      apply(create)
      apply({ type: 'bind', model: profile, enabled: true })
      apply({ type: 'background', value: true })
      apply({ type: 'hire', people: staff(profile) })
      apply(write)
      for (let i = 0; i < writingLimits.turns && ready(db.get(company)); i++) {
        await new Scheduler(db).tick()
        db.close()
        db = new Store(home)
      }
      const c = db.get(company),
        j = c.jobs[0]
      assert.equal(j.stage, 'complete', j.reason)
      const text = file(c, j.report),
        review = file(c, j.result)
      assert.equal(text.author, write.owner)
      assert.equal(review.author, write.reviewer)
      assert(review.body.includes(text.digest))
      for (const fact of [/willow/i, /wednesday/i, /10(?::00)?\s*a\.?m/i, /mug/i, /coffee/i])
        assert.match(text.body, fact)
      assert(c.turns.every((t) => t.model === profile && t.input && t.output && t.status === 'verified'))
      console.log({
        profile,
        draft: text.body,
        review: review.body,
        usage: c.turns.map(({ input, output }) => ({ input, output })),
      })
    } finally {
      db.close()
      rmSync(home, { recursive: true, force: true })
    }
  })
