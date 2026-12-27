import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs, {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { promisify } from 'node:util'
import { DeskDisk } from '../src/runner/disk'

function workspace(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'agent-office-disk-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'companies')
  mkdirSync(root)
  return { base, root, disk: new DeskDisk(root) }
}

test('Company allocation skips gaps, existing files and other simultaneous writers', async (t) => {
  const { root, disk } = workspace(t)
  assert.equal(disk.allocate(), 'company-001')
  mkdirSync(join(root, 'company-019'))
  writeFileSync(join(root, 'company-998'), 'keep')
  const entry = new URL('../src/runner/disk.ts', import.meta.url)
  const script = `import { DeskDisk } from ${JSON.stringify(entry.href)};
    const disk = new DeskDisk(process.argv[1]);
    console.log(Array.from({length: 4}, () => disk.allocate()).join(' '))`
  const batches = await Promise.all(
    Array.from({ length: 4 }, async () => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        '--input-type=module',
        '-e',
        script,
        root,
      ])
      return stdout.trim().split(' ')
    }),
  )
  const names = batches.flat()
  assert.deepEqual(names.sort(), Array.from({ length: 16 }, (_, i) => `company-${999 + i}`).sort())
  assert.equal(disk.allocate(), 'company-1015')
  assert.equal(readFileSync(join(root, 'company-998'), 'utf8'), 'keep')
  assert(!existsSync(join(root, 'company-002')))
})

test('Persisted reservations keep moved numbers unavailable after restart, even out of order', (t) => {
  const { base, root, disk } = workspace(t)
  const first = disk.allocate()
  const moved = disk.allocate()
  renameSync(join(root, moved), join(base, 'relocated'))
  const reopened = new DeskDisk(root)
  reopened.reserve(moved)
  reopened.reserve(first)
  reopened.reserve(first)
  assert.equal(reopened.allocate(), 'company-003')
  assert(!existsSync(join(root, moved)))
  assert.throws(() => reopened.reserve('company-0009'))
  assert.throws(() => reopened.reserve('../company-900'))
  reopened.reserve('company-1019')
  assert.equal(reopened.allocate(), 'company-1020')
})

test('Private folders and first-run files retain edits, full UTF-8 bytes and ordinary names', (t) => {
  const { root, disk } = workspace(t)
  const id = disk.allocate(),
    folder = disk.folder(id)
  assert.equal(folder, join(realpathSync.native(root), id))
  disk.mkdir(id, 'Employees', 'E-101')
  disk.mkdir(id, 'Employees', 'E-101')
  const parts = [id, 'Employees', 'E-101', 'Desk notes', 'F-12-résumé.txt']
  const body = '\uFEFFAdvice from 李\r\n',
    path = join(root, ...parts)
  disk.seed(parts, body)
  assert.equal(disk.read(parts, Buffer.byteLength(body)), body)
  assert.throws(() => disk.read(parts, Buffer.byteLength(body) - 1), /exceeds/)
  if (process.platform !== 'win32') {
    for (let i = 1; i < parts.length; i++)
      assert.equal(lstatSync(join(root, ...parts.slice(0, i))).mode & 0o777, 0o700)
    assert.equal(lstatSync(path).mode & 0o777, 0o600)
  }
  assert.equal(lstatSync(path).nlink, 1)
  writeFileSync(path, 'Edited')
  disk.seed(parts, 'Discard')
  assert.equal(disk.read(parts, 6), 'Edited')
  writeFileSync(path, new Uint8Array([0xe2, 0x82]))
  assert.throws(() => disk.read(parts, 2), /utf-8/i)
  writeFileSync(path, '')
  assert.equal(disk.read(parts, 0), '')
  for (const limit of [-1, NaN, 1.5, Infinity]) assert.throws(() => disk.read(parts, limit))
  assert.throws(() => disk.read([id, 'missing.txt'], 1), { code: 'ENOENT' })
})

