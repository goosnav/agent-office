import assert from 'node:assert/strict'
import cp from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os, { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { type TestContext, test } from 'node:test'
import { planAccount } from '../src/runner/codexAccount'
import { planInfer, prepareCodex } from '../src/runner/plan'
import { Sources } from '../src/runner/sources'

const account = { type: 'chatgpt', email: 'worker@example.invalid', workspaceName: 'Studio' }
const available = { usedPercent: 20 }
const now = Date.UTC(2026, 11, 1)
const soon = now / 1000 + 3600
const full = { usedPercent: 100, resetsAt: soon }

function limit(rateLimits: object, ordinaryUsageAllowed?: unknown) {
  const transcript = [{}, { account }, { ordinaryUsageAllowed, rateLimits }]
    .map((result, i) => JSON.stringify({ id: i + 1, result }))
    .join('\n')
  return planAccount(transcript, now).limit
}

test('Only exhausted regular Codex windows determine a reset, in Unix seconds', () => {
  assert.equal(limit({ primary: available }), undefined)
  assert.equal(limit({ primary: available, secondary: null }, true), undefined)
  const quota = { reason: 'quota', until: soon * 1000 }
  assert.deepEqual(limit({ primary: full, secondary: available }, false), quota)
  assert.deepEqual(limit({ primary: available, secondary: full }), quota)
  assert.deepEqual(limit({ primary: full, secondary: { ...full, resetsAt: soon - 50 } }), quota)
  assert.deepEqual(limit({ primary: { ...full, resetsAt: soon - 50 }, secondary: full }), quota)
  for (const resetsAt of [undefined, null, 'tomorrow', now / 1000, 0, soon + 0.5, Number.MAX_SAFE_INTEGER])
    assert.deepEqual(limit({ primary: full, secondary: { ...full, resetsAt } }, false), { reason: 'quota' })
})

test('Permissions, spending controls, and ambiguous reports cannot schedule automatic recovery', () => {
  const blocked = { reason: 'restricted' }
  for (const bad of [false, null, 'yes', 1]) assert.deepEqual(limit({ primary: available }, bad), blocked)
  assert.deepEqual(limit({ primary: full }, true), blocked)
  for (const invalid of [
    {},
    { primary: { usedPercent: -2 } },
    { primary: available, secondary: {} },
    { primary: full, secondary: { usedPercent: '100' } },
    { primary: full, spendControlReached: true },
    { primary: full, rateLimitReachedType: 'workspace_owner_credits_depleted' },
    { primary: available, rateLimitReachedType: 'rate_limit_reached' },
    { primary: full, individualLimit: { remainingPercent: 0, resetsAt: soon } },
    { primary: available, individualLimit: { usedPercent: 100, resetsAt: soon } },
    { individualLimit: available },
  ])
    assert.deepEqual(limit(invalid), blocked)
})

// No native process, user account or provider. The metadata and generation
// streams have separate input logs so a prompt sent during the check is visible.
function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'ao-codex-'))
  const path = join(home, '.local/bin/codex')
  mkdirSync(join(home, '.local/bin'), { recursive: true })
  writeFileSync(path, '', { mode: 0o700 })
  const user = os.userInfo()
  const owner = t.mock.method(os, 'userInfo', () => ({ ...user, homedir: home }))
  const settings = {
    account: { ...account },
    usage: { rateLimits: { primary: available }, ordinaryUsageAllowed: true } as object,
    status: undefined as object | undefined,
    spawnCode: '',
    protocolError: false,
    interrupt: undefined as (() => void) | undefined,
  }
  const probe = t.mock.method(
    cp,
    'execFile',
    (
      _file: string,
      args: string[],
      _options: unknown,
      done: (error: object | undefined, stdout: string, stderr: string) => void,
    ) => {
      const version = args.at(-1) === '--version'
      done(settings.status, version ? 'codex-cli 0.172.0' : '', version ? '' : 'Logged in using ChatGPT')
      return { stdin: null }
    },
  )
  const prompts: string[] = []
  const probes: string[][] = []
  const dirs: string[] = []
  const launch = t.mock.method(cp, 'spawn', (exe: string, args: string[], options: { cwd: string }) => {
    assert.equal(exe, path)
    dirs.push(options.cwd)
    if (settings.spawnCode) throw Object.assign(Error('private error'), { code: settings.spawnCode })
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill() {
        queueMicrotask(() => child.emit('close', null))
      },
    })
    queueMicrotask(() => child.emit('spawn'))
    if (args.includes('app-server')) {
      const methods: string[] = []
      probes.push(methods)
      const lines = createInterface({ input: child.stdin })
      lines.on('line', (line) => {
        const { id, method, params } = JSON.parse(line)
        methods.push(method)
        if (method === 'account/read') assert.deepEqual(params, { refreshToken: false })
        if (method === 'account/rateLimits/read') assert.deepEqual(params, {})
        if (id === undefined) return
        if (settings.interrupt) return settings.interrupt()
        const result = id === 1 ? {} : id === 2 ? { account: settings.account } : settings.usage
        child.stdout.write(`${JSON.stringify({ id: settings.protocolError ? 4 : id, result })}\n`)
      })
    } else {
      let prompt = ''
      child.stdin.on('data', (bytes) => {
        prompt += bytes
      })
      child.stdin.on('end', () => {
        prompts.push(prompt.trim())
        const text = JSON.stringify({ status: 'ready' })
        for (const event of [
          { type: 'thread.started' },
          { type: 'turn.started' },
          { type: 'item.completed', item: { type: 'agent_message', text } },
          { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 4 } },
        ])
          child.stdout.write(`${JSON.stringify(event)}\n`)
      })
    }
    child.stdin.on('end', () => {
      child.stdout.end()
      child.stderr.end()
      child.emit('close', 0)
    })
    return child
  })
  syncBuiltinESMExports()
  t.after(() => {
    for (const mock of [launch, probe, owner]) mock.mock.restore()
    syncBuiltinESMExports()
    rmSync(home, { recursive: true, force: true })
    assert(dirs.every((dir) => !existsSync(dir)))
  })
  const sources = new Sources()
  const connect = async (model = 'default') => (await sources.test('work', { source: 'codex', model })).model
  return { settings, prompts, probes, path, connect }
}

