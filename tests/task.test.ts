import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { taskContext } from '../src/runner/task'
import { Store } from '../src/runner/store'
import { digest } from '../src/core/records'
import { ready } from '../src/core/work'
import { taskLimits } from '../src/core/task'
import type { Command } from '../src/core/types'
const model = `live@${'b'.repeat(64)}`
const employee = {
  name: 'Nathan',
  roles: ['Producer'],
  personality: 'Concise',
  charter: 'Run the studio calendar.',
  model,
  color: '#123456',
}
const owner = 'E-101'
function company(t: TestContext, count = 1) {
  const root = mkdtempSync(join(tmpdir(), 'ao-assignment-'))
  const s = new Store(root)
  const id = randomUUID()
  const p = (file: string) => join(root, 'company-001', file)
  t.after(() => {
    s.close()
    rmSync(root, { recursive: true, force: true })
  })
  const c = () => s.get(id)
  const send = (command: Command) =>
    s.apply({ company: id, request: randomUUID(), expected: s.list()[0]?.revision ?? 0, command }).snapshot
  send({
    type: 'create',
    name: 'Studio',
    owner: 'John',
    purpose: 'Host artist events.',
    zone: 'UTC',
    positions: 16,
    model,
    people: Array.from({ length: count }, (_, i) => ({ ...employee, name: i ? 'Joel' : 'Nathan' })),
  })
  const claim = () => {
    const lease = randomUUID()
    s.step(id, { type: 'claim', id: 'W-1', lease })
    return lease
  }
  const context = () => taskContext(s, c(), c().jobs[0], 5952)
  return { p, c, send, s, id, claim, context }
}
test('A single assignee receives the complete request, live desk notes, reporting line and granted material with no preset deliverable', (t) => {
  const { p, c, s, send, id, claim, context } = company(t)
  const brief = 'Recommend a venue from @library/brief.md.'
  writeFileSync(p('library/brief.md'), 'Visit Oak Hall.')
  writeFileSync(p('desks/E-101/job.md'), 'Look for step-free access.')
  writeFileSync(p('desks/E-101/role.md'), 'Program lead.')
  writeFileSync(p('desks/E-101/context.md'), 'Doors open at nine.')
  send({ type: 'task', owner, brief })
  assert.equal(ready(c())?.id, 'W-1')
  const lease = claim()
  const { input } = context()
  for (const text of [
    brief,
    'John',
    'Nathan',
    'Host artist events',
    'studio calendar',
    'Concise',
    'Oak Hall',
    'step-free',
    'nine',
    'Program lead.',
  ])
    assert(input.includes(text), text)
  assert.doesNotMatch(input, /stock|inventory|csv|draft|editor|reviewer|shortfall/i)
  assert.equal(c().turns[0].hold?.tokens, taskLimits.context + taskLimits.output)
  const output = `Oak Hall. ${'• Accessible.\n'.repeat(360)}`
  s.step(id, { type: 'finish', lease, output, inputTokens: 480, outputTokens: 1500 })
  assert.equal(c().jobs[0].stage, 'complete')
  assert.equal(readFileSync(p('desks/E-101/files/F-2-result.md'), 'utf8'), output.trim())
  assert(!ready(c()))
  assert.throws(() => s.step(id, { type: 'finish', lease, output: 'duplicate' }))
  assert.equal(c().files.length, 2)
})
test('Group tasks are independent and atomic. The inbox distinguishes a direct assignment from chat.', (t) => {
  const { p, c, s, send } = company(t, 2)
  const brief = 'Choose the best venue.'
  assert.throws(() => send({ type: 'task', owner, brief, others: ['E-404'] }))
  assert.equal(c().jobs.length, 0)
  assert.throws(() => send({ type: 'task', owner, brief, others: [owner] }))
  send({ type: 'task', owner, brief, others: ['E-102'] })
  assert.deepEqual(
    c().jobs.map((j) => j.owner),
    [owner, 'E-102'],
  )
  assert(c().jobs.every((j) => j.stage === 'prepare' && j.kind === 'task'))
  writeFileSync(p('inbox/E-101 Location.task.md'), 'Select an accessible space.')
  const now = Date.now()
  for (const at of [now, now + 4000, now + 8000]) s.receive(c(), at)
  assert.equal(c().jobs.length, 3)
  assert.equal(c().memos.length, 0)
  assert.equal(c().files.at(-1)?.body, 'Select an accessible space.')
})
test('Tool continuation uses only a pre-granted document. Revocation, substitution, reassignment and late turns cannot leak it.', async (t) => {
  const { p, c, s, send, id, claim, context } = company(t, 2)
  const desk = s.resources(id, owner)
  const source = 'library/reference/Event design.md'
  const grants = p('desks/E-101/tools.txt')
  const code = 'return input.toUpperCase()'
  writeFileSync(p(source), 'Blue cedar')
  writeFileSync(p('tools/test.js'), code)
  writeFileSync(grants, `read ${source}\n${digest(code)} test.js`)
  send({ type: 'task', owner, brief: 'Which colour?' })
  const lease = claim()
  const { tools, input } = context()
  assert(!input.includes('Blue cedar'))
  const call = (text: string) => desk.observe('W-1', lease, text, tools, new AbortController().signal)
  await assert.rejects(call('@tools/reference library/unrelated.md'))
  const output = `@tools/reference ${source}`
  const observation = await call(output)
  assert(observation?.includes('Blue cedar'))
  const changed = 'return input.toLowerCase()'
  writeFileSync(p('tools/test.js'), changed)
  writeFileSync(grants, `${digest(changed)} test.js`)
  await assert.rejects(call(output), /grant/)
  await assert.rejects(call('@tools/test.js Hello'), /approve/)
  s.step(id, { type: 'finish', lease, output, observation, inputTokens: 160, outputTokens: 10 })
  assert(context().input.includes('Blue cedar'))
  assert.equal(c().jobs[0].stage, 'prepare')
  assert(!c().jobs[0].report)
  send({ type: 'reassign', id: 'W-1', owner: 'E-102' })
  assert(!context().input.includes('Blue cedar'))
  const next = claim()
  send({ type: 'pause', value: true })
  s.step(id, { type: 'finish', lease: next, output: 'Late', inputTokens: 111, outputTokens: 1 })
  assert.equal(c().jobs[0].stage, 'blocked')
  assert.equal(c().files.length, 1)
})

