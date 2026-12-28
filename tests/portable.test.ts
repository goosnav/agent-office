import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type TestContext, test } from 'node:test'
import { sample } from '../src/core/inventory'
import { portableFiles, validatePortable } from '../src/core/portable'
import { analysts } from '../src/core/team'
import { type Command, type Company, type Envelope, EnvelopeSchema } from '../src/core/types'
import { DeskDisk } from '../src/runner/disk'
import { Store } from '../src/runner/store'

function load(snapshot: Company, files: Record<string, string> = {}): Envelope {
  return {
    company: randomUUID(),
    request: randomUUID(),
    expected: 0,
    command: { type: 'importCompany', snapshot, files },
  }
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-portable-'))
  let store = new Store(root)
  const id = randomUUID()
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  function send(command: Command, company: string = id) {
    const expected =
      command.type === 'create' || command.type === 'example' || command.type === 'restore'
        ? 0
        : store.get(company).revision
    return store.apply({ company, request: randomUUID(), expected, command }).snapshot
  }
  send({ type: 'create', positions: 16, name: 'Desk', owner: 'Chris', zone: 'UTC', people: analysts })
  const folder = store.workspace(id).path ?? ''
  assert(folder)
  function write(path: string, value: string) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), value)
  }
  function restart(edit?: () => void) {
    store.close()
    edit?.()
    store = new Store(root)
  }
  return {
    root,
    id,
    folder,
    send,
    write,
    restart,
    get store() {
      return store
    },
    files: () => store.portable(id, store.get(id).revision),
  }
}

test('A fresh ZIP copy keeps exact edits, rebuilds canonical messages and artifacts, and replays without writing again', (t) => {
  const f = fixture(t)
  f.send({ type: 'memo', kind: 'message', recipient: 'E-101', body: 'Original message.' })
  const snapshot = f.send({
    type: 'assign',
    title: 'Cartons',
    owner: 'E-101',
    reviewer: 'E-102',
    target: 12,
    csv: sample,
  })
  const edits = {
    'prompts/company.md': 'Use metric units. 📦\r\n',
    'prompts/manager.md': '',
    'desks/E-101/job.md': 'Verify the source first.',
    'desks/E-101/role.md': 'An edited analyst brief.',
    'desks/E-01/context.md': 'Owner notes',
    'desks/E-102/files/Review/Feedback.txt': 'Check duplicate rows.\n',
    'library/Materials/April/Shelf 1/Counts.csv': 'sku,count\nTAPE,14',
  }
  for (const [path, text] of Object.entries(edits)) f.write(path, text)
  const artifact = snapshot.files[0]
  const generated = `desks/${artifact.author}/files/${artifact.id}-${artifact.name}`
  for (const path of [
    generated,
    'desks/E-101/messages/M-1.txt',
    'desks/E-101/tools.txt',
    'inbox/start.md',
    'tools/note.md',
    'receipts/manual.md',
    'library/Releases/agent-office/E-101-W-1.md',
    'library/.env',
    'library/passwords.txt',
    'library/Checkout/.git',
    'library/Checkout/top.md',
  ])
    f.write(path, 'Never transfer this.')
  assert.throws(() => f.store.portable(f.id, snapshot.revision - 1))
  const files = f.files()
  for (const [path, text] of Object.entries(edits)) assert.equal(files[path], text)
  assert(!JSON.stringify(files).includes('Never transfer'))
  const req = EnvelopeSchema.parse(JSON.parse(JSON.stringify(load(snapshot, files))))
  const out = f.store.apply(req)
  assert(out.snapshot.paused && !out.snapshot.reviewOnly)
  const copy = f.store.workspace(req.company).path
  assert(copy && copy !== f.folder)
  assert.deepEqual(f.store.portable(req.company, out.snapshot.revision), files)
  assert.equal(readFileSync(join(copy, generated), 'utf8'), artifact.body)
  assert.match(readFileSync(join(copy, 'desks/E-101/messages/M-1.txt'), 'utf8'), /Original message/)
  assert(!existsSync(join(copy, 'inbox/start.md')))
  assert(!readFileSync(join(copy, 'desks/E-101/tools.txt'), 'utf8').includes('Never transfer'))
  writeFileSync(join(copy, 'prompts/company.md'), 'Edited after import')
  const renamed = f.send({ type: 'rename', name: 'Other company' }, req.company)
  f.restart()
  assert.deepEqual(f.store.issues(), [])
  assert.deepEqual(f.store.get(req.company), renamed)
  assert(f.store.apply(req).replay)
  assert.match(f.store.context(req.company, 'E-101', 'inventory'), /Edited after import/)
  assert.equal(f.files()['prompts/company.md'], edits['prompts/company.md'])
  assert.throws(() => f.store.apply({ ...req, command: { type: 'importCompany', snapshot, files: {} } }))
  assert.throws(() => f.store.apply({ ...req, company: f.id, expected: snapshot.revision }))
  const next = f.store.apply(load(renamed))
  f.restart()
  assert.deepEqual(f.store.get(next.snapshot.id), next.snapshot)
})