const linux = { skip: process.platform !== 'linux' }
test('Exhaustion matches aliases only for the verified login, version and installation', linux, async (t) => {
  const { settings, connect, prompts } = fixture(t)
  const model = await connect()
  const alias = await connect('other')
  const signal = new AbortController().signal
  const until = Math.ceil(Date.now() / 1000) + 300
  settings.usage = { ordinaryUsageAllowed: false, rateLimits: { primary: { ...full, resetsAt: until } } }
  const issue = await prepareCodex('default', model, signal)
  assert(!issue.ready)
  assert.equal(issue.reason, 'quota')
  assert.equal(issue.until, until * 1000)
  assert(issue.matches(model) && issue.matches(alias))
  assert(!issue.matches(model.replace('default', 'other')))
  assert(!issue.matches(alias.replace('codex', 'claude')))
  assert(!JSON.stringify(issue).includes(account.email))
  await assert.rejects(connect(), /allowance to reset/)
  settings.account.workspaceName = 'Other studio'
  const changed = await prepareCodex('default', model, signal)
  assert(!changed.ready && changed.reason === 'connection' && !changed.until)
  assert(changed.matches(model) && !changed.matches(alias))
  assert.equal(prompts.length, 2)
})

test(
  'The prompt is dispatched only once, without another probe, after the path is rechecked',
  linux,
  async (t) => {
    const { settings, connect, prompts, probes, path } = fixture(t)
    const model = await connect()
    const signal = new AbortController().signal
    const check = () => prepareCodex('default', model, signal)
    const ready = await check()
    assert(ready.ready)
    assert.deepEqual(probes[1], ['initialize', 'initialized', 'account/read', 'account/rateLimits/read'])
    assert.equal(prompts.length, 1)
    let started = 0
    const begin = () => {
      started++
    }
    const infer = () => ready.infer('private task', signal, begin, 100)
    const result = await infer()
    assert.equal(result.output, '{"status":"ready"}')
    assert.equal(result.outputTokens, 4)
    await assert.rejects(infer(), /already used/)
    assert.deepEqual(prompts.slice(1), ['private task'])
    assert.equal(probes.length, 2)
    settings.usage = { ordinaryUsageAllowed: false, rateLimits: { primary: available } }
    const denied = await check()
    assert(!denied.ready && denied.reason === 'restricted')
    await assert.rejects(planInfer('codex', 'default', 'blocked', signal, begin, 100), /access/)
    settings.usage = { ordinaryUsageAllowed: true, rateLimits: { primary: available } }
    const prepared = await check()
    assert(prepared.ready)
    rmSync(path)
    await assert.rejects(prepared.infer('stale', signal, begin, 100), /changed/)
    assert.equal(started, 1)
    assert.equal(prompts.length, 2)
  },
)

test('Only a status or metadata timeout or spawn EAGAIN can retry a preflight', linux, async (t) => {
  const { settings, connect, prompts } = fixture(t)
  const model = await connect()
  const alias = await connect('other')
  const check = async (expected: string, signal = new AbortController().signal) => {
    const issue = await prepareCodex('default', model, signal)
    assert(!issue.ready)
    assert.equal(issue.reason, expected)
    assert(issue.matches(model) && !issue.matches(alias))
    assert.equal(issue.until, undefined)
  }
  settings.status = { code: 'ETIMEDOUT' }
  await check('timeout')
  settings.status = { code: null, killed: true, signal: 'SIGKILL' }
  await check('timeout')
  settings.status = { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true, signal: 'SIGKILL' }
  await check('connection')
  settings.status = undefined
  settings.spawnCode = 'EAGAIN'
  await check('timeout')
  settings.spawnCode = 'ENOENT'
  await check('connection')
  settings.spawnCode = ''
  settings.protocolError = true
  await check('connection')
  settings.protocolError = false
  const caller = new AbortController()
  settings.interrupt = () => caller.abort()
  await check('connection', caller.signal)
  const deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  settings.interrupt = () => deadline.abort()
  await check('timeout')
  assert.equal(prompts.length, 2)
})
