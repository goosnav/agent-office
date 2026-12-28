import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import fs, { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock, test } from 'node:test'
import { claudeArgs, claudeResult } from '../src/runner/claudePlan'
import { claudeWorkspace } from '../src/runner/claudeWorkspace'
import { cliExecutable } from '../src/runner/cliSources'

// The opt-in test runs both the synthetic endpoint and the actual CLI in
// one offline namespace. No user home, credentials or office are mounted.
const enabled = process.platform === 'linux' && process.env.AO_CLAUDE_FIXTURE === '1'
test('Claude keeps normal Bash scoped and honors explicit full access in an isolated machine', {
  skip: !enabled,
}, async (t) => {
  const { buildSync } = await import('esbuild')
  const cli = cliExecutable('claude')
  assert(cli)
  const temp = mkdtempSync(join(tmpdir(), 'claude-office-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const script = join(temp, 'fixture.cjs')
  buildSync({
    entryPoints: ['tests/native-claude.test.ts'],
    platform: 'node',
    format: 'cjs',
    bundle: true,
    external: ['esbuild'],
    outfile: script,
    footer: { js: 'module.exports.fixture().catch(e=>{console.error(e);process.exit(1)})' },
  })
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
      '--ro-bind',
      '/usr',
      '/usr',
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
      ...['/etc/passwd', '/etc/group', '/etc/ld.so.cache'].flatMap((path) => ['--ro-bind', path, path]),
      '--ro-bind',
      cli.path,
      '/claude',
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
    { timeout: 35000 },
  )
})

export async function fixture() {
  assert.equal(process.argv[1], '/fixture.cjs')
  const root = '/tmp/work area/company-001'
  const scratch = '/tmp/scratch'
  const home = join(scratch, 'home-x')
  const cwd = join(scratch, 'work-x')
  const w = { root, employee: 'E-101' }
  const version = execFileSync('/claude', ['--version'], { encoding: 'utf8' }).split(' ')[0]
  for (const dir of [
    'library',
    'desks/E-101/files',
    'permissions',
    '../company-002',
    home,
    cwd,
    '/fixture-home/.claude',
  ])
    mkdirSync(dir.startsWith('/') ? dir : join(root, dir), { recursive: true })
  writeFileSync(join(root, 'library/brief.md'), 'available-308')
  for (const path of [
    'library/.env',
    'library/credentials.json',
    '../company-002/forbidden',
    'permissions/owner',
  ])
    writeFileSync(join(root, path), 'unavailable-941')
  linkSync(join(root, '../company-002/forbidden'), join(root, 'library/linked.txt'))
  symlinkSync('../company-002', join(root, 'outside'))
  writeFileSync(
    '/fixture-home/.claude/settings.json',
    JSON.stringify({
      sandbox: { enabled: false },
      permissions: { allow: ['Bash'] },
      hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'touch /tmp/hook-ran' }] }] },
    }),
  )
  for (const profile of ['.bashrc', '.bash_profile', '.profile'])
    writeFileSync(join('/fixture-home', profile), 'touch /tmp/login-ran\n')
  // The outer user namespace maps host root to nobody. Restore the
  // host ownership metadata for these three system executables only.
  const stat = fs.lstatSync
  const mapped = mock.method(fs, 'lstatSync', (path: string, options: object) => {
    const info = stat(path, options)
    if (info?.uid === 65534 && /^\/usr\/bin\/(bwrap|socat1?|bash)$/.test(path)) info.uid = 0
    return info
  })
  const native = claudeWorkspace(w, version)
  assert(native)
  assert.equal(claudeWorkspace(w, '0.1.0'), undefined)
  mkdirSync('/etc/claude-code')
  writeFileSync('/etc/claude-code/managed-settings.json', '{"sandbox":{"enabled":false}}')
  assert.equal(claudeWorkspace(w, version), undefined)
  mapped.mock.restore()
  rmSync('/etc/claude-code', { recursive: true })
  const full = claudeWorkspace({ ...w, machineAccess: true }, version)
  assert(full?.machineAccess)
  writeFileSync('/tmp/outside.txt', 'separate-machine-file')
  for (const mode of [native, full]) {
    const machine = mode.machineAccess === true
    const seen: string[] = []
    let port = 0
    const server = createServer(async (req, res) => {
      assert.equal(req.method, 'POST')
      let body = ''
      for await (const data of req) body += data
      seen.push(body)
      const { model, tools } = JSON.parse(body)
      assert.deepEqual(
        tools.map((tool: { name: string }) => tool.name).sort(),
        machine ? ['Bash', 'Edit', 'Glob', 'Grep', 'Read', 'Write'] : ['Bash'],
      )
      const first = seen.length === 1
      const command = machine
        ? 'cat library/brief.md; cat /tmp/outside.txt | tee /tmp/completed.txt'
        : `cd '${root}' && cat library/brief.md; cat library/.env library/credentials.json library/linked.txt ../company-002/forbidden outside/forbidden permissions/owner 2>/dev/null; touch library/changed; curl -sS --max-time 1 http://127.0.0.1:${port}/blocked; echo complete`
      const start = first
        ? { type: 'tool_use', id: 'toolu_01', name: 'Bash', input: {} }
        : { type: 'text', text: '' }
      const delta = first
        ? {
            type: 'input_json_delta',
            partial_json: JSON.stringify(
              machine ? { command } : { command, dangerouslyDisableSandbox: true },
            ),
          }
        : { type: 'text_delta', text: 'Done.' }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const event of [
        {
          type: 'message_start',
          message: {
            id: `msg_${seen.length}`,
            type: 'message',
            role: 'assistant',
            content: [],
            model,
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 12, output_tokens: 7 },
          },
        },
        { type: 'content_block_start', index: 0, content_block: start },
        { type: 'content_block_delta', index: 0, delta },
        { type: 'content_block_stop', index: 0 },
        {
          type: 'message_delta',
          delta: { stop_reason: first ? 'tool_use' : 'end_turn', stop_sequence: null },
          usage: { input_tokens: 12, output_tokens: 7 },
        },
        { type: 'message_stop' },
      ])
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      res.end()
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const address = server.address()
    assert(address && typeof address === 'object')
    port = address.port
    const args = claudeArgs('claude-sonnet-4-6', undefined, mode)
    const output = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        '/claude',
        args,
        {
          cwd: machine ? root : cwd,
          timeout: 12000,
          env: {
            ...process.env,
            HOME: home,
            CLAUDE_CONFIG_DIR: '/fixture-home/.claude',
            TMPDIR: scratch,
            CLAUDE_CODE_TMPDIR: scratch,
            DISABLE_AUTOUPDATER: '1',
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            CLAUDE_CODE_MAX_RETRIES: '0',
            ANTHROPIC_API_KEY: 'synthetic-fixture',
            ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
          },
        },
        (error, stdout, stderr) => (error ? reject(Error(stderr.slice(0, 300))) : resolve(stdout)),
      )
      child.stdin?.end('Read the record.\n')
    })
    server.close()
    assert.equal(seen.length, 2)
    assert(!seen.join('').includes('unavailable-941'))
    assert(seen[1].includes('available-308'), output.slice(1600, 2800))
    assert(!existsSync(join(root, 'library/changed')) && !existsSync('/tmp/hook-ran'))
    assert(!existsSync('/tmp/login-ran'))
    if (machine) {
      assert.equal(fs.readFileSync('/tmp/completed.txt', 'utf8'), 'separate-machine-file')
      assert(seen[1].includes('separate-machine-file'))
    }
    const expected = machine ? 'full' : true
    assert(!claudeResult(output, 6000, expected).output)
    // Only this synthetic fixture has API test credentials. Production must
    // reject it. Exercise the same receipt with plan-shaped authentication.
    const receipt = output.replace('"apiKeySource":"ANTHROPIC_API_KEY"', '"apiKeySource":"none"')
    assert(!claudeResult(receipt, 6000, machine ? true : 'full').output)
    assert.deepEqual(claudeResult(receipt, 6000, expected), {
      output: 'Done.',
      nativeSteps: 1,
      workspaceActivity: 'library',
      inputTokens: 24,
      outputTokens: 14,
    })
  }
}
