import assert from 'node:assert/strict'
import cp, { type ExecFileOptions } from 'node:child_process'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os, { userInfo } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { availableCLI, cliExecutable, probeCLI } from '../src/runner/cliSources'

const linux = { skip: process.platform !== 'linux' }
const home = userInfo().homedir
const secret = 'synthetic-private-value'
const codex = 'codex-cli 0.172.0'
const claude = '2.1.321 (Claude Code)'
type Output = { code?: number | string; stdout?: string; stderr?: string }
type Call = { file: string; args: string[]; options: ExecFileOptions }

// No installed clients, account data, active login or real subprocess in the test suite.
function fixture(t: TestContext, responses: Output[], redirected = false) {
  const calls: Call[] = []
  const paths = t.mock.method(fs.realpathSync, 'native', (path: string) => {
    if (path === join(home, '.local/bin/codex'))
      return redirected ? '/companies/company-001/tools/codex' : path
    if (path === join(home, '.local/bin/claude')) return join(home, '.local/share/claude/versions/2.1.321')
    throw Error(secret)
  })
  const stats = t.mock.method(fs, 'lstatSync', (path: string) => ({
    uid: path === '/usr/bin/bwrap' ? 0 : userInfo().uid,
    nlink: 1,
    mode: 0o755,
    isFile: () => true,
    isSymbolicLink: () => redirected && path.endsWith('/.claude'),
  }))
  const exec = t.mock.method(
    cp,
    'execFile',
    (
      file: string,
      args: string[],
      options: ExecFileOptions,
      done: (err: null | { code: number | string }, out: string, errout: string) => void,
    ) => {
      calls.push({ file, args, options })
      const reply = responses.shift() ?? { code: 1 }
      done(reply.code ? { code: reply.code } : null, reply.stdout ?? '', reply.stderr ?? '')
      return { stdin: null }
    },
  )
  syncBuiltinESMExports()
  t.after(() => {
    exec.mock.restore()
    stats.mock.restore()
    paths.mock.restore()
    syncBuiltinESMExports()
  })
  return calls
}

test(
  'Native status checks expose sign-in and a version without account, path or key data',
  linux,
  async (t) => {
    const calls = fixture(t, [
      { stdout: codex },
      { stderr: `${secret}\nLogged in using ChatGPT\n` },
      { stdout: claude },
      { code: 1, stdout: JSON.stringify({ loggedIn: false, configDirectory: secret }) },
      { stdout: codex },
      { stderr: `Logged in using an API key - ${secret}` },
      { stdout: claude },
      { stdout: JSON.stringify({ loggedIn: true, email: secret, token: secret }) },
      { stdout: codex },
      { code: 1, stderr: 'Not logged in' },
    ])
    const statuses = []
    for (const source of ['codex', 'claude', 'codex', 'claude', 'codex'] as const)
      statuses.push(await probeCLI(source))
    assert.deepEqual(
      statuses.map((s) => s.signedIn),
      [true, false, true, true, false],
    )
    assert.deepEqual(
      statuses.map((s) => s.plan),
      [true, false, false, false, false],
    )
    assert.match(statuses[1].detail, /claude auth login/)
    assert.match(statuses[2].detail, /API key/)
    assert.match(statuses[4].detail, /codex login/)
    assert.equal(statuses[0].version, '0.172.0')
    assert.equal(statuses[1].version, '2.1.321')
    assert.match(statuses[0].detail, /ChatGPT/)
    assert(statuses.every((s) => s.installed && !s.models && !s.detail.includes(home)))
    assert(!JSON.stringify(statuses).includes(secret))
    assert.equal(calls.length, 10)
    for (const [i, { file, args, options }] of calls.entries()) {
      assert.equal(file, '/usr/bin/bwrap')
      assert(args.includes('--unshare-all') && args.includes('--ro-bind-try'))
      assert(!args.includes('--bind'))
      assert.equal(options.cwd, '/')
      assert(
        !options.shell &&
          options.timeout &&
          options.timeout < 5000 &&
          options.maxBuffer &&
          options.maxBuffer <= 16384,
      )
      assert.deepEqual(Object.keys(options.env ?? {}).sort(), [
        'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
        'DISABLE_AUTOUPDATER',
        'HOME',
        'LANG',
        'NO_COLOR',
        'PATH',
        'TMPDIR',
      ])
      const exe = args.indexOf('--chdir') + 2
      assert.equal(args[exe - 1], '/tmp')
      const isCodex = Math.floor(i / 2) % 2 === 0
      assert.equal(
        args[exe],
        join(home, isCodex ? '.local/bin/codex' : '.local/share/claude/versions/2.1.321'),
      )
      assert.deepEqual(
        args.slice(exe + 1),
        i % 2 === 0
          ? ['--version']
          : isCodex
            ? ['-c', 'features.hooks=false', 'login', 'status']
            : ['--setting-sources', '', '--settings', '{"disableAllHooks":true}', 'auth', 'status', '--json'],
      )
    }
  },
)

