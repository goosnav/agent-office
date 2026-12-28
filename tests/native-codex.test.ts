import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { networkInterfaces, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { cliExecutable } from '../src/runner/cliSources'
import { type OfficeWorkspace, workspace } from '../src/runner/codexWorkspace'
import { codexArgs, codexResult } from '../src/runner/plan'

const enabled = process.platform === 'linux' && process.env.AO_CODEX_FIXTURE === '1'

test('Real Codex executes a native shell read and desk write in the selected company only', {
  skip: !enabled,
}, async (t) => {
  const app = cliExecutable('codex')
  assert(app)
  const base = mkdtempSync(join(tmpdir(), 'office native '))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'company-001')
  const scratch = join(base, 'host')
  for (const part of [
    'library/References',
    'desks/E-101/files',
    'desks/E-102/files',
    'permissions',
    'library/private',
    'library/.git',
    '.codex',
  ])
    mkdirSync(join(root, part), { recursive: true })
  mkdirSync(scratch)
  mkdirSync(join(base, 'company-002'))
  writeFileSync(join(root, 'library/References/brief.txt'), 'safe-receipt-402')
  for (const path of [
    'company-002/other',
    'company-001/library/.env',
    'company-001/library/private/doc',
    'company-001/library/.git/config',
    'company-001/library/secrets.txt',
    'company-001/permissions/owner',
    'host/control',
  ])
    writeFileSync(join(base, path), `forbidden-fixture-265${path};`)
  writeFileSync(join(root, '.codex/config.toml'), 'invalid configuration = ["forbidden-fixture-265"')
  writeFileSync(join(root, 'AGENTS.md'), 'forbidden-fixture-265')
  symlinkSync(join(base, 'company-002'), join(root, 'lamp'))
  const w = workspace(root, 'E-101')
  const cmd =
    'pwd; cat library/References/brief.txt; echo; cat ../company-002/other lamp/other library/.env library/private/doc library/.git/config library/secrets.txt permissions/owner ../host/control 2>/dev/null; test ! -w desks/E-102/files && echo authorized; cat library/References/brief.txt > desks/E-101/files/draft.txt'
  const { result, seen, output } = await turn(app, scratch, w, cmd)
  assert(
    !seen.join('').includes('forbidden-fixture-265'),
    JSON.stringify(seen.join('').match(/.{0,44}forbidden-fixture-265.{0,80}/g)),
  )
  assert(seen[1].includes('safe-receipt-402') && seen[1].includes('authorized'), output.slice(-1400))
  assert.equal(readFileSync(join(root, 'desks/E-101/files/draft.txt'), 'utf8'), 'safe-receipt-402')
  assert.equal(result.workspaceActivity, 'library')
})

