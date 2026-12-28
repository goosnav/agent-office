import assert from 'node:assert/strict'
import cp from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os, { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { hostedModel, isPlan, planModel } from '../src/core/source'
import type { Envelope } from '../src/core/types'
import { CodexFailure, codexResult, planInfer } from '../src/runner/plan'
import { Sources } from '../src/runner/sources'

const message = { type: 'item.completed', item: { type: 'agent_message', text: '{"status":"ready"}' } }
const usage = { input_tokens: 3370, cached_input_tokens: 3072, output_tokens: 21, reasoning_output_tokens: 6 }
function response(...items: unknown[]) {
  return [{ type: 'thread.started' }, { type: 'turn.started' }, ...items, { type: 'turn.completed', usage }]
    .map((e) => JSON.stringify(e))
    .join('\n')
}
test('Codex counts cached and reasoning tokens once and rejects tool or duplicate events', () => {
  assert.deepEqual(codexResult(response(message)), {
    inputTokens: 3370,
    outputTokens: 21,
    output: message.item.text,
  })
  const empty = codexResult(response(message).replace('"output_tokens":21', '"output_tokens":0'))
  assert.equal(empty.inputTokens, 3370)
  assert.equal(empty.outputTokens, 0)
  assert(empty.error && !empty.output)
  for (const other of [
    message,
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'command_execution' } },
    { type: 'error', message: 'secret' },
  ]) {
    const receipt = codexResult(response(other, message))
    assert.equal(receipt.inputTokens, 3370)
    assert(receipt.error && !receipt.output && !receipt.error.includes('secret'))
  }
  for (const broken of [
    '',
    `${response(message)}\n{}`,
    response(message).replace('3370', '-1'),
    response(message).replace('3370', '0').replace('"output_tokens":21', '"output_tokens":0'),
    response(message).replace('3370', String(Number.MAX_SAFE_INTEGER)),
    '{"secret":4}',
  ])
    assert.throws(
      () => codexResult(broken),
      /Codex (?:returned no events|stopped before|completed without valid token counts)/,
    )
})

test('Codex uses the verified last message and never dispatches progress text', () => {
  const progress = {
    type: 'item.completed',
    item: { type: 'agent_message', text: '@dismiss E-101 never execute progress' },
  }
  const items = [
    progress,
    { type: 'item.started', item: { type: 'todo_list' } },
    { type: 'item.updated', item: { type: 'todo_list' } },
    { type: 'item.completed', item: { type: 'todo_list' } },
    message,
  ]
  const events = `${JSON.stringify({ type: 'warning', message: 'private' })}\n${response(...items)}`
  assert.deepEqual(codexResult(events, `${message.item.text}\n`), {
    inputTokens: 3370,
    outputTokens: 21,
    output: message.item.text,
  })
  assert.equal(codexResult(events, progress.item.text).output, undefined)
  assert.equal(
    codexResult(response({ ...progress, item: { ...progress.item, phase: 'commentary' } }, message)).output,
    message.item.text,
  )
  assert.equal(
    codexResult(
      response(progress, { type: 'item.started', item: { type: 'mcp_tool_call' } }, message),
      message.item.text,
    ).output,
    undefined,
  )
  assert.throws(
    () => codexResult('{"type":"turn.failed","error":{"message":"usage limit private"}}'),
    /usage limit(?! private)/,
  )
  assert.throws(() => codexResult('{"type":"turn.completed"}'), /token counts/)
})

test('Codex terminal failures expose only a typed hint and the single turn receipt', () => {
  const pending = '@dismiss E-104 private'
  const partial = { type: 'item.completed', item: { type: 'agent_message', text: pending } }
  const raw = (...items: unknown[]) => items.map((item) => JSON.stringify(item)).join('\n')
  const start = [{ type: 'thread.started' }, { type: 'turn.started' }, partial]
  for (const [reason, failure] of [
    ['limit', { type: 'turn.failed', error: { message: 'usage limit private' } }],
    ['limit', { type: 'error', code: 'rate_limit_exceeded', message: 'private' }],
    ['authentication', { type: 'turn.failed', error: { code: 'authentication_error', message: 'private' } }],
    ['authentication', { type: 'error', message: 'Sign-in required private' }],
    ['model', { type: 'turn.failed', error: { message: 'Model private not supported' } }],
    ['model', { type: 'error', code: 'model_not_found', message: 'private' }],
  ] as const) {
    assert.throws(
      () => codexResult(raw(...start, { ...failure, usage }), pending),
      (error) => {
        assert(error instanceof CodexFailure)
        assert.equal(error.reason, reason)
        assert.deepEqual(error.usage, { inputTokens: 3370, outputTokens: 21 })
        assert.doesNotMatch(String(error) + JSON.stringify(error), /private|@dismiss/)
        return true
      },
    )
  }
  const other = {
    type: 'turn.failed',
    error: { message: 'private' },
    usage: { input_tokens: 52, output_tokens: 0 },
  }
  const rejected = codexResult(raw(...start, other), pending)
  assert.equal(rejected.inputTokens, 52)
  assert.equal(rejected.outputTokens, 0)
  assert(rejected.error && !rejected.output && !rejected.error.includes('private'))
  assert.throws(() => codexResult(raw({ type: 'error', code: 429 })), /failed turn without usage/)
})

