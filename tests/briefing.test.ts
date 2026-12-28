import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { commit } from '../src/core/company'
import { dialogue, nextQuestion, questionPrompt } from '../src/core/conversation'
import { supervisor } from '../src/core/organization'
import { validateSnapshot } from '../src/core/restore'
import { analysts, person } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { Approvals } from '../src/runner/approvals'
import { Store } from '../src/runner/store'

const model = `fixture@${'b'.repeat(64)}`
const lead = 'E-101'
const helper = 'E-102'
function create(initiative?: boolean, engine = model): Extract<Command, { type: 'create' }> {
  return {
    type: 'create',
    name: 'Lighthouse',
    owner: 'Ana',
    zone: 'UTC',
    purpose: 'Restore the harbour path.',
    positions: 16,
    model: engine,
    initiative,
    people: [{ ...analysts[0], roles: ['Harbour manager'], model: engine, rank: 'manager', staffing: true }],
  }
}
const start = (initiative?: boolean, engine?: string) =>
  commit(undefined, randomUUID(), create(initiative, engine), 1000, randomUUID())
function send(c: Company, command: Command | WorkerCommand) {
  return validateSnapshot(commit(c, c.id, command, 1000 + c.revision, randomUUID()))
}
const waiting = (c: Company) => c.memos.filter((m) => m.context?.kind === 'briefing' && m.state === 'waiting')
const play = { type: 'play', bootstrap: true } as const
const enable = { type: 'initiative', enabled: true } as const

test('Startup queues one silent decision per active connected employee and a self-task only after an answer', () => {
  const c = send(start(true), { type: 'hire', people: [analysts[1]] })
  assert.equal(waiting(c).length, 1)
  assert.equal(c.jobs.length, 0)
  assert.equal(nextQuestion(c)?.recipient, lead)
  const lease = randomUUID()
  const pending = send(c, { type: 'answer', id: waiting(c)[0].id, lease })
  const prompt = questionPrompt(pending, 'M-1')
  assert.match(prompt, /Harbour manager/)
  assert.match(prompt, /Restore the harbour path/)
  assert.match(prompt, /@task self/)
  const working = send(pending, {
    type: 'finish',
    lease,
    output: '@task self Map damaged sections of the path.',
    inputTokens: 120,
    outputTokens: 15,
  })
  assert.equal(working.jobs[0].origin?.work, 'M-1')
  assert.equal(working.jobs[0].owner, lead)
  assert.equal(dialogue(working, lead).length, 0)
  const second = randomUUID()
  const finished = send(send(working, { type: 'claim', id: 'W-1', lease: second }), {
    type: 'finish',
    lease: second,
    output: 'The east end needs repair.',
    inputTokens: 120,
    outputTokens: 18,
  })
  assert.equal(send(send(finished, play), enable).memos.length, 1)
  assert.equal(finished.jobs[0].stage, 'complete')
})

test('Bootstrap is explicit for legacy companies, respects off and never enrolls an API model', () => {
  const original = start()
  assert.equal(send(original, { type: 'play' }).memos.length, 0)
  assert.equal(waiting(send(send(original, play), play)).length, 1)
  assert.equal(
    waiting(
      send(send(original, { type: 'pause', value: true }), { type: 'pause', value: false, bootstrap: true }),
    ).length,
    1,
  )
  assert.equal(send(start(false), play).initiative, false)
  const api = start(undefined, `openai+env/text@${'a'.repeat(64)}`)
  assert.equal(send(api, play).memos.length, 0)
  assert.equal(waiting(send(api, enable)).length, 1)
  const active = send(original, { type: 'task', owner: lead, brief: 'Check the fence.' })
  assert.equal(waiting(send(active, enable)).length, 0)
})

test('Reactivation supersedes a canceled briefing once and keeps the canceled receipt', () => {
  const stops: [Command, Command][] = [
    [{ type: 'pause', value: true }, play],
    [
      { type: 'pause', id: lead, value: true },
      { type: 'pause', id: lead, value: false },
    ],
    [{ type: 'initiative', enabled: false }, enable],
    [
      { type: 'bind', model, enabled: false },
      { type: 'bind', model, enabled: true },
    ],
    [{ type: 'memo', kind: 'address', body: 'Safety first.' }, { type: 'adjourn' }],
  ]
  for (const [stop, resume] of stops) {
    const stopped = send(start(true), stop)
    assert.equal(stopped.memos[0].state, 'canceled')
    assert.equal(waiting(stopped).length, 0)
    const resumed = send(send(stopped, resume), play)
    assert.equal(waiting(resumed).length, 1, stop.type)
    assert.notEqual(waiting(resumed)[0].id, 'M-1')
    assert.equal(resumed.memos[0].state, 'canceled')
    const duplicate = structuredClone(resumed)
    duplicate.memos.push({ ...waiting(duplicate)[0], id: `M-${duplicate.memos.length + 1}` })
    assert.throws(() => validateSnapshot(duplicate))
  }
})

