import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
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
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { commit } from '../src/core/company'
import { digest } from '../src/core/records'
import { analysts, offline } from '../src/core/team'
import { nextContext } from '../src/runner/contextInbox'
import { DeskDisk } from '../src/runner/disk'
import { Workspace } from '../src/runner/workspace'

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-context-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const disk = new DeskDisk(root)
  const folder = disk.allocate()
  const id = randomUUID()
  const model = `test@${'a'.repeat(64)}`
  const c = commit(
    undefined,
    id,
    {
      type: 'create',
      name: 'Research',
      owner: 'Evan',
      positions: 16,
      zone: 'UTC',
      model,
      people: analysts.map((e) => ({ ...e, model })),
    },
    1000,
    randomUUID(),
  )
  disk.seed([folder, '.company-id'], id)
  const workspace = new Workspace(disk, folder)
  workspace.sync(c)
  const inbox = (employee = 'E-101') => join(root, folder, 'desks', employee, 'inbox')
  return { c, inbox, root, folder, disk, workspace, next: () => nextContext(disk, folder, c) }
}

test('The desk inbox is opt-in and deduplicates by recipient and trimmed content across renames and restarts', (t) => {
  const { c, inbox, next, workspace } = setup(t)
  const body = 'Observe these differences.\n@tools/save draft.js'
  const original = `  ${body}\n`
  const source = digest(body)
  assert.deepEqual(readdirSync(inbox()), [])
  const file = join(inbox(), 'Study.md')
  writeFileSync(file, original)
  assert.deepEqual(next(), { recipient: 'E-101', name: 'Study.md', body, digest: source })
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.deepEqual(readdirSync(inbox()), ['Study.md'])
  c.memos.push({
    id: 'M-1',
    author: 'E-01',
    recipient: 'E-101',
    kind: 'message',
    body,
    at: 1001,
    context: { kind: 'desk', source, name: 'Study.md' },
  })
  writeFileSync(join(inbox(), 'Copy.txt'), body)
  workspace.sync(c)
  assert.equal(next(), undefined)
  writeFileSync(join(inbox('E-102'), 'Study.md'), body)
  assert.equal(next()?.recipient, 'E-102')
  writeFileSync(file, 'New evidence')
  assert.equal(next()?.digest, digest('New evidence'))
  assert(!Object.keys(workspace.portable(c)).some((key) => key.includes('/inbox/')))
})

test('Only active, connected, available employees in the matching workspace can receive a note', (t) => {
  const { c, inbox, disk, folder, next } = setup(t)
  writeFileSync(join(inbox(), 'Observation.md'), 'Observation')
  const employee = c.employees.find((e) => e.id === 'E-101')
  assert(employee)
  const snapshot = structuredClone(employee)
  for (const change of [
    { archived: true },
    { paused: true },
    { kind: 'human' },
    { model: offline },
    { model: 'disconnected' },
  ]) {
    Object.assign(employee, change)
    assert.equal(next(), undefined)
    Object.assign(employee, snapshot)
  }
  for (const key of ['paused', 'allHands', 'example', 'reviewOnly'] as const) {
    c[key] = true
    assert.equal(next(), undefined)
    c[key] = false
  }
  assert(next())
  const wrong = disk.allocate()
  assert.equal(nextContext(disk, wrong, c), undefined)
  writeFileSync(join(disk.folder(folder), '.company-id'), randomUUID())
  assert.equal(next(), undefined)
})

test('Skip linked, private, nested, oversized, unsafe and repository content without blocking other desks', (t) => {
  const { inbox, root, next } = setup(t)
  const source = join(root, 'outside.md')
  writeFileSync(source, 'Unrelated private note')
  linkSync(source, join(inbox(), 'Alias.md'))
  const dir = join(root, 'outside')
  mkdirSync(dir)
  writeFileSync(join(dir, 'malicious.txt'), 'Outside')
  symlinkSync(dir, join(inbox(), 'Linked.md'), process.platform === 'win32' ? 'junction' : 'dir')
  mkdirSync(join(inbox(), 'nested'))
  writeFileSync(join(inbox(), 'nested', 'note.md'), 'Nested context')
  for (const [name, body] of Object.entries({
    '.hidden.txt': 'Hidden',
    'credentials.md': 'Private',
    'README.js': 'Ignored',
    'Untrusted.md': 'accessToken: synthetic',
    'Empty.txt': '   \n',
    'Oversize.txt': 'é'.repeat(1901),
    'Binary.txt': new Uint8Array([0xff]),
    'Control.md': 'text\0text',
    [`${'a'.repeat(118)}.md`]: 'Invalid name',
  }))
    writeFileSync(join(inbox(), name), body)
  assert.equal(next(), undefined)
  writeFileSync(join(inbox(), 'Study.md'), 'Discarded checkout')
  mkdirSync(join(inbox(), '.git'))
  const body = 'é'.repeat(1900)
  writeFileSync(join(inbox('E-102'), 'Study.TXT'), body)
  assert.deepEqual(next(), { recipient: 'E-102', name: 'Study.TXT', body, digest: digest(body) })
})