test('Failed turns leave missing, invalid and ambiguous usage unresolved', () => {
  const failed = { type: 'turn.failed', error: { message: 'quota' } }
  const end = JSON.stringify({ ...failed, usage })
  for (const transcript of [
    ...[
      undefined,
      { input_tokens: 0, output_tokens: 0 },
      { input_tokens: 1 },
      { input_tokens: '1', output_tokens: 1 },
      { input_tokens: 2, output_tokens: -1 },
      { input_tokens: 2, output_tokens: 0.5 },
      { input_tokens: Number.MAX_SAFE_INTEGER, output_tokens: 1 },
    ].map((value) => JSON.stringify({ ...failed, usage: value })),
    `${response(message)}\n${end}`,
    `${end}\n${end}`,
    `{"type":"thread.started"}\n{"type":"turn.started"}\n{"type":"turn.started"}\n${end}`,
    `${JSON.stringify({ type: 'error', usage })}\n${end}`,
  ])
    assert.throws(
      () => codexResult(transcript),
      (error) => error instanceof CodexFailure && error.reason === 'limit' && error.usage === undefined,
    )
})

test('CLI is a separate connection type and cannot be authorized by an API or crafted model', async () => {
  const model = `codex+plan/default@${'a'.repeat(64)}`
  assert.deepEqual(planModel(model), { source: 'codex', name: 'default' })
  assert(!hostedModel(model))
  for (const tag of ['--version', '/private', 'a b', 'x/dir', 'a\nb', ''])
    assert(!isPlan(model.replace('default', tag)))
  const sources = new Sources()
  await assert.rejects(
    sources.prepare('session', { company: 'c', command: { type: 'bind', model, enabled: true } } as Envelope),
    /Test this CLI/,
  )
  await assert.rejects(
    sources.test('session', { source: 'codex', model: 'default', ticket: 'a'.repeat(48) }),
    /native CLI/,
  )
  await assert.rejects(sources.test('session', { source: 'ollama', model }), /local model/)
  await assert.rejects(sources.test('session', { source: 'codex', model: '--version' }), /model name/)
})

