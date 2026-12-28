import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { bundleFiles } from '../src/browser/taskBundle'
import { planObservation, taskWindow } from '../src/core/adaptivePlan'
import { budgetState, preflightFailure } from '../src/core/budget'
import { taskToolName } from '../src/core/catalog'
import { digest } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { usageSummary } from '../src/core/usage'
import { workRead } from '../src/core/workReader'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

function office(t: TestContext, model = `test@${'a'.repeat(64)}`) {
  const root = mkdtempSync(join(os.tmpdir(), 'office-employee-tools-'))
  let store = new Store(root)
  const id = randomUUID()
  t.after(() => {
    store.close()
    rmSync(root, { force: true, recursive: true })
  })
  const c = () => store.get(id)
  store.apply({
    company: id,
    request: randomUUID(),
    expected: 0,
    command: {
      type: 'create',
      name: 'Studio',
      owner: 'Sam',
      zone: 'UTC',
      positions: 16,
      model,
      people: analysts.map((p) => ({ ...p, model })),
    },
  })
  store.apply({
    company: id,
    request: randomUUID(),
    expected: c().revision,
    command: {
      type: 'task',
      owner: 'E-101',
      brief: 'Prepare the requested materials.',
    },
  })
  const claim = () => {
    const lease = randomUUID()
    store.step(id, { type: 'claim', id: 'W-1', lease })
    return lease
  }
  const finish = (output: string, lease = claim(), observation?: string) =>
    store.step(id, { type: 'finish', lease, output, observation, inputTokens: 140, outputTokens: 40 })
  const path = (relative: string) => join(root, 'company-001', relative)
  return {
    get store() {
      return store
    },
    id,
    c,
    path,
    root,
    claim,
    finish,
    context: () => taskContext(store, c(), c().jobs[0], 5952),
    retry: () => ({
      company: id,
      request: randomUUID(),
      expected: c().revision,
      command: { type: 'retryTask', id: 'W-1' } as const,
    }),
    restart() {
      store.close()
      store = new Store(root)
      assert.deepEqual(store.issues(), [])
      return validateSnapshot(c())
    },
  }
}

test('Only the owner can copy the latest completed JS artifact, without executing, granting or overwriting', (t) => {
  const { store, id, finish, path, c } = office(t)
  const src = 'return input.trim()'
  const hash = digest(src)
  const install = () => store.addTool(id, 'F-3', hash)
  finish('@tools/save strip.js\nreturn input')
  const draft = finish(`@tools/save strip.js\n${src}`)
  assert.equal(taskToolName(draft, draft.files[2]), undefined)
  assert.throws(install)
  finish('@tools/save notes.md\nA few words.')
  const done = finish('Ready.')
  assert.equal(taskToolName(done, done.files[2]), 'strip.js')
  assert.equal(taskToolName(done, done.files[1]), undefined)
  for (const index of [0, 1, 3, 4]) {
    const f = done.files[index]
    assert.throws(() => store.addTool(id, f.id, f.digest))
  }
  assert.throws(() => store.addTool(id, 'F-3', 'a'.repeat(64)))
  assert.throws(() => store.addTool(id, '../outside', hash))
  const tool = path('tools/strip.js')
  const grant = path('desks/E-101/tools.txt')
  const before = readFileSync(grant, 'utf8')
  assert(!existsSync(tool))
  writeFileSync(path('desks/E-101/files/F-3-output-strip.js.txt'), 'modified desk projection')
  install()
  assert.equal(readFileSync(tool, 'utf8'), src)
  assert.equal(readFileSync(grant, 'utf8'), before)
  assert(!store.resources(id, 'E-101').taskTools().names.includes('@tools/strip.js'))
  assert.equal(store.catalog(id, 'tools', []).entries.find((item) => item.name === 'strip.js')?.digest, hash)
  assert.equal(c().revision, done.revision)
  writeFileSync(tool, 'owner version')
  assert.throws(install)
  assert.equal(readFileSync(tool, 'utf8'), 'owner version')
})