test(
  'Picker metadata failure keeps the plan default and signed-out clients never receive a catalog request',
  linux,
  async (t) => {
    const login = {
      stdout: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro' }),
    }
    const calls = fixture(t, [
      { stdout: claude },
      login,
      { stdout: secret },
      { stdout: claude },
      login,
      { code: 'ETIMEDOUT' },
      { stdout: claude },
      { code: 1, stdout: '{"loggedIn":false}' },
      { stdout: codex },
      { stderr: 'Logged in using an API key' },
    ])
    for (const expected of [true, true, false]) {
      const status = await availableCLI('claude')
      assert.equal(status.plan, expected)
      assert.equal(status.models, undefined)
      assert(!JSON.stringify(status).includes(secret))
    }
    assert.equal((await availableCLI('codex')).plan, false)
    assert.equal(calls.length, 10)
    for (const i of [2, 5]) {
      assert(calls[i].args.includes('--safe-mode'))
      assert(calls[i].args.includes('--input-format'))
      assert(calls[i].args.includes('--no-session-persistence'))
      assert(calls[i].args.includes('--unshare-all'))
      assert(!calls[i].options.shell)
    }
  },
)

test(
  'Unknown versions, timeouts, malformed and contradictory signs of login stay unknown',
  linux,
  async (t) => {
    const calls = fixture(t, [
      { stdout: `${codex} ${secret}` },
      { code: 'ETIMEDOUT', stderr: secret },
      { stdout: claude },
      { stdout: secret },
      { stdout: claude },
      { code: 1, stdout: '{"loggedIn":true}' },
      { stdout: codex },
      { code: 1, stderr: 'Logged in using ChatGPT' },
      { stdout: codex },
      { stderr: secret },
    ])
    for (const source of ['codex', 'claude', 'claude', 'claude', 'codex', 'codex'] as const) {
      const result = await probeCLI(source)
      assert(result.installed)
      assert.equal(result.signedIn, null)
      assert(!JSON.stringify(result).includes(secret))
    }
    assert.equal(calls.length, 10)
  },
)

test(
  'Reject redirected executables, config links and arbitrary provider names before spawning',
  linux,
  async (t) => {
    const calls = fixture(t, [], true)
    assert.equal((await probeCLI('codex')).installed, false)
    assert.equal((await probeCLI('claude')).signedIn, null)
    assert.equal((await probeCLI('../company-001/tools' as 'codex')).installed, false)
    assert.deepEqual(calls, [])
  },
)

test('Only a first-party Claude.ai subscription can qualify for plan execution', linux, async (t) => {
  const valid = {
    loggedIn: true,
    authMethod: 'claude.ai',
    apiProvider: 'firstParty',
    subscriptionType: 'pro',
    email: secret,
  }
  const examples = [
    valid,
    { ...valid, subscriptionType: 'max' },
    { ...valid, subscriptionType: 'ultra', apiKeySource: 'none' },
    { ...valid, subscriptionType: 'team' },
    { ...valid, subscriptionType: 'enterprise' },
    { ...valid, authMethod: 'api_key' },
    { ...valid, authMethod: 'api_key_helper' },
    { ...valid, authMethod: 'oauth_token' },
    { ...valid, authMethod: 'third_party' },
    { ...valid, subscriptionType: null },
    { ...valid, subscriptionType: 'free' },
    { ...valid, apiProvider: 'bedrock' },
    { ...valid, apiKeySource: secret },
    { ...valid, authMethod: undefined },
  ]
  fixture(
    t,
    examples.flatMap((item) => [{ stdout: claude }, { stdout: JSON.stringify(item) }]),
  )
  for (const [index] of examples.entries()) {
    const accounts: string[] = []
    const status = await probeCLI('claude', (value) => accounts.push(value))
    assert.equal(accounts.length, index < 5 ? 1 : 0)
    assert.equal(status.signedIn, true)
    assert.equal(status.plan, index < 5)
    if (index === 5) assert.match(status.detail, /API/)
    assert(!JSON.stringify(status).includes(secret))
  }
})

