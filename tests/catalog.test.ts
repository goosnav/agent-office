import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs, { linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { type TestContext, test } from 'node:test'
import type { CatalogRoot } from '../src/core/catalog'
import { catalog, checkReference, readReference, readTool } from '../src/runner/catalog'
import { DeskDisk } from '../src/runner/disk'

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'office-catalog-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const disk = new DeskDisk(base)
  const id = disk.allocate()
  const dir = disk.folder(id)
  disk.mkdir(id, 'library')
  disk.mkdir(id, 'tools')
  disk.mkdir(id, 'desks', 'E-101', 'files')
  const browse = (root: CatalogRoot, ...parts: string[]) => catalog(disk, id, root, parts)
  const blocked = (root: CatalogRoot, ...parts: string[]) => {
    const view = browse(root, ...parts)
    assert(view.error && !view.error.includes(dir), JSON.stringify(parts))
    assert.equal(view.text, undefined)
    assert.equal(view.path, undefined)
    assert.deepEqual(view.entries, [])
    assert.throws(() => readReference(disk, id, root, parts))
  }
  return { disk, id, dir, browse, blocked }
}

test('Browse nested repositories on demand, without opening Git metadata or unrelated files', (t) => {
  const { disk, id, dir, browse, blocked } = fixture(t)
  const lib = [id, 'library']
  const repo = [...lib, 'Dev notes', 'Widget']
  disk.seed([...lib, 'worktree', '.git'], 'gitdir: ../../outside')
  disk.seed([...repo, '.git', 'config'], 'unrelated')
  disk.seed([...repo, '.git', 'hooks', 'post-checkout'], 'never run')
  disk.seed([...repo, 'src', 'index.ts'], 'export const count = 1')
  disk.seed([...lib, '10.txt'], '')
  disk.seed([...lib, '2.txt'], '界')
  const reads = t.mock.method(disk, 'read')
  const view = browse('library')
  assert.equal(view.path, join(dir, 'library'))
  assert.deepEqual(view.entries, [
    { name: 'Dev notes', kind: 'folder' },
    { name: 'worktree', kind: 'repository' },
    { name: '2.txt', kind: 'file', size: 3 },
    { name: '10.txt', kind: 'file', size: 0 },
  ])
  assert.deepEqual(browse('library', 'Dev notes').entries, [{ name: 'Widget', kind: 'repository' }])
  assert.deepEqual(browse('library', 'Dev notes', 'Widget').entries, [{ name: 'src', kind: 'folder' }])
  blocked('library', 'Dev notes', 'Widget', '.git', 'config')
  blocked('library', 'worktree', '.git')
  assert.equal(reads.mock.callCount(), 0)
  assert.equal(browse('library', '10.txt').text, '')
  const parts = ['Dev notes', 'Widget', 'src', 'index.ts']
  const file = browse('library', ...parts)
  assert.equal(file.text, 'export const count = 1')
  assert.equal(file.path, join(dir, 'library', ...parts))
  writeFileSync(join(dir, 'library', ...parts), 'export const count = 2')
  assert.equal(readReference(disk, id, 'library', parts), 'export const count = 2')
})

test('Desk paths start inside employee files and cannot address sibling records or other companies', (t) => {
  const { disk, id, dir, browse, blocked } = fixture(t)
  const other = disk.allocate()
  const file = ['desks', 'E-101', 'files', 'Team', 'README']
  disk.seed([id, ...file], 'current')
  disk.seed([other, ...file], 'other')
  disk.seed([id, 'desks', 'E-101', 'prompts.md'], 'unlisted')
  assert.equal(browse('desk', 'E-101').path, join(dir, 'desks', 'E-101', 'files'))
  assert.deepEqual(browse('desk', 'E-101').entries, [{ name: 'Team', kind: 'folder' }])
  assert.equal(browse('desk', 'E-101', 'Team', 'README').text, 'current')
  assert.equal(readReference(disk, other, 'desk', ['E-101', 'Team', 'README']), 'other')
  blocked('desk')
  blocked('desk', 'E-101', '..', 'prompts.md')
  blocked('desk', 'E-101', 'prompts.md')
  blocked('desk', 'E-101/files')
  blocked('prompts' as CatalogRoot, 'company.md')
  for (const name of [
    '.',
    '..',
    '',
    'x/y',
    'x\\y',
    'C:',
    '/tmp',
    'NUL',
    'a:stream',
    '.company-id',
    'a.',
    '\u202e',
    '\ud800',
  ]) {
    blocked('library', name, 'README')
  }
  blocked('library', ...Array<string>(33).fill('x'))
  assert.throws(() => disk.list([id]))
  assert.throws(() => disk.list([id, 'library', '..']))
})

test('Private, hidden, temporary and generated names are excluded from listings and direct reads', (t) => {
  const { disk, id, browse, blocked } = fixture(t)
  for (const name of [
    'credentials.json',
    'apiToken.txt',
    'id_ed25519',
    'auth.yaml',
    'clientSecret.md',
    'privateKey.json',
    '.env.local',
    'report.handle.txt',
    '~$draft.md',
    'key.pem.txt',
    'sheet.tmp.csv',
    'new.txt.swp',
    'cache.lock.json',
  ]) {
    disk.seed([id, 'library', name], 'not for preview')
    blocked('library', name)
  }
  for (const name of ['.ssh', 'secrets', 'node_modules', '__pycache__']) {
    disk.seed([id, 'library', name, 'README'], 'not for preview')
    blocked('library', name, 'README')
  }
  assert.deepEqual(browse('library').entries, [])
})