test('A continuation must include the latest observation, even near the model window limit', (t) => {
  const { c, s, send, id, claim } = company(t)
  send({ type: 'task', owner, brief: '界'.repeat(1250) })
  const lease = claim()
  const before = taskContext(s, c(), c().jobs[0], 5952).input
  s.step(id, {
    type: 'finish',
    lease,
    output: '@tools/lookup code',
    observation: `use ${'x'.repeat(700)}`,
    inputTokens: 1500,
    outputTokens: 8,
  })
  assert.throws(
    () => taskContext(s, c(), c().jobs[0], Buffer.byteLength(before) + 20),
    /tool answer do not fit/,
  )
  assert(taskContext(s, c(), c().jobs[0], 5952).input.includes('use xxx'))
})

test('Shared tool grants are exact to rank, desk grants stay local, and a change fences an old call', async (t) => {
  const { c, p, send, s, id, claim, context } = company(t, 2)
  const grants = p('permissions/specialist.txt')
  const path = 'library/plan.md'
  const code = 'return input.toUpperCase()'
  writeFileSync(p(path), 'Blue sky')
  writeFileSync(p('tools/check.js'), code)
  writeFileSync(grants, `read ${path}\n${digest(code)} check.js`)
  const desk = s.resources(id, owner)
  const peer = s.resources(id, 'E-102')
  const direct = 'library/desk.md'
  writeFileSync(p(direct), 'Desk note')
  writeFileSync(p('desks/E-101/tools.txt'), `read ${direct}`)
  const tools = desk.taskTools()
  assert.deepEqual(tools.documents, [path, direct])
  assert(tools.names.includes('@tools/check.js'))
  assert.deepEqual(peer.taskTools().documents, [path])
  const read = () =>
    desk.observe('W-1', randomUUID(), `@tools/reference ${path}`, tools, new AbortController().signal)
  assert.match((await read()) ?? '', /Blue sky/)
  send({ type: 'task', owner, brief: 'Read the plan and give a recommendation.' })
  const lease = claim()
  send({ type: 'supervision', id: owner, manager: 'E-01', rank: 'operator', staffing: false })
  assert.equal(c().turns[0].status, 'unknown')
  assert.equal(c().jobs[0].stage, 'blocked')
  await assert.rejects(read(), /grant/)
  assert.deepEqual(desk.taskTools().documents, [direct])
  assert(!desk.taskTools().names.includes('@tools/check.js'))
  assert(peer.taskTools().names.includes('@tools/check.js'))
  s.step(id, { type: 'finish', lease, output: 'Late', inputTokens: 88, outputTokens: 2 })
  assert(!c().jobs[0].report)
  send({ type: 'retryTask', id: 'W-1' })
  assert(!context().input.includes(path))
  send({ type: 'supervision', id: owner, manager: 'E-01', rank: 'executive', staffing: false })
  assert.deepEqual(desk.taskTools().documents, [direct])
  writeFileSync(grants, '')
  assert.deepEqual(peer.taskTools().names, [])
})
