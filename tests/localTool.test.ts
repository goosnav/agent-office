import assert from 'node:assert/strict'
import { type ChildProcess, execFileSync } from 'node:child_process'
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { runLocalTool } from '../src/runner/localTool'

const run = (source: string, input = '') => runLocalTool(source, input, new AbortController().signal)
const linux =
  process.platform === 'linux' &&
  process.arch === 'x64' &&
  process.versions.node.startsWith('24.') &&
  existsSync('/usr/bin/bwrap') &&
  existsSync('/usr/bin/prlimit')

test('a revoked call never launches or exposes the cancellation reason', async () => {
  await assert.rejects(runLocalTool('return input', 'ignored', AbortSignal.abort(new Error('private'))), {
    name: 'AbortError',
    message: 'Local tool canceled.',
  })
})

test('unavailable isolation never falls back to running the source on the host', async (t) => {
  if (linux) t.mock.property(process, 'platform', 'darwin')
  await assert.rejects(run('return "unprotected"'), /sandbox unavailable/)
})

test('approved JavaScript receives one string, with no code or shell interpretation of the input', {
  skip: !linux,
}, async () => {
  assert.equal(await run('return input.trim().toUpperCase()', '  Monday\n'), 'MONDAY')
  const value = '📦 " \\ \n return 1 // $(echo hello) ;'
  assert.equal(await run('return input', value), value)
  const reduce = 'const rows = JSON.parse(input); return String(rows.reduce((n,x)=> n+x,0))'
  assert.equal(await run(reduce, '[2,4,6]'), '12')
  assert.equal(await run('globalThis.privateNote = input; return "ok"', 'scoped'), 'ok')
  assert.equal(await run('return typeof globalThis.privateNote'), 'undefined')
})

test('host process, secrets, files, network, workers, generated code and WebAssembly are unavailable', {
  skip: !linux,
}, async () => {
  const capabilities = [
    'process',
    'require',
    'module',
    'Buffer',
    'fetch',
    'WebSocket',
    'Worker',
    'WebAssembly',
    'console',
    '__dirname',
  ]
  const result = await run(`return [${capabilities.map((name) => `typeof ${name}`).join(',')}].join(',')`)
  assert.equal(result, capabilities.map(() => 'undefined').join(','))
  for (const source of [
    'return process.env.HOME',
    'return require("node:fs").readFileSync("/etc/hostname","utf8")',
    'return typeof require("node:net").connect',
    'return Function("return 42")()',
    'throw new Error(input)',
  ])
    await assert.rejects(run(source, 'private'), {
      message: 'The local tool threw an error. Check its input and approved code.',
    })
  await assert.rejects(run('return = secret'), /Invalid local tool syntax/)
})

test('limits count UTF-8 bytes and reject malformed text or asynchronous results', {
  skip: !linux,
}, async () => {
  const source = 'return input.slice(0,1024)'.padEnd(32768)
  assert.equal(await run(source, '📦'.repeat(2048)), '📦'.repeat(512))
  assert.equal(await run('return input', '📦'.repeat(1024)), '📦'.repeat(1024))
  for (const body of [`${source} `, ' ', 'return "\0"', '\ud800']) await assert.rejects(run(body), /32 KiB/)
  for (const value of ['📦'.repeat(2049), 'bad\0', '\udc00'])
    await assert.rejects(run('return input', value), /8 KiB/)
  for (const body of [
    'return 10',
    'return Promise.resolve("pending")',
    'return "  "',
    String.raw`return "\0"`,
    String.raw`return "\ud800"`,
    'return input',
  ])
    await assert.rejects(run(body, '📦'.repeat(1025)), /4 KiB/)
})

test('the sandbox terminates a busy or oversized script and remains reusable', {
  skip: !linux,
  timeout: 10000,
}, async () => {
  await assert.rejects(run('return String(new ArrayBuffer(256*1024*1024).byteLength)'), /threw|limit/)
  await assert.rejects(run('for(;;) {}'), /limit/)
  assert.equal(await run('return "ready"'), 'ready')
})

test('canceling a running process discards output, releases it, and leaves concurrent calls alone', {
  skip: !linux,
  timeout: 6000,
}, async () => {
  const controller = new AbortController()
  const busy = runLocalTool('for(;;) {}', '', controller.signal)
  const other = run('return input', 'intact')
  const timer = setTimeout(() => controller.abort(), 100)
  try {
    await assert.rejects(busy, { name: 'AbortError' })
    assert.equal(await other, 'intact')
  } finally {
    clearTimeout(timer)
  }
})

test('the native sandbox itself has an empty read-only root except for its runtime, isolated network and no secrets', {
  skip: !linux,
}, async () => {
  const calls: ChildProcess[] = []
  const watch = (message: unknown) => calls.push((message as { process: ChildProcess }).process)
  subscribe('child_process', watch)
  try {
    assert.equal(await run('return "approved-" + input', 'probe-value'), 'approved-probe-value')
  } finally {
    unsubscribe('child_process', watch)
  }
  assert.equal(calls.length, 1)
  const [child] = calls
  assert.equal(child.spawnfile, '/usr/bin/prlimit')
  const args = child.spawnargs
  assert(!args.some((arg) => arg.includes('probe-value') || arg.includes('approved-')))
  assert(args.includes('/usr/bin/bwrap') && args.includes('--die-with-parent'))
  const launch = args.lastIndexOf('/node')
  assert(launch > 0 && args[launch - 1] === '--')
  // Inspect the same native boundary with a fixed diagnostic instead of
  // the JS host. No company data, script or environment is passed to it.
  const diagnostic = `
    const os = require('node:os')
    const fs = require('node:fs')
    let write
    try { fs.accessSync('/', fs.constants.W_OK) } catch (e) { write = e.code }
    console.log(JSON.stringify({
      root: fs.readdirSync('/').sort(),
      libs: fs.readdirSync('/lib/x86_64-linux-gnu').sort(),
      loader: fs.readdirSync('/lib64'),
      write, cwd:process.cwd(), env:process.env, hostname:os.hostname(),
      devices:Object.keys(os.networkInterfaces()),
    }))
  `
  const record = execFileSync(
    child.spawnfile,
    [...args.slice(1, launch + 1), '--jitless', '-e', diagnostic],
    {
      cwd: '/',
      env: { AO_FAKE_SECRET: 'discard' },
      timeout: 3000,
      encoding: 'utf8',
    },
  )
  assert.deepEqual(JSON.parse(record), {
    root: ['lib', 'lib64', 'node'],
    libs: ['libc.so.6', 'libdl.so.2', 'libgcc_s.so.1', 'libm.so.6', 'libpthread.so.0', 'libstdc++.so.6'],
    loader: ['ld-linux-x86-64.so.2'],
    write: 'EROFS',
    cwd: '/',
    env: { PWD: '/' },
    hostname: 'isolated',
    devices: ['lo'],
  })
})
