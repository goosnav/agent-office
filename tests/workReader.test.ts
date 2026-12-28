import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { workRead } from '../src/core/workReader'
import { taskContext } from '../src/runner/task'
import { Store } from '../src/runner/store'

const lead = 'E-101',
  worker = 'E-102',
  other = 'E-103'
const model = `test@${'a'.repeat(64)}`
function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'office-work-read-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { force: true, recursive: true })
  })
  const get = () => store.get(company)
  const send = (command: Command) =>
    store.apply({
      company,
      command,
      request: randomUUID(),
      expected: command.type === 'create' ? 0 : get().revision,
    }).snapshot
  send({
    type: 'create',
    name: 'Press',
    owner: 'Joe',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      { ...analysts[0], model, rank: 'manager' },
      { ...analysts[1], model, rank: 'specialist' },
      { ...analysts[0], name: 'Greg', model, rank: 'specialist' },
    ],
  })
  send({ type: 'supervision', id: worker, manager: lead, staffing: false })
  send({ type: 'play' })
  const start = (id: string) => {
    const lease = randomUUID()
    store.step(company, { type: id.startsWith('W-') ? 'claim' : 'answer', id, lease })
    return lease
  }
  const finish = (lease: string, output: string, observation?: string) => {
    store.step(company, { type: 'finish', lease, output, observation, inputTokens: 71, outputTokens: 12 })
    return validateSnapshot(get())
  }
  send({ type: 'task', owner: lead, brief: 'Check delivery.' })
  finish(start('W-1'), 'Ben can confirm.\n@task E-102 Verify the customer reference.')
  assert.equal(get().jobs[1].owner, worker)
  const read = (query: string, actor = lead) => workRead(get(), actor, `@tools/work ${query}`)
  return {
    start,
    finish,
    read,
    send,
    get,
    home,
    resources: () => store.resources(company, lead),
    failed: (lease: string) => store.step(company, { type: 'finish', lease, error: 'Work access changed.' }),
    prompt: () => taskContext(store, get(), get().jobs[2], 7800).input,
    restart() {
      store.close()
      store = new Store(home)
      return validateSnapshot(get())
    },
  }
}

test('A sender can page through only delivered versions and the original evidence survives edits and restart', (t) => {
  const { start, finish, read, get, restart, home } = setup(t)
  finish(start('W-2'), '@tools/save audit.md\nSuperseded reference.')
  const original = get().files.at(-1)
  assert(original)
  finish(start('W-2'), `@tools/save audit.md\n${'文'.repeat(600)}Verified 率 8812\n${'é'.repeat(750)}end.`)
  const copy = get().files.at(-1)
  assert(copy)
  assert.deepEqual(JSON.parse(read('W-2')).files, [])
  assert.match(read(`W-2 ${copy.id}`), /^Unavailable/)
  const draft = JSON.parse(read('W-2', worker))
  assert.deepEqual(draft.files, [{ id: copy.id, name: 'audit.md' }])
  assert(!draft.result)
  assert.match(read(`W-2 ${copy.id} find Verified`, worker), /Verified 率 8812/)
  assert.match(read(`W-2 ${copy.id}`, other), /^Unavailable/)
  for (const name of ['one', 'two', 'three']) finish(start('W-2'), `@tools/save ${name}.md\nMore findings.`)
  const c = finish(start('W-2'), 'See audit.md.')
  const result = file(c, c.jobs[1].report)
  assert.deepEqual(
    JSON.parse(read('list')).tasks.map((j: { id: string }) => j.id),
    ['W-2', 'W-1'],
  )
  assert.equal(JSON.parse(read('W-2')).next, '@tools/work W-2#2')
  assert.match(read('W-2#2'), /three.md/)
  assert.match(read(`W-2 ${result.id}`), /See audit.md/)
  assert.match(read(`W-2 ${original.id}`), /^Unavailable/)
  assert.match(read(`W-2 ${original.id}`, worker), /Superseded reference/)
  assert.match(read(`W-2 ${copy.id} last`, worker), /end\./)
  assert.match(read(`W-2 ${copy.id}`, other), /^Unavailable/)
  assert.match(read(`W-1 ${copy.id}`), /^Unavailable/)
  assert.match(read(`W-2 ${copy.id} find password: fake`), /^Unavailable/)
  assert.match(read(`W-2 ${copy.id} 99`), /^Unavailable/)
  writeFileSync(join(home, 'company-001', 'desks', worker, 'files', `${copy.id}-${copy.name}`), 'forged')
  restart()
  const evidence = read(`W-2 ${copy.id} find Verified`)
  assert.match(evidence, /Verified 率 8812/)
  assert.doesNotMatch(evidence, /�|forged/)
  assert(Buffer.byteLength(evidence) < 1900)
})

