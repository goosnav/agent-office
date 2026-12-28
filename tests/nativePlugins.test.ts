import assert from 'node:assert/strict'
import fs, { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { digest } from '../src/core/records'
import { referenceBytes } from '../src/core/reference'
import { catalog, readReference } from '../src/runner/catalog'
import { DeskDisk } from '../src/runner/disk'
import {
  nativePlugins,
  nativeSkillPage,
  parseNativeGrant,
  readNativeSkill,
} from '../src/runner/nativePlugins'

const name = 'editor'
const version = '1.2.3'
const key = 'editor@local'
const codexID = 'codex/editor@local/1.2.3/style'
const claudeID = 'claude/editor@local/1.2.3/style'
const guide = 'Prefer strong verbs.'
const hash = digest(guide)
const noAccess = /Plugin skill unavailable/

function fixture(t: TestContext) {
  const user = os.userInfo()
  const home = fs.realpathSync.native(mkdtempSync(join(os.tmpdir(), 'office-plugin-')))
  const fakeHome = t.mock.method(os, 'userInfo', () => ({ ...user, homedir: home }))
  syncBuiltinESMExports()
  t.after(() => {
    fakeHome.mock.restore()
    syncBuiltinESMExports()
    rmSync(home, { recursive: true, force: true })
  })
  const put = (path: string, text: string | Uint8Array) => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
  }
  function install(provider: 'codex' | 'claude', market = 'local', release = version) {
    const root = join(home, `.${provider}`, 'plugins', 'cache', market, name, release)
    const manifest = put(
      join(root, `.${provider}-plugin`, 'plugin.json'),
      JSON.stringify({
        name,
        version: release,
        skills: './skills/',
        license: 'MIT',
        apps: './.app.json',
        mcpServers: { helper: { command: 'do-not-run' } },
        hooks: { setup: 'do-not-run' },
        description: 'untrusted metadata',
      }),
    )
    const skill = put(join(root, 'skills', 'style', 'SKILL.md'), guide)
    return { root, skill, manifest }
  }
  const config = put(join(home, '.codex', 'config.toml'), '[plugins."editor@local"]\nenabled = true\n')
  const codex = install('codex')
  const claude = install('claude')
  const settings = put(
    join(home, '.claude', 'settings.json'),
    JSON.stringify({ enabledPlugins: { [key]: true } }),
  )
  const registry = put(
    join(home, '.claude', 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: { [key]: [{ scope: 'user', version, installPath: claude.root }] },
    }),
  )
  return { home, put, install, codex, claude, config, registry, settings }
}

test('Discover installed native skills without executing or exposing hook, MCP or account data', (t) => {
  const { home, put, install } = fixture(t)
  install('claude', 'local', '0.0.1') // stale cached version
  install('codex', 'old-market')
  put(join(home, '.codex', 'auth.json'), 'sensitive')
  const opens = t.mock.method(fs, 'openSync')
  syncBuiltinESMExports()
  t.after(() => {
    opens.mock.restore()
    syncBuiltinESMExports()
  })
  const list = nativePlugins()
  assert.deepEqual(
    list.map((item) => item.id),
    [claudeID, codexID],
  )
  assert.equal(list[0].digest, hash)
  assert.equal(list[0].license, 'MIT')
  assert.equal(list[0].size, Buffer.byteLength(guide))
  assert.deepEqual(list[0].integrations, ['apps', 'mcp', 'hooks'])
  const metadata = JSON.stringify(list)
  for (const hidden of [home, guide, 'do-not-run', 'sensitive', 'untrusted metadata'])
    assert(!metadata.includes(hidden))
  for (const item of list) assert.equal(readNativeSkill(item.id, item.digest), guide)
  for (const {
    arguments: [path],
  } of opens.mock.calls)
    assert.match(
      String(path),
      /(?:config\.toml|settings\.json|installed_plugins\.json|plugin\.json|SKILL\.md)$/,
    )
})

test('Reject inactive copies, mismatched manifests, ambiguous Codex versions and project-scoped installs', (t) => {
  const { config, install, registry, settings, claude, codex } = fixture(t)
  writeFileSync(config, '[plugins."editor@local"]\nenabled = false')
  writeFileSync(settings, '{"enabledPlugins":{"editor@local":false}}')
  assert.deepEqual(nativePlugins(), [])
  assert.throws(() => readNativeSkill(codexID, hash), noAccess)
  assert.throws(() => readNativeSkill(claudeID, hash), noAccess)
  writeFileSync(settings, '{"enabledPlugins":{"editor@local":true}}')
  writeFileSync(
    registry,
    JSON.stringify({
      version: 2,
      plugins: { [key]: [{ scope: 'project', version, installPath: claude.root }] },
    }),
  )
  writeFileSync(config, '[plugins."editor@local"]\nenabled = true')
  writeFileSync(codex.manifest, JSON.stringify({ name, version, skills: '../../outside' }))
  assert.deepEqual(nativePlugins(), [])
  writeFileSync(codex.manifest, JSON.stringify({ name, version }))
  install('codex', 'local', '9.9.9')
  assert.deepEqual(nativePlugins(), [])
  assert.throws(() => readNativeSkill(codexID, hash), noAccess)
})

