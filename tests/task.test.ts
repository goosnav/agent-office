import { formatRejection, planObservation, taskWindow } from '../src/core/adaptivePlan'
import { validateSnapshot } from '../src/core/restore'
import type { Company } from '../src/core/types'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, symlinkSync, linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { taskContext } from '../src/runner/task'
import { Store } from '../src/runner/store'
import { digest } from '../src/core/records'
import { ready } from '../src/core/work'
import { taskLimits, toolLimit } from '../src/core/task'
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

test('A continuation treats the requested first step as done, even after a blocked retry', (t) => {
  const { c, s, p, send, id, claim, context } = company(t)
  const path = 'library/reference/Capacity.md'
  writeFileSync(p(path), 'Reserved seats: 8')
  writeFileSync(p('desks/E-101/tools.txt'), `read ${path}`)
  const output = `@tools/reference ${path}`
  const brief = `First issue exactly ${output} then report the number of seats.`
  send({ type: 'task', owner, brief })
  for (let i = 0; i < toolLimit; i++) {
    const lease = claim()
    const current = context()
    if (i === 0) assert(!current.prompt.includes('Completed tool call'))
    else {
      assert(current.prompt.indexOf('Completed tool call') > current.prompt.indexOf(brief))
      assert.match(current.prompt, /Continue from the result/)
    }
    assert(current.tools.names.includes('@tools/reference'))
    const observation = i === 0 ? 'Reserved seats: 7' : 'Reserved seats: 8'
    s.step(id, { type: 'finish', lease, output, observation, inputTokens: 160, outputTokens: 10 })
  }
  claim()
  send({ type: 'pause', value: true })
  assert.equal(c().jobs[0].stage, 'blocked')
  send({ type: 'pause', value: false })
  send({ type: 'retryTask', id: 'W-1' })
  const final = context()
  assert.deepEqual(final.tools.names, [])
  assert.match(final.prompt, /No tool calls remain/)
  assert.equal(final.prompt.split('Reserved seats: 8').length - 1, 1)
  assert(final.prompt.includes('Reserved seats: 7'))
  assert.equal(c().turns.filter((t) => t.observation).length, toolLimit)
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

test('On-demand desk pages prioritize working notes, cross UTF-8 boundaries and never expand capabilities', async (t) => {
  const { p, s, send, id, claim, context, c } = company(t, 2)
  const own = (file: string) => p(`desks/E-101/files/${file}`)
  for (let i = 0; i < 104; i++) writeFileSync(own(`F-${i}-result.md`), 'old work')
  const reference = 'ALPINE 紅色 43'
  const foreign = 'OTHERDESK883'
  const body = `${'地'.repeat(469) + reference + ' '.repeat(40) + 'quiet '.repeat(17000)}DEEPBLUE 95`
  mkdirSync(own('Travel plans'))
  writeFileSync(own('Travel plans/Guide.md'), body)
  writeFileSync(p('desks/E-102/files/tour.md'), foreign)
  symlinkSync(p('desks/E-102/files'), own('foreign'))
  linkSync(p('desks/E-102/files/tour.md'), own('linked.md'))
  writeFileSync(own('unsafe.md'), 'password=NEVERSHOW')
  writeFileSync(own('private.txt'), 'NEVERSHOW')
  writeFileSync(own('too-large.md'), `NEVERSHOW${'a'.repeat(131072)}`)
  mkdirSync(own('repo/.git'), { recursive: true })
  writeFileSync(own('repo/file.md'), 'NEVERSHOW')
  send({ type: 'task', owner, brief: 'Find the alpine travel code.' })
  const lease = claim()
  const { tools, input } = context()
  assert(!input.includes('紅色') && !input.includes('DEEPBLUE') && input.includes('@tools/desk'))
  const search = async (q: string) =>
    (await s
      .resources(id, owner)
      .observe('W-1', lease, `@tools/desk ${q}`, tools, new AbortController().signal)) ?? ''
  assert.match(await search('list'), /Travel plans\/Guide.md/)
  for (const q of [
    'OTHERDESK883',
    'NEVERSHOW',
    'files/foreign/tour.md#1',
    'files/linked.md#1',
    'files/private.txt#1',
    'files/repo/file.md#1',
    'files/too-large.md#1',
    'files/unsafe.md#1',
    'files/../../E-102/files/tour.md#1',
    '../E-102/files/tour.md#1',
    'tools.txt#1',
  ]) {
    assert.match(await search(q), /^No matching/, q)
  }
  const hit = await search(reference)
  assert(hit.includes(reference) && !hit.includes('�'))
  assert.equal(await search('files/Travel plans/Guide.md#2'), hit)
  const observation = await search('DEEPBLUE')
  assert(observation.includes('DEEPBLUE 95') && Buffer.byteLength(observation) < 1900)
  s.step(id, {
    type: 'finish',
    lease,
    output: '@tools/desk DEEPBLUE',
    observation,
    inputTokens: 230,
    outputTokens: 14,
  })
  assert(context().input.includes('DEEPBLUE 95'))
  assert.equal(c().jobs[0].stage, 'prepare')
  send({ type: 'reassign', id: 'W-1', owner: 'E-102' })
  assert(!context().input.includes('DEEPBLUE 95'))
})

test('A valid exact page remains readable outside the bounded search index', async (t) => {
  const { p, s, send, id, claim, context } = company(t)
  for (let i = 0; i < 110; i++) writeFileSync(p(`desks/E-101/files/notes-${i}.txt`), `Document ${i}`)
  send({ type: 'task', owner, brief: 'Read notes.' })
  const lease = claim()
  const { tools } = context()
  const desk = s.resources(id, owner)
  const request = (q: string) =>
    desk.observe('W-1', lease, `@tools/desk ${q}`, tools, new AbortController().signal)
  assert.match((await request('list')) ?? '', /partial/)
  assert.match((await request('files/notes-109.txt#1')) ?? '', /Document 109/)
  writeFileSync(p('.company-id'), randomUUID())
  await assert.rejects(request('files/notes-109.txt#1'), /identity|workspace/i)
})

test('Directory matches by current role, ID or desk without exposing private data or assigning work', async (t) => {
  const { c, send, s, id, context } = company(t, 3)
  const contact = 'E-102'
  const peer = 'E-103'
  send({
    type: 'edit',
    id: contact,
    ...employee,
    name: 'Joel',
    roles: ['Director', 'Artist liaison'],
    personality: 'Private note',
    charter: 'Handles visiting artists.',
  })
  send({ type: 'edit', id: peer, ...employee, name: 'Joel', charter: 'Coordinate with E-102.' })
  send({ type: 'task', owner, brief: 'Who handles visitors?' })
  const { tools, input } = context()
  assert(tools.names.includes('@tools/directory'))
  assert(!input.includes('Artist liaison'))
  const desk = s.resources(id, owner)
  const read = async (q: string, capability = tools) => {
    const answer = await desk.observe(
      'W-1',
      randomUUID(),
      `@tools/directory ${q}`,
      capability,
      new AbortController().signal,
    )
    assert(
      answer &&
        !answer.includes('Private note') &&
        !answer.includes('Coordinate with') &&
        !answer.includes(model),
    )
    return JSON.parse(answer)
  }
  const initial = c().revision
  assert.equal((await read('Joel')).matches, 2)
  assert.equal((await read('artist liaison')).rows[0].role, 'Artist liaison')
  assert.equal((await read('"artist liaison"')).rows[0].id, contact)
  assert.equal((await read('A2')).rows[0].id, contact)
  const exact = (await read('e-102')).rows
  assert.equal(exact.length, 1)
  assert.equal(exact[0].reportsTo, 'E-01')
  assert.equal(exact[0].status, 'active AI')
  assert.equal(initial, c().revision)
  send({ type: 'pause', id: contact, value: true })
  const paused = await read('Joel')
  assert.equal(paused.revision, c().revision)
  assert.equal(paused.rows[0].status, 'paused')
  assert.equal(paused.rows[1].status, 'active AI')
  assert(!context().input.includes(contact))
  send({ type: 'retire', id: contact })
  assert.equal((await read(contact)).matches, 0)
  assert.equal((await read('Joel')).rows[0].id, peer)
  assert.equal(c().jobs.length, 1)
  await assert.rejects(read('Joel', desk.taskTools(false, true, true)), /task limit/)
  const stale = s.resources(id, peer)
  send({ type: 'retire', id: peer })
  await assert.rejects(
    stale.observe('W-1', randomUUID(), '@tools/directory', tools, new AbortController().signal),
    /active/,
  )
})
test('Returning the CEO role revokes executive files even through a saved capability', async (t) => {
  const { p, s, id, send } = company(t)
  writeFileSync(p('permissions/executive.txt'), 'read library/budget.txt')
  writeFileSync(p('library/budget.txt'), 'Executive share')
  const desk = s.resources(id, owner)
  assert.deepEqual(desk.taskTools().documents, [])
  send({ type: 'transfer', id: owner, swap: false })
  const tools = desk.taskTools()
  const read = () =>
    desk.observe(
      'W-1',
      randomUUID(),
      '@tools/reference library/budget.txt',
      tools,
      new AbortController().signal,
    )
  assert.match((await read()) ?? '', /Executive share/)
  send({ type: 'transfer', id: 'E-01', swap: false })
  await assert.rejects(read(), /grant/)
  assert.deepEqual(desk.taskTools().documents, [])
})

test('Desk citations explain their root without substituting a different file', (t) => {
  const { p, s, id } = company(t)
  const desk = s.resources(id, owner)
  writeFileSync(p('desks/E-101/files/details.txt'), 'First')
  assert.match(desk.references('@desk/details.txt'), /First/)
  assert.throws(() => desk.references('@desk/files/details.txt'), /already starts in files/)
  mkdirSync(p('desks/E-101/files/files'))
  writeFileSync(p('desks/E-101/files/files/details.txt'), 'Second')
  assert.match(desk.references('@desk/files/details.txt'), /Second/)
})

test('Checkpoint carries an eight-source assignment through a malformed request and replay', async (t) => {
  const { s, id, c, claim, context, p, send } = company(t)
  send({ type: 'task', owner, brief: 'Compare all eight color cards in the Library.' })
  const finish = async (line: string) => {
    const lease = claim()
    const observation = await s
      .resources(id, owner)
      .observe('W-1', lease, line, context().tools, new AbortController().signal)
    s.step(id, { type: 'finish', lease, output: line, observation, inputTokens: 100, outputTokens: 20 })
    return observation
  }
  for (let i = 1; i <= 8; i++) {
    if (i === 5) {
      assert.match(context().input, /unfinished/)
      const invalid = '@tools/plan notes\n@tools/files library/card2.md'
      assert.equal(await finish(invalid), formatRejection)
      assert(context().input.includes(formatRejection))
      assert(!context().input.includes(invalid))
      assert.equal(taskWindow(c().turns, 'W-1').limit, 6)
      await finish('@tools/plan Four confirmed. Check cards five through eight.')
      assert.equal(taskWindow(c().turns, 'W-1').limit, 12)
    }
    writeFileSync(p(`library/card${i}.md`), `Card ${i}`)
    assert(context().tools.files)
    await finish(`@tools/files library/card${i}.md`)
  }
  assert.match(context().input, /Four confirmed/)
  const lease = claim()
  s.step(id, {
    type: 'finish',
    lease,
    output: 'All eight are accounted for.',
    inputTokens: 100,
    outputTokens: 20,
  })
  assert.equal(validateSnapshot(c()).jobs[0].stage, 'complete')
  const changed = structuredClone(c())
  changed.turns[5].observation = 'forged'
  assert.throws(() => validateSnapshot(changed))
})

test('Task checkpoints cannot mint more steps from repeats, failures or metered API calls', () => {
  const rows: Company['turns'] = []
  const push = (response: string, observation: string, engine = model) => {
    rows.push({
      work: 'W-1',
      status: 'verified',
      model: engine,
      response,
      observation,
    } as (typeof rows)[number])
  }
  const plan = (n: number, engine = model) => {
    const command = `@tools/plan Next phase ${n}`
    push(command, planObservation(command), engine)
  }
  plan(1)
  push('@tools/files a', 'Unavailable. Try again.')
  plan(2)
  assert.equal(taskWindow(rows, 'W-1').limit, 6)
  push('@tools/files b', 'Evidence B')
  plan(3, `openai+env/test@${'a'.repeat(64)}`)
  assert.equal(taskWindow(rows, 'W-1').limit, 6)
  plan(4)
  assert.equal(taskWindow(rows, 'W-1').limit, 12)
  push('@tools/files b', 'Evidence B')
  plan(5)
  assert.equal(taskWindow(rows, 'W-1').limit, 12)
  for (let i = 6; i < 13; i++) {
    push(`@tools/files ${i}`, `Evidence ${i}`)
    plan(i)
  }
  assert.equal(taskWindow(rows, 'W-1').limit, 30)
})