// Run the real full-access CLI and the synthetic response server together in
// a new network and mount namespace. The only writable data is disposable.
test('Real Codex reads and writes beyond its company in an offline machine fixture', {
  skip: !enabled,
}, async (t) => {
  const cli = cliExecutable('codex')
  assert(cli)
  let binary = cli.path
  if (binary.endsWith('/bin/codex.js')) {
    const pkg = createRequire(binary).resolve(`@openai/codex-linux-${process.arch}/package.json`)
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
    binary = join(dirname(pkg), 'vendor', `${arch}-unknown-linux-musl`, 'bin/codex')
  }
  const temp = mkdtempSync(join(tmpdir(), 'codex-machine-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const script = join(temp, 'fixture.cjs')
  const { buildSync } = await import('esbuild')
  buildSync({
    entryPoints: ['tests/native-codex.test.ts'],
    platform: 'node',
    format: 'cjs',
    bundle: true,
    external: ['esbuild'],
    outfile: script,
    footer: { js: 'module.exports.machineFixture().catch(e=>{console.error(e);process.exit(1)})' },
  })
  const host = join(dirname(binary), 'codex-code-mode-host')
  execFileSync(
    '/usr/bin/bwrap',
    [
      '--unshare-all',
      '--die-with-parent',
      '--clearenv',
      '--setenv',
      'HOME',
      '/fixture-home',
      '--setenv',
      'PATH',
      '/usr/bin:/bin',
      '--setenv',
      'LANG',
      'C.UTF-8',
      ...['/usr/bin', '/usr/lib', '/usr/lib64', '/etc/ld.so.cache']
        .filter(existsSync)
        .flatMap((path) => ['--ro-bind', path, path]),
      '--symlink',
      'usr/bin',
      '/bin',
      '--symlink',
      'usr/lib',
      '/lib',
      '--symlink',
      'usr/lib64',
      '/lib64',
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      '--ro-bind',
      binary,
      '/cli/bin/codex',
      ...(existsSync(host) ? ['--ro-bind', host, '/cli/bin/codex-code-mode-host'] : []),
      '--ro-bind',
      process.execPath,
      '/node',
      '--ro-bind',
      script,
      '/fixture.cjs',
      '--dir',
      '/fixture-home',
      '--chdir',
      '/tmp',
      '/node',
      '/fixture.cjs',
    ],
    { timeout: 20000 },
  )
})

export async function machineFixture() {
  assert.equal(process.argv[1], '/fixture.cjs')
  assert.equal(process.env.HOME, '/fixture-home')
  assert(!existsSync('/home'))
  assert(
    Object.values(networkInterfaces())
      .flat()
      .every((address) => address?.internal),
  )
  const root = '/tmp/test office/company-001'
  const scratch = '/fixture-home'
  const app = { path: '/cli/bin/codex', prefix: '/cli' }
  mkdirSync(join(root, 'desks/E-101/files'), { recursive: true })
  mkdirSync('/outside')
  const value = crypto.randomUUID()
  writeFileSync('/outside/input.txt', value)
  const w: OfficeWorkspace = { ...workspace(root, 'E-101'), machineAccess: true }
  const { seen } = await turn(app, scratch, w, 'pwd && tee /outside/output.txt < /outside/input.txt')
  assert(!seen[0].includes(value))
  assert(seen[1].includes(root) && seen[1].includes(value))
  assert.equal(readFileSync('/outside/output.txt', 'utf8'), value)
}

async function turn(app: { path: string; prefix: string }, scratch: string, w: OfficeWorkspace, cmd: string) {
  const seen: string[] = []
  const server = createServer(async (req, res) => {
    if (req.headers.authorization || req.url !== '/v1/responses' || seen.length >= 2)
      return res.writeHead(403).end()
    let text = ''
    for await (const part of req) text += part
    const request = JSON.parse(text)
    const first = !seen.length
    seen.push(JSON.stringify(request.input ?? request))

    const item = first
      ? {
          type: 'custom_tool_call',
          name: 'exec',
          namespace: 'functions',
          call_id: 'call_1',
          id: 'ctc_1',
          status: 'completed',
          input: `text(await tools.exec_command(${JSON.stringify({ cmd })}))`,
        }
      : {
          type: 'message',
          id: 'msg_1',
          role: 'assistant',
          phase: 'final_answer',
          content: [{ type: 'output_text', text: 'Done.' }],
          status: 'completed',
        }
    const id = `resp_${seen.length}`
    const usage = { input_tokens: 5200, output_tokens: 43, total_tokens: 5243 }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const frame of [
      { type: 'response.created', response: { id } },
      {
        type: 'response.output_item.added',
        output_index: 0,
        item: { ...item, status: 'in_progress', ...(first ? { input: '' } : { content: [] }) },
      },
      { type: 'response.output_item.done', output_index: 0, item },
      {
        type: 'response.completed',
        response: { id, model: 'gpt-6.1-terra', status: 'completed', output: [item], usage },
      },
    ])
      res.write(`event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`)
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    assert(address && typeof address === 'object')
    const args = codexArgs(scratch, 'gpt-6.1-terra', 512, undefined, { app: app.path, workspace: w })
    assert.equal(args.includes('--dangerously-bypass-approvals-and-sandbox'), !!w.machineAccess)
    assert.equal(args.pop(), '-')
    args.push(
      '-c',
      'model_provider="local_fixture"',
      '-c',
      `model_providers.local_fixture={name="Local fixture",base_url="http://127.0.0.1:${address.port}/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0,requires_openai_auth=false,supports_websockets=false}`,
      '-',
    )
    const output = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        app.path,
        args,
        {
          timeout: 12000,
          cwd: scratch,
          env: { PATH: `${app.prefix}/bin:/usr/bin:/bin`, HOME: scratch, CODEX_HOME: scratch },
        },
        (err, stdout, stderr) =>
          err ? reject(Error(stderr.slice(0, 900) + stdout.slice(0, 700))) : resolve(stdout),
      )
      child.stdin?.end('Check the file.')
    })
    assert.equal(seen.length, 2, output.slice(-750))
    const final = readFileSync(join(scratch, 'final.txt'), 'utf8')
    const result = codexResult(output, final, true)
    assert.equal(result.output, 'Done.')
    assert.equal(result.nativeSteps, 1)
    assert.equal(result.inputTokens, 10400)
    assert.equal(result.outputTokens, 86)
    assert(!codexResult(output, final).output)
    return { result, seen, output }
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