test('Native command is isolated, fenced on auth changes, and killed on abort', {
  skip: process.platform !== 'linux',
}, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'plan fixture '))
  const bin = join(home, '.local/bin')
  mkdirSync(bin, { recursive: true })
  const exe = join(bin, 'codex')
  const claude = join(bin, 'claude')
  const marker = join(home, 'worker.json')
  const identity = os.userInfo()
  const user = t.mock.method(os, 'userInfo', () => ({ ...identity, homedir: home }))
  let status = 'Logged in using ChatGPT',
    version = '0.172.0'
  const probe = t.mock.method(
    cp,
    'execFile',
    (
      file: string,
      args: string[],
      _options: unknown,
      done: (err: null, out: string, errout: string) => void,
    ) => {
      const v = args.at(-1) === '--version'
      if (file === claude || args.includes(claude)) {
        const login = {
          loggedIn: true,
          authMethod: 'claude.ai',
          subscriptionType: 'pro',
          email: 'user@example.invalid',
        }
        done(null, v ? '2.1.0 (Claude Code)' : JSON.stringify(login), '')
      } else done(null, v ? `codex-cli ${version}` : '', v ? '' : status)
      return { stdin: null }
    },
  )
  const originalSpawn = cp.spawn
  const launch = t.mock.method(
    cp,
    'spawn',
    (path: string, args: string[], opts: Parameters<typeof originalSpawn>[2]) => {
      assert(path === exe || path === claude)
      return originalSpawn(path, args, opts)
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    user.mock.restore()
    probe.mock.restore()
    launch.mock.restore()
    syncBuiltinESMExports()
    rmSync(home, { recursive: true, force: true })
  })
  writeFileSync(
    exe,
    `#!${process.execPath}
const fs=require('node:fs')
if(process.argv.includes('app-server')){
  const rl=require('node:readline').createInterface({input:process.stdin})
  rl.on('line',line=>{
    const {id}=JSON.parse(line)
    if(!id)return
    const account=fs.readFileSync(${JSON.stringify(join(home, 'account'))},'utf8')
    const result=id===1?{}:id===2?{account:{type:'chatgpt',email:account}}:{rateLimits:{primary:{usedPercent:account==='exhausted'?100:42}}}
    console.log(JSON.stringify({id,result}))
  })
}else{
const input=fs.readFileSync(0,'utf8')
const record={args:process.argv.slice(2),env:Object.keys(process.env),cwd:process.cwd(),pid:process.pid,input}
fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify(record))
if(input.startsWith('wait'))setInterval(()=>{},100)
else if(input.startsWith('partial')){console.log('{"type":"thread.started"}'); process.exitCode=1}
else if(input.startsWith('limit')){
  console.log(JSON.stringify({type:'turn.failed',error:{message:'quota private'},usage:{input_tokens:7,output_tokens:0}}))
  process.exitCode=1
}
else console.log(${JSON.stringify(response(message))})
if(input.startsWith('billable failure'))process.exitCode=1
}
`,
    { mode: 0o700 },
  )
  const sources = new Sources()
  const account = join(home, 'account')
  writeFileSync(account, 'first@example.invalid')
  const result = await sources.test('mine', { source: 'codex', model: 'default' })
  const details = () => JSON.parse(readFileSync(marker, 'utf8'))
  assert(details().input.includes('ready'))
  for (const key of [
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'NODE_OPTIONS',
    'CODEX_API_KEY',
    'OPENAI_BASE_URL',
    'AO_HOME',
  ])
    assert(!details().env.includes(key))
  assert(!existsSync(details().cwd))
  for (const flag of [
    '--ignore-user-config',
    '--ephemeral',
    '--output-last-message',
    '--sandbox',
    'read-only',
    'forced_login_method="chatgpt"',
    'features.shell_tool=false',
  ])
    assert(details().args.includes(flag))
  const selection = {
    company: 'co',
    command: { type: 'bind', model: result.model, enabled: true },
  } as Envelope
  await sources.prepare('mine', selection)
  await assert.rejects(sources.prepare('someone', selection), /Test this CLI/)
  const controller = new AbortController()
  let sent = 0
  const start = () =>
    planInfer(
      'codex',
      'default',
      'wait for this private input',
      controller.signal,
      () => {
        sent++
      },
      100,
      undefined,
      result.model,
    )
  status = 'Logged in using an API key'
  await assert.rejects(start(), /sign-in/)
  status = 'Logged in using ChatGPT'
  version = '0.173.1'
  await assert.rejects(start(), /installation changed/)
  assert.equal(sent, 0)
  version = '0.172.0'
  writeFileSync(account, 'second@example.invalid')
  await assert.rejects(start(), /account or installation changed/)
  writeFileSync(account, 'exhausted')
  await assert.rejects(start(), /allowance to reset/)
  assert.equal(sent, 0)
  writeFileSync(account, 'first@example.invalid')
  const processFailure = (input: string) =>
    planInfer('codex', 'default', input, controller.signal, () => {}, 100, undefined, result.model)
  const failed = (await processFailure('billable failure')).result
  assert.equal(failed.inputTokens, usage.input_tokens)
  assert.equal(failed.outputTokens, usage.output_tokens)
  assert(failed.error && !('output' in failed))
  await assert.rejects(processFailure('limit'), (error) => {
    assert(error instanceof CodexFailure)
    assert.equal(error.reason, 'limit')
    assert.deepEqual(error.usage, { inputTokens: 7, outputTokens: 0 })
    assert(!error.message.includes('private'))
    return true
  })
  await assert.rejects(
    processFailure('partial transcript'),
    /Codex (?:returned no events|stopped before|completed without valid token counts)/,
  )
  writeFileSync(
    claude,
    `#!${process.execPath}
require('node:fs').readFileSync(0)
console.log(JSON.stringify({type:'result',is_error:true,result:'sensitive failure',usage:{
  input_tokens:11,cache_creation_input_tokens:3,cache_read_input_tokens:2,output_tokens:0
}}))
process.exitCode=1
`,
    { mode: 0o700 },
  )
  const rejected = (await planInfer('claude', 'default', 'test', controller.signal, () => {}, 100)).result
  assert.equal(rejected.inputTokens, 16)
  assert.equal(rejected.outputTokens, 0)
  assert(rejected.error && !rejected.error.includes('sensitive') && !('output' in rejected))
  rmSync(marker)
  const pending = start()
  const done = assert.rejects(pending, /canceled/)
  try {
    for (let n = 0; n < 100 && !existsSync(marker); n++) await delay(20)
  } finally {
    controller.abort()
  }
  await done
  assert.equal(sent, 1)
  assert(!details().args.join('').includes('private input'))
  assert(!existsSync(details().cwd))
  assert.throws(() => process.kill(details().pid, 0), { code: 'ESRCH' })
  const release = await sources.prepare('mine', {
    ...selection,
    command: { ...selection.command, type: 'bind', model: result.model, enabled: false },
  } as Envelope)
  release?.()
  await assert.rejects(sources.prepare('mine', selection), /Test this CLI/)
})