for (const type of ['task', 'ask'] as const) {
  test(`Revoked handoff stops the ${type} continuation while keeping its receipt readable on restart`, async (t) => {
    const { start, finish, send, restart, resources, get, read, prompt, failed } = setup(t)
    const c = finish(start('W-2'), 'Received 391.')
    const line = `@tools/work W-2 ${c.jobs[1].report} last`
    if (type === 'task') send({ type, owner: lead, brief: 'Verify.' })
    else send({ type, recipient: lead, body: 'Verify.' })
    const id = type === 'task' ? 'W-3' : 'M-1'
    const lease = start(id)
    const api = resources()
    const tools = api.taskTools(true)
    const signal = new AbortController().signal
    await assert.rejects(api.observe(id, randomUUID(), line, tools, signal), /no longer active/)
    const observation = await api.observe(id, lease, line, tools, signal)
    assert(observation?.includes('391'))
    finish(lease, line, observation)
    const recent = structuredClone(restart())
    const turn = recent.turns.at(-1)
    assert(turn?.readReceipt)
    const pending = resources().taskTools(true, false, false, false, [turn])
    turn.observation = 'forged'
    assert.throws(() => validateSnapshot(recent))
    send({ type: 'supervision', id: worker, manager: 'E-01', staffing: false })
    assert.equal(read('W-2'), read('W-712'))
    assert.throws(() => pending.verifyAccess?.(), /Work access changed/)
    assert.throws(
      () =>
        resources().taskTools(
          true,
          false,
          false,
          false,
          get().turns.filter((t) => t.work === id),
        ),
      /Work access changed/,
    )
    if (type === 'task') {
      const again = start(id)
      assert.throws(prompt, /Work access changed/)
      failed(again)
      send({ type: 'retryTask', id })
      start(id)
      const next = prompt()
      assert.match(next, /Access changed/)
      assert.doesNotMatch(next, /Received 391/)
    }
    restart()
  })
}

test('A rejected work search keeps credentials and raw failure details out of the delivery trail', async (t) => {
  const { start, finish, read, resources, send } = setup(t)
  const c = finish(start('W-2'), 'Delivered.')
  send({ type: 'task', owner: lead, brief: 'Review confirmation.' })
  const lease = start('W-3')
  const query = `@tools/work W-2 ${c.jobs[1].report} find password: sensitive-value`
  const api = resources()
  await assert.rejects(
    api.observe('W-3', lease, query, api.taskTools(), new AbortController().signal),
    /credentials/,
  )
  const outcome = finish(lease, query, read(`W-2 ${c.jobs[1].report} find password: sensitive-value`))
  assert.doesNotMatch(JSON.stringify(outcome), /sensitive-value/)
  assert.match(outcome.turns.at(-1)?.response ?? '', /redacted/)
})

test('A blocked handoff reports a safe status and keeps raw provider output on the owner record', (t) => {
  const { start, read, failed, get } = setup(t)
  failed(start('W-2'))
  assert.equal(get().jobs[1].stage, 'blocked')
  const detail = read('W-2')
  assert.match(detail, /Check the blocker/)
  assert.doesNotMatch(detail, /Work access changed/)
})