test('Only small unambiguous text paths for actual desks pass the shared validator', (t) => {
  const f = fixture(t)
  const c = f.store.get(f.id)
  const invalid: unknown[] = [
    null,
    [],
    { 'library/x.md': 4 },
    JSON.parse('{"__proto__":"bad"}'),
    { 'library/Note.md': '', 'library/note.md': '' },
    { 'library/Cases/x.md': '', 'library/cases/y.md': '' },
    { 'library/x.md': '', 'library/x.md/s.txt': '' },
    { 'library/note.txt': 'api_key=private' },
    { 'library/note.txt': '-----BEGIN RSA PRIVATE KEY-----' },
    { 'library/note.txt': 'data\0binary' },
    { 'library/note.txt': 'x'.repeat(131073) },
    { 'prompts/company.md': 'x'.repeat(6145) },
    { 'desks/E-101/role.md': '🎨'.repeat(513) },
    Object.fromEntries(Array.from({ length: 513 }, (_, i) => [`library/${i}.txt`, ''])),
    Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`library/${i}.txt`, 'x'.repeat(131072)])),
  ]
  for (const path of [
    'library/.git/config.md',
    'library/../../etc/passwd.md',
    'library/a\\b.md',
    'library/NUL.txt',
    'library/node_modules/a.md',
    'library/service-account.md',
    'library/x.js',
    'library/agent-office/page.md',
    'library/a/b/c/d/note.txt',
    'desks/E-101/files/f-12-Draft.md',
    'prompts/evil.md',
    'tools/thing.js',
    'desks/E-101/tools.txt',
    'desks/E-101/messages/M-1.txt',
    'inbox/go.txt',
    '/library/x.txt',
  ])
    invalid.push({ [path]: 'bad' })
  for (const files of invalid) {
    assert(!portableFiles.safeParse(files).success)
    assert.throws(() => validatePortable(c, files))
  }
  const initial = readdirSync(f.root)
  for (const path of ['desks/E-999/context.md', 'desks/E-01/role.md', 'library/.env']) {
    assert.throws(() => f.store.apply(load(c, { [path]: 'blocked' })))
    assert.deepEqual(readdirSync(f.root), initial)
  }
  for (const copy of [
    f.send({ type: 'restore', snapshot: c }, randomUUID()),
    f.send({ type: 'example' }, randomUUID()),
  ]) {
    assert.deepEqual(f.store.portable(copy.id, copy.revision), {})
    assert.throws(() => f.store.apply(load(copy)))
  }
})

test('Linked notes are skipped, linked instructions, oversized files and embedded secrets stop export', (t) => {
  const f = fixture(t)
  const target = join(f.root, 'outside.txt')
  writeFileSync(target, 'No external content')
  linkSync(target, join(f.folder, 'library/linked.md'))
  if (process.platform !== 'win32') symlinkSync(target, join(f.folder, 'library/link.txt'))
  assert(!JSON.stringify(f.files()).includes('No external content'))
  f.write('library/ordinary.md', 'Bearer abcdefghijklmnop')
  assert.throws(f.files)
  f.write('library/ordinary.md', 'x'.repeat(131073))
  assert.throws(f.files)
  f.write('library/ordinary.md', 'ok')
  const prompt = join(f.folder, 'prompts/company.md')
  rmSync(prompt)
  linkSync(target, prompt)
  assert.throws(f.files)
})

test('An interrupted import never overwrites an existing file or publishes a partial company', (t) => {
  const f = fixture(t)
  const req = load(f.store.get(f.id), { 'prompts/company.md': 'Incoming' })
  const seed = DeskDisk.prototype.seed
  const mock = t.mock.method(
    DeskDisk.prototype,
    'seed',
    function (this: DeskDisk, ...args: Parameters<typeof seed>) {
      if (args[0].slice(1).join('/') === 'prompts/company.md') seed.call(this, args[0], 'Local edit')
      return seed.apply(this, args)
    },
  )
  assert.throws(() => f.store.apply(req))
  mock.mock.restore()
  assert(!existsSync(join(f.root, `${req.company}.sqlite`)))
  assert.equal(readFileSync(join(f.root, 'company-002/prompts/company.md'), 'utf8'), 'Local edit')
  f.restart()
  assert.equal(f.store.all().length, 1)
  assert(!f.store.apply(req).replay)
  assert.equal(f.store.list().find((c) => c.id === req.company)?.folder, 'company-003')
})

test('Removing a local receipt after ZIP import isolates the damaged copy on startup', (t) => {
  const f = fixture(t)
  const req = load(f.store.get(f.id), f.files())
  f.store.apply(req)
  f.send({ type: 'rename', name: 'Updated' }, req.company)
  f.restart(() => {
    const db = new DatabaseSync(join(f.root, `${req.company}.sqlite`))
    try {
      db.exec('DELETE FROM receipts WHERE revision=(SELECT MAX(revision) FROM receipts)')
    } finally {
      db.close()
    }
  })
  assert.deepEqual(
    f.store.issues().map((i) => i.id),
    [req.company],
  )
  assert.equal(f.store.get(f.id).name, 'Desk')
})

test('Working transfers keep editable notes even after thousands of projected result copies', (t) => {
  const f = fixture(t)
  const prefix = 'desks/E-101/files/'
  for (let i = 0; i < 2100; i++) f.write(`${prefix}F-${i}-result.md`, 'projected')
  f.write(`${prefix}roadmap.md`, 'editable')
  const files = f.files()
  assert.equal(files[`${prefix}roadmap.md`], 'editable')
  assert(!Object.values(files).includes('projected'))
})