test('Previews and references must be complete bounded UTF-8 text without recognizable credentials', (t) => {
  const { dir, browse, blocked } = fixture(t)
  const good = 'é'.repeat(65536)
  const path = join(dir, 'library', 'notes.md')
  writeFileSync(path, good)
  assert.equal(browse('library', 'notes.md').text, good)
  for (const text of [
    `${good}!`,
    'bad\u0000data',
    'a\u007fb',
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    '-----BEGIN PGP PRIVATE KEY BLOCK-----',
    'PuTTY-User-Key-File-3: ssh-ed25519',
    'const apiKey = "synthetic"',
    '{"private_key":"synthetic"}',
    'AWS_SECRET_ACCESS_KEY=synthetic',
    'Authorization: Bearer synthetic',
    'https://test:synthetic@example.org',
    'ghp_abcdefghijklmnopqr',
  ]) {
    assert.throws(() => checkReference(text))
    writeFileSync(path, text)
    blocked('library', 'notes.md')
  }
  writeFileSync(path, new Uint8Array([0xe2, 0x82]))
  blocked('library', 'notes.md')
  writeFileSync(join(dir, 'library', 'picture.png'), 'plain text')
  blocked('library', 'picture.png')
})

test('Links are neither browsable nor referenceable, including linked Git markers and tools', (t) => {
  const { disk, id, dir, browse, blocked } = fixture(t)
  const other = disk.allocate()
  disk.seed([other, 'data.md'], 'private')
  const target = disk.folder(other)
  const library = join(dir, 'library')
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  symlinkSync(target, join(library, 'outside'), linkType)
  disk.mkdir(id, 'library', 'Example')
  symlinkSync(target, join(library, 'Example', '.git'), linkType)
  const data = join(target, 'data.md')
  linkSync(data, join(library, 'hard.md'))
  linkSync(data, join(dir, 'tools', 'hard.js'))
  if (process.platform !== 'win32') {
    symlinkSync(data, join(library, 'soft.md'))
    blocked('library', 'soft.md')
  }
  assert.deepEqual(browse('library').entries, [{ name: 'Example', kind: 'folder' }])
  assert.deepEqual(browse('tools').entries, [])
  assert.throws(() => readTool(disk, id, 'hard.js'))
  blocked('library', 'outside', 'data.md')
  blocked('library', 'hard.md')
})

test('Reject directory and file device boundaries without needing a privileged mount', (t) => {
  const { disk, id, browse, blocked } = fixture(t)
  disk.seed([id, 'library', 'mount', 'README'], 'wrong drive')
  disk.seed([id, 'library', 'mounted.txt'], 'wrong drive')
  const original = fs.lstatSync
  const devices = t.mock.method(
    fs,
    'lstatSync',
    (path: string, options: { bigint: true; throwIfNoEntry?: false }) => {
      const stat = original(path, options)
      if (stat && ['mount', 'mounted.txt'].includes(basename(path))) stat.dev += 1n
      return stat
    },
  )
  syncBuiltinESMExports()
  try {
    assert.deepEqual(browse('library').entries, [])
    blocked('library', 'mount', 'README')
    blocked('library', 'mounted.txt')
  } finally {
    devices.mock.restore()
    syncBuiltinESMExports()
  }
})

test('Only eligible tool entries expose a digest of their exact current source, without running code', (t) => {
  const { disk, id, dir, browse } = fixture(t)
  const root = [id, 'tools']
  const source = '\uFEFFthrow Error("never invoked")\r\n'
  disk.seed([...root, 'check.js'], source)
  disk.seed([...root, 'feature.js', '.git', 'config'], 'hidden')
  disk.seed([...root, 'feature.js', 'office-tool.js'], 'return input')
  disk.seed([...root, 'folder', 'nested', 'office-tool.js'], 'return input')
  disk.seed([...root, 'ref.mjs'], 'return input')
  disk.seed([...root, 'too-large.js'], 'a'.repeat(32769))
  disk.seed([...root, 'unsafe.js'], '// -----BEGIN PRIVATE KEY-----')
  disk.seed([...root, 'empty.js'], '  ')
  const hashes = () =>
    browse('tools')
      .entries.filter((e) => e.digest)
      .map((e) => [e.name, e.digest])
  const digest = (text: string) => createHash('sha256').update(text).digest('hex')
  assert.deepEqual(hashes(), [
    ['feature.js', digest('return input')],
    ['check.js', digest(source)],
  ])
  assert.equal(readTool(disk, id, 'feature.js'), 'return input')
  assert.equal(readTool(disk, id, 'check.js'), source)
  assert.equal(browse('tools', 'feature.js').entries[0].digest, undefined)
  assert.equal(browse('tools', 'too-large.js').text?.length, 32769)
  for (const name of ['folder', 'folder/nested', 'ref.mjs', 'too-large.js', 'empty.js', 'unsafe.js', '..']) {
    assert.throws(() => readTool(disk, id, name))
  }
  writeFileSync(join(dir, 'tools', 'check.js'), 'return input.trim()')
  assert.equal(hashes()[1][1], digest('return input.trim()'))
})

test('Bounded listing applies its predicate before counting and flags incomplete results', (t) => {
  const { disk, id, dir, browse } = fixture(t)
  for (let i = 0; i < 257; i++) writeFileSync(join(dir, 'library', `${String(i)}.md`), '')
  const view = browse('library')
  assert.equal(view.entries.length, 256)
  assert.equal(view.more, true)
  const folder = [id, 'library']
  const entries = disk.list(folder, (name) => /^[23]\.md$/.test(name), 1)
  assert.equal(entries.entries.length, 1)
  assert(entries.more)
  assert.deepEqual(
    disk.list(folder, (name) => name.endsWith('.txt')),
    { entries: [], more: false },
  )
  for (const limit of [0, 257, NaN, 1.5]) assert.throws(() => disk.list(folder, undefined, limit))
})