test('Tools reject oversize artifacts, repository destinations and mismatched workspaces', (t) => {
  const { store, id, finish, path } = office(t)
  const src = 'x'.repeat(14000)
  finish(`@tools/save large.js\n${src}`)
  finish(`@tools/append large.js\n${src}`)
  finish(`@tools/append large.js\n${src}`)
  finish('@tools/save valid.js\nreturn 3')
  finish('Ready.')
  assert.throws(() => store.addTool(id, 'F-4', digest(src.repeat(3))))
  const install = () => store.addTool(id, 'F-5', digest('return 3'))
  mkdirSync(path('tools/.git'))
  assert.throws(install, /repository/)
  rmSync(path('tools/.git'), { recursive: true })
  writeFileSync(path('.company-id'), randomUUID())
  assert.throws(install, /workspace/)
  assert(!existsSync(path('tools/valid.js')))
})

function stylePlugin(t: TestContext, { root, store, id, path }: ReturnType<typeof office>) {
  const user = os.userInfo()
  const home = join(root, 'user')
  const mock = t.mock.method(os, 'userInfo', () => ({ ...user, homedir: home }))
  syncBuiltinESMExports()
  t.after(() => {
    mock.mock.restore()
    syncBuiltinESMExports()
  })
  const folder = join(home, '.codex', 'plugins', 'cache', 'test', 'editor', '1.0.0')
  mkdirSync(join(folder, '.codex-plugin'), { recursive: true })
  mkdirSync(join(folder, 'skills', 'style'), { recursive: true })
  const guide = 'Write in plain English.'
  const skill = join(folder, 'skills', 'style', 'SKILL.md')
  writeFileSync(join(home, '.codex', 'config.toml'), '[plugins."editor@test"]\nenabled = true')
  writeFileSync(join(folder, '.codex-plugin', 'plugin.json'), '{"name":"editor","version":"1.0.0"}')
  writeFileSync(skill, guide)
  const item = store.catalog(id, 'plugins', []).plugins?.[0]
  assert(item)
  const grant = path('desks/E-101/tools.txt')
  const command = `@tools/plugin ${item.id}`
  const permission = `plugin ${item.digest} ${item.id}`
  return { skill, guide, grant, command, permission, item }
}

test('Only a pinned desk can request plugin pages, and revocation also stops continuations', async (t) => {
  const f = office(t)
  const { store, id, claim, finish, context } = f
  const { skill, guide, grant, command, permission, item } = stylePlugin(t, f)
  const desk = store.resources(id, 'E-101')
  const peer = store.resources(id, 'E-102')
  const lease = claim()
  const initial = context()
  assert(!initial.tools.names.includes('@tools/plugin'))
  writeFileSync(grant, permission)
  const { tools, input } = context()
  assert(tools.names.includes('@tools/plugin'))
  assert(!input.includes(guide))
  assert(!peer.taskTools().names.includes('@tools/plugin'))
  assert(!desk.taskTools(false).names.includes('@tools/plugin'))
  const signal = new AbortController().signal
  const call = (text: string) => desk.observe('W-1', lease, text, tools, signal)
  await assert.rejects(desk.observe('W-1', lease, command, initial.tools, signal))
  await assert.rejects(peer.observe('W-1', lease, command, tools, signal))
  await assert.rejects(desk.observe('W-1', lease, command, desk.consultationTools(peer, [], true), signal))
  assert.equal(await call('@tools/plugin list'), item.id)
  await assert.rejects(call(`${command}#2`))
  await assert.rejects(call(`${command}/../other`))
  const observation = await call(command)
  assert(observation)
  assert.equal(JSON.parse(observation).text, guide)
  finish(command, lease, observation)
  const next = context()
  assert(next.input.includes(guide))
  writeFileSync(grant, '')
  await assert.rejects(call(command))
  assert.throws(context, /access changed/)
  await assert.rejects(desk.observe('W-1', lease, 'Final', next.tools, signal))
  writeFileSync(grant, permission)
  writeFileSync(skill, 'changed')
  assert.throws(context, /unavailable/)
  await assert.rejects(call(command))
})