test('A transfer and an edited role brief the new profile and reactivate untouched colleagues', () => {
  const before = send(start(true), { type: 'hire', people: [{ ...analysts[1], model }] })
  const after = send(before, { type: 'transfer', id: lead, swap: false })
  assert.deepEqual(
    waiting(after).map((m) => m.recipient),
    [lead, helper],
  )
  assert.match(waiting(after)[0].body, /profile 2$/)
  const updated = send(after, { ...analysts[1], model, roles: ['Tide forecaster'], id: helper, type: 'edit' })
  assert.equal(waiting(updated).length, 2)
  assert.match(waiting(updated)[1].body, /profile 2$/)
  const disabled = send(updated, { type: 'initiative', enabled: false })
  assert.equal(waiting(send(disabled, play)).length, 0)
})

function durableOffice(t: TestContext, review = false) {
  const home = mkdtempSync(join(tmpdir(), 'ao-startup-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const apply = (command: Command) =>
    store.apply({ company, request: randomUUID(), expected: store.list()[0]?.revision ?? 0, command })
      .snapshot
  const setup = create(true)
  if (review) setup.people?.push({ ...analysts[1], model, roles: ['Reviewer'] })
  apply(setup)
  const root = join(home, 'company-001')
  const begin = (id: string) => {
    const lease = randomUUID()
    store.step(company, { type: 'answer', id, lease })
    return lease
  }
  const finish = (lease: string, output: string) =>
    store.step(company, { type: 'finish', lease, output, inputTokens: 180, outputTokens: 30 })
  return {
    apply,
    root,
    begin,
    finish,
    answer: (id: string, output: string) => finish(begin(id), output),
    approve() {
      new Approvals(store).decide(company, { id: 'A-1', decision: 'approve' })
      return store.get(company)
    },
    poll() {
      return new Approvals(store).poll(store.get(company))
    },
    reopen() {
      store.close()
      store = new Store(home)
      return validateSnapshot(store.get(company))
    },
  }
}

test('A cold interruption fences late answers and preserves exactly one replacement on resume', (t) => {
  const f = durableOffice(t)
  const stale = f.begin('M-1')
  const stopped = f.reopen()
  assert.equal(stopped.turns[0].status, 'unknown')
  assert.equal(stopped.memos[0].state, 'canceled')
  assert.equal(waiting(stopped).length, 0)
  f.apply(play)
  const fresh = waiting(f.reopen())
  assert.equal(fresh.length, 1)
  const late = f.finish(stale, '@task self Do stale work.')
  assert.equal(late.turns[0].status, 'failed')
  assert.equal(late.turns[0].output, 30)
  assert.equal(late.turns[0].response, undefined)
  assert.equal(late.jobs.length, 0)
  assert.equal(waiting(late)[0].id, fresh[0].id)
  f.answer(fresh[0].id, 'PASS')
  const done = f.reopen()
  assert.equal(done.turns.length, 2)
  assert.equal(done.jobs.length, 0)
  assert.equal(waiting(f.apply(enable)).length, 0)
})

for (const reviewer of ['owner', helper])
  test(`A staffing proposal starts a new writer only after approval from ${reviewer}`, (t) => {
    const f = durableOffice(t, reviewer === helper)
    writeFileSync(join(f.root, 'PRL.csv'), `Action,Target,UpToUSD,Approvers\nhire,*,,${reviewer}\n`)
    for (const message of waiting(f.reopen())) f.answer(message.id, 'PASS')
    const asked = f.apply({
      type: 'ask',
      recipient: lead,
      body: 'Propose a writer for a path closure notice.',
    })
    const proposal = f.answer(
      nextQuestion(asked)?.id ?? '',
      '@hire communications-writer Prepare the path closure notice.',
    )
    const approval = proposal.approvals?.[0]
    assert.equal(approval?.state, 'pending')
    assert.equal(waiting(f.reopen()).length, 0)
    if (reviewer === helper)
      f.answer(
        approval?.approvers[0].question ?? '',
        JSON.stringify({ decision: 'approve', reason: 'Needed for the notice.' }),
      )
    const hired = reviewer === helper ? f.poll() : f.approve()
    assert.equal(hired.approvals?.[0].state, 'approved')
    const [brief] = waiting(f.reopen())
    assert(brief?.recipient)
    assert.equal(person(hired, brief.recipient).roles[0], 'Communications writer')
    assert.equal(supervisor(hired, brief.recipient), lead)
    assert(existsSync(join(f.root, 'desks', brief.recipient, 'job.md')))
    assert.equal(waiting(f.poll()).length, 1)
    f.answer(brief.id, '@task self Draft the harbour path closure notice.')
    const done = f.reopen()
    assert.equal(done.jobs[0].owner, brief.recipient)
    assert.equal(done.jobs[0].origin?.work, brief.id)
    assert.equal(waiting(f.apply(play)).length, 0)
  })

test('Startup context withholds credential-bearing results and pending titles', () => {
  const c = send(start(false), { type: 'task', owner: lead, brief: 'Study the route.' })
  const lease = randomUUID()
  const finished = send(send(c, { type: 'claim', id: 'W-1', lease }), {
    type: 'finish',
    lease,
    output: 'accessToken: secretNotice',
    inputTokens: 120,
    outputTokens: 30,
  })
  const started = send(finished, enable)
  const changed = send(started, { type: 'task', owner: lead, brief: 'password: secretTitle' })
  const running = send(changed, { type: 'answer', id: 'M-1', lease: randomUUID() })
  const prompt = questionPrompt(running, 'M-1')
  assert(!prompt.includes('secretNotice') && !prompt.includes('secretTitle'))
  assert(prompt.includes('W-1') && prompt.includes('W-2'))
})