test('Reject invalid segments before creating anything and never recreate a missing company', (t) => {
  const { root, disk } = workspace(t)
  const id = disk.allocate()
  for (const name of [
    '',
    '.',
    '..',
    'company-1',
    'company-000',
    'company-0001',
    'company-001/..',
    'Company-001',
    'unrelated',
  ]) {
    assert.throws(() => disk.folder(name))
    assert.throws(() => disk.mkdir(name, 'A'))
  }
  for (const name of [
    '',
    '.',
    '..',
    '/tmp',
    'x/y',
    'x\\y',
    'C:',
    'x:ads',
    'COM1.txt',
    'LPT²',
    'NUL',
    'con .txt',
    'a.',
    'a ',
    'x\0',
    '*',
    '\ud800',
    'é'.repeat(128),
  ]) {
    assert.throws(() => disk.mkdir(id, 'uncreated', name))
    assert.throws(() => disk.seed([id, 'uncreated', name], 'x'))
    assert.throws(() => disk.read([id, name], 10))
  }
  assert.throws(() => disk.mkdir())
  assert.throws(() => disk.seed([id], 'x'))
  assert.throws(() => disk.mkdir('company-002', 'Desk'))
  assert.throws(() => disk.seed(['company-002', 'Desk', 'test.txt'], 'x'))
  assert.deepEqual(readdirSync(root), [id])
  assert.deepEqual(readdirSync(join(root, id)), [])
})

test('Reject linked company folders, redirected parents, hardlinks and nonfiles', (t) => {
  const { root, disk } = workspace(t)
  const id = disk.allocate(),
    other = disk.allocate()
  const source = join(root, other, 'private.txt')
  writeFileSync(source, 'Private')
  linkSync(source, join(root, id, 'linked.txt'))
  disk.mkdir(id, 'directory')
  const junction = process.platform === 'win32' ? 'junction' : 'dir'
  symlinkSync(join(root, other), join(root, id, 'redirect'), junction)
  symlinkSync(join(root, other), join(root, 'company-003'), junction)
  assert.throws(() => disk.folder('company-003'))
  assert.throws(() => disk.mkdir(id, 'redirect', 'new'))
  for (const parts of [
    [id, 'linked.txt'],
    [id, 'directory'],
    [id, 'redirect', 'private.txt'],
    ['company-003', 'private.txt'],
  ]) {
    assert.throws(() => disk.seed(parts, 'x'))
    assert.throws(() => disk.read(parts, 1024))
  }
  if (process.platform !== 'win32') {
    for (const leaf of ['private.txt', 'absent.txt']) {
      symlinkSync(join(root, other, leaf), join(root, id, leaf))
      assert.throws(() => disk.seed([id, leaf], 'x'))
      assert.throws(() => disk.read([id, leaf], 1024))
    }
  }
  assert.deepEqual(readdirSync(join(root, other)), ['private.txt'])
  assert.equal(readFileSync(source, 'utf8'), 'Private')
})

test('A replaced company or companies root cannot inherit the previous path', (t) => {
  const { base, root, disk } = workspace(t)
  const id = disk.allocate()
  renameSync(join(root, id), join(base, 'old-company'))
  mkdirSync(join(root, id))
  assert.throws(() => disk.folder(id))
  assert.throws(() => disk.seed([id, 'notes.txt'], 'x'))
  renameSync(root, join(base, 'old-root'))
  mkdirSync(root)
  assert.throws(() => disk.allocate())
  assert.deepEqual(readdirSync(root), [])
})

test('Publishing a seed cannot overwrite an editor saving in the same instant', (t) => {
  const { root, disk } = workspace(t)
  const id = disk.allocate()
  const publish = fs.linkSync
  const race = t.mock.method(fs, 'linkSync', (source: string, destination: string) => {
    writeFileSync(destination, 'Owner version', { flag: 'wx' })
    publish(source, destination)
  })
  syncBuiltinESMExports()
  try {
    disk.seed([id, 'prompt.md'], 'Default')
  } finally {
    race.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(disk.read([id, 'prompt.md'], 40), 'Owner version')
  assert.deepEqual(readdirSync(join(root, id)), ['prompt.md'])
})

test('A parent directory exchanged while opening a file invalidates the entire read', (t) => {
  const { root, disk } = workspace(t)
  const id = disk.allocate(),
    parts = [id, 'prompts', 'job.md']
  disk.seed(parts, 'Before')
  disk.seed([id, 'other', 'job.md'], 'After!')
  const open = fs.openSync
  const race = t.mock.method(fs, 'openSync', (path: string, flags: number) => {
    if (path.endsWith('job.md')) {
      renameSync(join(root, id, 'prompts'), join(root, id, 'renamed'))
      renameSync(join(root, id, 'other'), join(root, id, 'prompts'))
    }
    return open(path, flags)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => disk.read(parts, 10), /changed/)
  } finally {
    race.mock.restore()
    syncBuiltinESMExports()
  }
})
