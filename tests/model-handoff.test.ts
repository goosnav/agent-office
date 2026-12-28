import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { planObservation, taskWindow } from '../src/core/adaptivePlan'
import { validateSnapshot } from '../src/core/restore'
import type { Command } from '../src/core/types'
import { workRead } from '../src/core/workReader'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const primary = `primary@${'a'.repeat(64)}`
const secondary = `secondary@${'b'.repeat(64)}`
const writer = {
  name: 'Tom',
  color: '#417692',
  roles: ['Editor'],
  personality: 'Concise',
  charter: 'Prepare field notes.',
}
const owner = 'E-101'
const work = 'W-1'
const change = {
  type: 'supervision',
  id: owner,
  manager: 'E-01',
  rank: 'specialist',
  staffing: false,
  model: secondary,
} as const
const plan = '@tools/plan Check the November launch date next.'

function office(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'office-handoff-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const send = (command: Command) =>
    store.apply({
      company,
      command,
      request: randomUUID(),
      expected: command.type === 'create' ? 0 : current().revision,
    }).snapshot
  const claim = () => {
    const lease = randomUUID()
    store.step(company, { type: 'claim', id: work, lease })
    return lease
  }
  const finish = (lease: string, output: string, observation?: string) =>
    store.step(company, { type: 'finish', lease, inputTokens: 120, outputTokens: 20, output, observation })
  send({
    type: 'create',
    name: 'Press',
    positions: 16,
    zone: 'UTC',
    owner: 'Adam',
    model: primary,
    people: [{ ...writer, model: primary }],
  })
  send({ type: 'bind', model: secondary, enabled: true })
  send({ type: 'task', owner, brief: 'Prepare the release note and check the date.' })
  finish(claim(), '@tools/save launch.md\nArctic station.')
  finish(claim(), plan, planObservation(plan))
  return {
    claim,
    finish,
    send,
    prompt: () => taskContext(store, current(), current().jobs[0], 5952).input,
    reopen() {
      store.close()
      store = new Store(home)
      return validateSnapshot(current())
    },
  }
}

for (const scenario of ['queued', 'interrupted'] as const) {
  test(`T39/T60 · local model change resumes ${scenario} work with its existing checkpoint`, (t) => {
    const f = office(t)
    const before = taskWindow(f.reopen().turns, work)
    assert.match(f.prompt(), /Arctic station/)
    assert.match(f.prompt(), /November launch date/)
    const old = scenario === 'interrupted' ? f.claim() : undefined
    if (old) {
      assert.equal(f.reopen().jobs[0].stage, 'blocked')
      assert.equal(f.send(change).jobs[0].stage, 'blocked')
      f.send({ type: 'retryTask', id: work })
    } else f.send({ type: 'edit', id: owner, ...writer, model: secondary })
    const resumed = f.reopen()
    assert.equal(resumed.jobs[0].stage, 'prepare')
    assert.deepEqual(taskWindow(resumed.turns, work), before)
    const lease = f.claim()
    if (old) {
      const late = f.finish(old, '@tools/append launch.md\nStale amendment.')
      assert.equal(late.jobs[0].lease, lease)
      assert.equal(late.turns.find((turn) => turn.lease === old)?.input, 120)
      assert.equal(late.files.length, 2)
    }
    const prompt = f.prompt()
    assert.match(prompt, /Arctic station/)
    assert.match(prompt, /November launch date/)
    assert.doesNotMatch(prompt, /Stale amendment/)
    f.finish(lease, 'Confirmed. See launch.md.')
    const done = f.reopen()
    assert.equal(done.jobs.length, 1)
    assert.equal(done.jobs[0].stage, 'complete')
    assert.equal(done.turns.at(-1)?.employee, owner)
    assert.equal(done.turns.at(-1)?.model, secondary)
    assert.equal(done.turns[0].model, primary)
    assert.match(workRead(done, owner, '@tools/work W-1'), /launch\.md/)
    assert.match(workRead(done, owner, '@tools/work W-1 F-2'), /Arctic station/)
  })
}

for (const changed of ['rank', 'charter', 'provider'] as const) {
  test(`A simultaneous ${changed} change cannot inherit a previous local checkpoint`, (t) => {
    const f = office(t)
    if (changed === 'rank') f.send({ ...change, rank: 'operator' })
    else if (changed === 'charter')
      f.send({ type: 'edit', id: owner, ...writer, charter: 'Review client contracts.', model: secondary })
    else {
      const model = `openai+env/test@${'c'.repeat(64)}`
      f.send({ type: 'bind', model, enabled: true })
      f.send({ ...change, model })
    }
    assert.equal(f.reopen().jobs[0].stage, 'blocked')
    assert.throws(f.claim, /Stale claim/)
    f.send({ type: 'retryTask', id: work })
    assert.doesNotMatch(f.prompt(), /Arctic station|November launch date/)
  })
}

test('Only the writer’s latest file and plan cross a series of local model changes', (t) => {
  const f = office(t)
  const lookup = f.claim()
  f.finish(lookup, '@tools/files library/notes.txt', 'A private observation')
  const update = '@tools/plan Compare December instead.'
  f.finish(f.claim(), update, planObservation(update))
  f.finish(f.claim(), '@tools/append launch.md\nSecond entry.')
  const c = f.send(change)
  const mark = c.jobs[0].localResume
  assert(mark && mark.leases.length === 2 && !mark.leases.includes(lookup))
  assert.match(workRead(c, owner, '@tools/work W-1 F-3'), /Second entry/)
  assert.match(workRead(c, owner, '@tools/work W-1 F-2'), /^Unavailable/)
  for (const bad of [
    { ...mark, profile: mark.profile + 1 },
    { ...mark, seq: mark.seq - 1 },
    { ...mark, leases: [lookup] },
    { ...mark, leases: [...mark.leases, mark.leases[0]] },
  ])
    assert.throws(() => validateSnapshot({ ...c, jobs: [{ ...c.jobs[0], localResume: bad }] }))
  f.send({ ...change, model: primary })
  f.reopen()
  assert.match(f.prompt(), /Compare December/)
  assert.match(f.prompt(), /Second entry/)
  assert.doesNotMatch(f.prompt(), /November launch date|private observation/)
  f.send({ type: 'hire', people: [{ ...writer, name: 'Bruce', model: primary }] })
  f.send({ type: 'reassign', id: work, owner: 'E-102' })
  assert(!f.reopen().jobs[0].localResume)
  assert.doesNotMatch(f.prompt(), /Arctic station|Second entry|Compare December/)
})