test(
  'Only the runner receives a verified Claude identity, scoped to the account and organization',
  linux,
  async (t) => {
    const account = { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' }
    const email = 'alex@example.invalid'
    const orgId = 'synthetic-organization'
    const examples = [
      { email, orgId },
      { email: ` ${email} `, organizationUuid: orgId },
      { email, orgId: 'different-org' },
      { email: 'other@example.invalid', orgId },
      { email },
      { email, orgId: ' ', organizationUuid: orgId },
      { email: '   ', orgId },
      { email: null },
      { orgId },
    ]
    fixture(t, [
      ...examples.flatMap((fields) => [
        { stdout: claude },
        { stdout: JSON.stringify({ ...account, ...fields }) },
      ]),
      { stdout: claude },
      { code: 1, stdout: JSON.stringify({ ...account, email, orgId, loggedIn: false }) },
      { stdout: codex },
      { stderr: 'Logged in using ChatGPT' },
    ])
    const identities: string[] = []
    const identify = (value: string) => identities.push(value)
    for (const [i] of examples.entries()) {
      const result = await probeCLI('claude', identify)
      assert.equal(result.plan, true)
      assert.equal(identities.length, Math.min(i + 1, 6))
      const serialized = JSON.stringify(result)
      assert(
        !serialized.includes('@example.invalid') &&
          !serialized.includes(orgId) &&
          !serialized.includes('different-org'),
      )
      assert(!identities.some((value) => serialized.includes(value)))
    }
    assert(identities.every((value) => /^[a-f0-9]{64}$/.test(value)))
    assert.equal(identities[0], identities[1])
    assert.equal(identities[0], identities[5])
    assert.equal(new Set(identities).size, 4)
    assert.equal((await probeCLI('claude', identify)).signedIn, false)
    assert.equal((await probeCLI('codex', identify)).plan, true)
    assert.equal(identities.length, 6)
  },
)

test('Conflicting Codex login evidence cannot qualify a plan', linux, async (t) => {
  fixture(t, [
    { stdout: codex },
    { stdout: 'Logged in using ChatGPT', stderr: `Logged in using an API key - ${secret}` },
  ])
  const status = await probeCLI('codex')
  assert.equal(status.signedIn, null)
  assert(!status.plan)
  assert(!JSON.stringify(status).includes(secret))
})

for (const platform of ['darwin', 'win32', 'linux'] as const) {
  test(`${platform} fixed paths launch directly in private temporary folders without Bubblewrap`, async (t) => {
    const windows = platform === 'win32'
    const home = windows ? 'C:/Users/Example Person' : '/Users/Example Person'
    const native = (value: string) => value.replaceAll('/', windows ? '\\' : '/')
    const tmpRoot = native(
      windows ? `${home}/AppData/Local/Temp` : platform === 'darwin' ? '/private/tmp' : '/tmp',
    )
    let redirectTemp = false
    const account = os.userInfo()
    const system = t.mock.method(os, 'platform', () => platform)
    const owner = t.mock.method(os, 'userInfo', () => ({
      ...account,
      uid: 501,
      homedir: native(home),
    }))
    let launcher = '',
      target = ''
    const paths = t.mock.method(fs.realpathSync, 'native', (path: string) => {
      if (path === tmpRoot) return redirectTemp ? native(`${home}/companies/company-001/tools`) : tmpRoot
      if (path !== native(launcher)) throw Error(secret)
      return native(target)
    })
    const stat = t.mock.method(fs, 'lstatSync', (path: string) =>
      path === '/usr/bin/bwrap'
        ? undefined
        : { uid: 501, nlink: 1, mode: 0o755, isFile: () => true, isSymbolicLink: () => false },
    )
    const created: string[] = []
    const tmp = t.mock.method(fs, 'mkdtempSync', (prefix: string) => {
      const path = prefix + created.length
      created.push(path)
      return path
    })
    const removed: string[] = []
    const cleanup = t.mock.method(fs, 'rmSync', (path: string) => removed.push(path))
    const calls: Call[] = []
    const exec = t.mock.method(
      cp,
      'execFile',
      (
        file: string,
        args: string[],
        options: ExecFileOptions,
        done: (err: null, stdout: string, stderr: string) => void,
      ) => {
        calls.push({ file, args, options })
        const isCodex = launcher.includes('codex')
        done(
          null,
          args[0] === '--version'
            ? isCodex
              ? codex
              : claude
            : isCodex
              ? 'Logged in using ChatGPT'
              : '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"max"}',
          '',
        )
        return { stdin: null }
      },
    )
    syncBuiltinESMExports()
    t.after(() => {
      for (const mock of [system, owner, paths, stat, tmp, cleanup, exec]) mock.mock.restore()
      syncBuiltinESMExports()
    })
    const fixtures: ['codex' | 'claude', string, string?][] = windows
      ? [
          [
            'codex',
            `${home}/AppData/Local/Programs/OpenAI/Codex/bin/codex.exe`,
            `${home}/.codex/packages/standalone/releases/0.172.0-x86_64-pc-windows-msvc/bin/codex.exe`,
          ],
          ['claude', `${home}/.local/bin/claude.exe`],
          [
            'claude',
            `${home}/AppData/Local/Microsoft/WinGet/Links/claude.exe`,
            `${home}/AppData/Local/Microsoft/WinGet/Packages/Anthropic.ClaudeCode_Microsoft.Winget.Source_test/claude.exe`,
          ],
          [
            'codex',
            `${home}/AppData/Local/Microsoft/WinGet/Links/codex.exe`,
            `${home}/AppData/Local/Microsoft/WinGet/Packages/OpenAI.Codex_Microsoft.Winget.Source_test/codex-x86_64-pc-windows-msvc.exe`,
          ],
          [
            'codex',
            `${home}/AppData/Roaming/npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-${process.arch}/vendor/${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-pc-windows-msvc/bin/codex.exe`,
          ],
        ]
      : [
          ['claude', `${home}/.local/bin/claude`, `${home}/.local/share/claude/versions/2.1.321`],
          [
            'codex',
            `${home}/.local/bin/codex`,
            `${home}/.codex/packages/standalone/releases/0.172.0-aarch64-apple-darwin/bin/codex`,
          ],
          ['codex', '/usr/local/bin/codex', '/usr/local/lib/node_modules/@openai/codex/bin/codex.js'],
        ]
    if (platform === 'darwin')
      fixtures.push(
        ['codex', '/opt/homebrew/bin/codex', '/opt/homebrew/Caskroom/codex/0.172.0/bin/codex'],
        ['claude', '/usr/local/bin/claude', '/usr/local/Caskroom/claude-code/2.1.321/claude'],
      )
    for (const [source, link, resolved] of fixtures) {
      launcher = link
      target = resolved ?? link
      const location = cliExecutable(source)
      assert.equal(location?.path, native(target))
      const result = await probeCLI(source)
      assert(result.installed, link)
      assert.equal(result.signedIn, true)
      assert(result.plan)
      assert(!result.detail.includes('Example Person'))
      for (const { file, options } of calls.slice(-2)) {
        assert.equal(file, native(target))
        assert.equal(options.shell, false)
        assert.equal(options.windowsHide, true)
        assert.equal(options.env?.TMPDIR, options.cwd)
        assert(!Object.keys(options.env ?? {}).some((k) => /KEY|TOKEN|HOOK|NODE_|PROXY/i.test(k)))
        if (windows) assert.equal(options.env?.USERPROFILE, native(home))
      }
      target = `${home}/companies/company-001/tools/${source}${windows ? '.exe' : ''}`
      const skipped = await probeCLI(source)
      assert.equal(skipped.installed, false)
      assert.equal(skipped.signedIn, null)
    }
    redirectTemp = true
    launcher = target = `${home}/.local/bin/codex${windows ? '.exe' : ''}`
    const redirected = await probeCLI('codex')
    assert.equal(redirected.installed, true)
    assert.equal(redirected.signedIn, null)
    assert(!redirected.plan)
    if (windows) {
      launcher = target = `${home}/AppData/Roaming/npm/codex.cmd`
      assert.equal(cliExecutable('codex'), undefined)
    }
    assert.equal(calls.length, fixtures.length * 2)
    assert.deepEqual(created, removed)
    assert.deepEqual(
      created,
      calls.map((c) => c.options.cwd),
    )
    for (const dir of created) assert(dir.startsWith(tmpRoot + native('/office-cli-')))
  })
}