test('Require a remote Codex install marker and respect explicit local disablement', (t) => {
  const { install, config } = fixture(t)
  const { root } = install('codex', 'openai-curated-remote')
  const id = codexID.replace('@local', '@openai-curated-remote')
  assert.throws(() => readNativeSkill(id, hash), noAccess)
  const marker = join(dirname(root), '.codex-remote-plugin-install.json')
  writeFileSync(marker, JSON.stringify({ schema_version: 1, remote_plugin_id: 'plugins_123' }))
  assert.equal(readNativeSkill(id, hash), guide)
  assert(nativePlugins().some((item) => item.id === id))
  writeFileSync(config, '[plugins."editor@openai-curated-remote"]\nenabled = false')
  assert.throws(() => readNativeSkill(id, hash), noAccess)
})

test('Only a complete exact grant and unchanged bounded text can be used', (t) => {
  const { codex, put, home } = fixture(t)
  const grant = (id: string) => parseNativeGrant(`plugin ${hash} ${id}`)
  assert.deepEqual(grant(codexID), { id: codexID, digest: hash })
  assert(!parseNativeGrant(`plugin ${hash.slice(1)} ${codexID}`))
  for (const tail of [
    '..',
    '.hidden',
    'keys',
    'test.js/../style',
    'evil\\file',
    'style #2',
    'style\nfoo',
    '☂',
  ]) {
    const id = codexID.replace('style', tail)
    assert(!grant(id))
    assert.throws(() => readNativeSkill(id, hash), noAccess)
  }
  const secret = 'apiKey = "synthetic"'
  put(join(codex.root, 'skills', 'sensitive', 'SKILL.md'), secret)
  put(join(codex.root, 'skills', 'binary', 'SKILL.md'), new Uint8Array([0xff]))
  put(join(codex.root, 'skills', 'large', 'SKILL.md'), 'a'.repeat(128 * 1024 + 1))
  writeFileSync(codex.skill, 'changed')
  assert.throws(() => readNativeSkill(codexID, hash), noAccess)
  assert.throws(() => readNativeSkill(codexID.replace('style', 'sensitive'), digest(secret)), noAccess)
  assert.deepEqual(
    nativePlugins().map((item) => item.id),
    [claudeID, codexID],
  )
  linkSync(codex.skill, join(home, 'copy'))
  assert.throws(() => readNativeSkill(codexID, digest('changed')), noAccess)
  const external = join(home, 'outside')
  put(join(external, 'SKILL.md'), guide)
  symlinkSync(external, join(codex.root, 'skills', 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => readNativeSkill(codexID.replace('style', 'link'), hash), noAccess)
  assert.deepEqual(
    nativePlugins().map((item) => item.id),
    [claudeID],
  )
})

test('Page boundaries preserve Unicode and JSON escapes, including double-digit page numbers', (t) => {
  const { codex } = fixture(t)
  const source = '🌿\t"á\\\r\n'.repeat(1740)
  const fingerprint = digest(source)
  writeFileSync(codex.skill, source)
  let result = ''
  let page = 1
  for (;;) {
    const value = nativeSkillPage(codexID, fingerprint, page)
    assert(Buffer.byteLength(value) <= referenceBytes)
    const item = JSON.parse(value)
    assert.equal(item.id, codexID)
    assert.equal(item.digest, fingerprint)
    assert.equal(item.page, page)
    assert(item.text.isWellFormed())
    result += item.text
    if (!item.partial) break
    page++
  }
  assert(page >= 10)
  assert.equal(result, source)
  for (const invalid of [0, 1.2, page + 1, Infinity])
    assert.throws(() => nativeSkillPage(codexID, fingerprint, invalid), /page/)
})

test('The owner catalog reads only an explicit preview matching the inventory digest', (t) => {
  const { home, codex } = fixture(t)
  const disk = new DeskDisk(home)
  const folder = disk.allocate()
  disk.mkdir(folder, 'tools')
  assert.equal(catalog(disk, folder, 'tools', []).plugins, undefined)
  const browse = (...parts: string[]) => catalog(disk, folder, 'plugins', parts)
  const view = browse()
  assert.equal(view.plugins?.length, 2)
  assert.equal(view.path, undefined)
  assert.equal(view.text, undefined)
  assert.deepEqual(browse(codexID, hash), { entries: [], text: guide })
  assert.throws(() => readReference(disk, folder, 'plugins', [codexID, hash]))
  writeFileSync(codex.skill, 'replaced')
  for (const parts of [[codexID, hash], [codexID], ['.codex', 'config.toml'], [codexID, hash, 'extra']]) {
    const failure = browse(...parts)
    assert(failure.error && !failure.error.includes(home))
    assert.equal(failure.text, undefined)
    assert.equal(failure.plugins, undefined)
  }
})