test('T11, T20 · retry after a plugin update fences old plans and drafts through restart', async (t) => {
  const f = office(t)
  const { skill, guide, grant, command, permission } = stylePlugin(t, f)
  writeFileSync(grant, permission)
  const read = async () => {
    const lease = f.claim()
    const desk = f.store.resources(f.id, 'E-101')
    const observation = await desk.observe(
      'W-1',
      lease,
      command,
      f.context().tools,
      new AbortController().signal,
    )
    assert(observation)
    f.finish(command, lease, observation)
  }
  await read()
  const plan = '@tools/plan Apply earlier guidance and prepare notes.'
  f.finish(plan, f.claim(), planObservation(plan))
  f.finish('@tools/save notes.md\nOld working copy.')
  const interrupted = f.claim()
  const old = f.restart()
  assert.equal(old.jobs[0].stage, 'blocked')
  assert.equal(old.turns.at(-1)?.status, 'unknown')
  const quota = taskWindow(old.turns, 'W-1')
  const usage = usageSummary(old)
  const pending = budgetState(old, Date.now()).pending
  assert(pending)
  const updated = 'Write with short paragraphs.'
  writeFileSync(skill, updated)
  writeFileSync(grant, permission.replace(digest(guide), digest(updated)))
  const input = f.retry()
  const { receipt } = f.store.apply(input)
  const retried = f.restart()
  assert.match(retried.events.at(-1)?.description ?? '', /access changed/i)
  assert.deepEqual(retried.turns, old.turns)
  assert.deepEqual(retried.files, old.files)
  assert.deepEqual(taskWindow(retried.turns, 'W-1'), quota)
  assert.deepEqual(usageSummary(retried), usage)
  assert.equal(budgetState(retried, Date.now()).pending, pending)
  assert.deepEqual(f.store.apply(input).receipt, receipt)
  assert.equal(f.c().revision, retried.revision)
  assert.match(f.context().input, /Access changed/)
  assert.doesNotMatch(f.context().input, /plain English|earlier guidance|Old working copy/)
  assert.match(workRead(retried, 'E-101', '@tools/work W-1 F-2'), /^Unavailable/)
  const denied = f.finish('@tools/append notes.md\nAccidental append.')
  assert.match(denied.turns.at(-1)?.observation ?? '', /not saved/)
  await read()
  assert(f.context().input.includes(updated))
  f.finish('@tools/save notes.md\nCurrent edition.')
  f.finish('Late stale answer.', interrupted)
  assert.equal(f.c().turns[3].response, undefined)
  f.finish('Ready.')
  const done = f.restart()
  assert.equal(done.jobs[0].stage, 'complete')
  assert.equal(done.files[1].body, 'Old working copy.')
  assert.deepEqual(
    bundleFiles(done, done.jobs[0]).map((file) => file.body),
    ['Current edition.'],
  )
})

test('Retry keeps an authorized plugin checkpoint and rechecks it before the next generation', async (t) => {
  const f = office(t)
  const { grant, guide, permission, command } = stylePlugin(t, f)
  writeFileSync(grant, permission)
  const lease = f.claim()
  const desk = f.store.resources(f.id, 'E-101')
  const page = await desk.observe('W-1', lease, command, f.context().tools, new AbortController().signal)
  assert(page)
  f.finish(command, lease, page)
  f.finish('@tools/save notes.md\nRetain this draft.')
  const next = f.claim()
  writeFileSync(grant, '')
  assert.throws(f.context, /Plugin access changed/)
  f.store.step(f.id, preflightFailure(next, 'Plugin access changed.'))
  writeFileSync(grant, permission)
  f.store.apply(f.retry())
  f.restart()
  assert.equal(f.c().jobs[0].contextBreaks, undefined)
  assert(f.context().input.includes(guide))
  assert.match(f.context().input, /Retain this draft/)
  writeFileSync(grant, '')
  assert.throws(f.context, /Plugin access changed/)
})

test('Revoking Shopify while an employee works permits retry without restoring access or old results', (t) => {
  const f = office(t, `codex+plan/test@${'b'.repeat(64)}`)
  const shopify = (enabled: boolean) =>
    f.store.apply({
      company: f.id,
      request: randomUUID(),
      expected: f.c().revision,
      command: { type: 'shopify', id: 'E-101', enabled },
    })
  shopify(true)
  f.finish('@tools/shopify counts', f.claim(), 'Shopify · counts · quoted data only\nOld counts.')
  f.claim()
  shopify(false)
  assert.equal(f.c().jobs[0].stage, 'blocked')
  f.store.apply(f.retry())
  f.restart()
  assert(!f.context().tools.names.includes('@tools/shopify'))
  assert.doesNotMatch(f.context().input, /Old counts/)
  shopify(true)
  assert(!f.context().input.includes('Old counts'))
  f.finish('No counts confirmed.')
  assert.equal(f.restart().jobs[0].stage, 'complete')
})
