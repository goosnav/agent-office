import assert from 'node:assert/strict'
import fs, {
  linkSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { portableLimits } from '../src/core/portable'
import { DeskDisk } from '../src/runner/disk'
import { readStock } from '../src/runner/stockSource'

const csv = 'sku,location,available,order_id,incoming\r\nLamp,East,15,,0\r\n'
const unavailable = /^Error: Choose a regular UTF-8 CSV in this company’s Library/

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-stock-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const disk = new DeskDisk(root)
  const folder = disk.allocate()
  disk.mkdir(folder, 'library')
  const library = join(disk.folder(folder), 'library')
  return { disk, folder, library, read: (path: string) => readStock(disk, folder, path) }
}

test('Stock reads retain exact UTF-8 bytes and the observation time of each company’s file', (t) => {
  const { disk, folder, library, read } = setup(t)
  const other = disk.allocate()
  const relative = 'reference/2026/Q4/Stock East.CSV'
  const parts = [folder, 'library', ...relative.split('/')]
  const path = join(library, relative)
  disk.seed(parts, csv)
  disk.seed([other, 'library', ...relative.split('/')], csv.replace('15', '99'))
  const first = 1700000000.12375
  utimesSync(path, first, first)
  const modified = Math.floor(statSync(path).mtimeMs)
  assert.deepEqual(disk.readStamped(parts, Buffer.byteLength(csv)), { body: csv, modified })
  assert.deepEqual(read(relative), { csv, modified })
  assert.equal(readStock(disk, other, relative).csv, csv.replace('15', '99'))
  utimesSync(path, first + 86400, first + 86400)
  assert.deepEqual(read(relative), { csv, modified: modified + 86400000 })
})

test('Stock paths reject unsafe and private components before attempting a read', (t) => {
  const { disk, read } = setup(t)
  const reader = t.mock.method(disk, 'readStamped')
  for (const name of [
    '',
    'stock.md',
    'stock.csv.tmp',
    'nested//stock.csv',
    '../stock.csv',
    '../../company-002/library/stock.csv',
    '/stock.csv',
    'C:\\stock.csv',
    '.hidden/stock.csv',
    'credentials/stock.csv',
    'private.csv',
    'A/B/C/D/stock.csv',
    `${'a'.repeat(77)}.csv`,
  ]) {
    assert.throws(() => read(name), unavailable)
  }
  assert.equal(reader.mock.callCount(), 0)
})

test('Stock reads exclude credentials, invalid text and oversized input without disclosing details', (t) => {
  const { library, read } = setup(t)
  const path = join(library, 'stock.csv')
  const exact = 'é'.repeat(portableLimits.note / 2)
  writeFileSync(path, exact)
  assert.equal(read('stock.csv').csv, exact)
  for (const invalid of [`${exact}a`, 'password=hidden', 'row\0', Buffer.from([0xff])]) {
    writeFileSync(path, invalid)
    assert.throws(() => read('stock.csv'), unavailable)
  }
  assert.throws(
    () => read('missing.csv'),
    (error) =>
      error instanceof Error &&
      unavailable.test(String(error)) &&
      !error.message.includes('missing.csv') &&
      !error.message.includes(library),
  )
})

test('Stock reads reject links into another company and repositories anywhere under the binding', (t) => {
  const { disk, library, read } = setup(t)
  const other = disk.allocate()
  disk.seed([other, 'library', 'counts.csv'], csv)
  const target = join(disk.folder(other), 'library')
  symlinkSync(target, join(library, 'export'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => read('export/counts.csv'), unavailable)
  if (process.platform !== 'win32') {
    symlinkSync(join(target, 'counts.csv'), join(library, 'symlink.csv'))
    assert.throws(() => read('symlink.csv'), unavailable)
  }
  linkSync(join(target, 'counts.csv'), join(library, 'hardlink.csv'))
  assert.throws(() => read('hardlink.csv'), unavailable)
  mkdirSync(join(library, 'clone', 'reports'), { recursive: true })
  writeFileSync(join(library, 'clone', 'reports', 'stock.csv'), csv)
  assert.equal(read('clone/reports/stock.csv').csv, csv)
  writeFileSync(join(library, 'clone', '.git'), 'gitdir: ignored')
  assert.throws(() => read('clone/reports/stock.csv'), unavailable)
})

test('A timestamp change during the read invalidates even otherwise identical bytes', (t) => {
  const { library, read } = setup(t)
  const path = join(library, 'stock.csv')
  writeFileSync(path, csv)
  const original = fs.readSync
  const race = t.mock.method(fs, 'readSync', (...args: Parameters<typeof original>) => {
    const size = original(...args)
    utimesSync(path, 1700000000, 1700000000)
    return size
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => read('stock.csv'), unavailable)
    assert.ok(race.mock.callCount())
  } finally {
    race.mock.restore()
    syncBuiltinESMExports()
  }
})
