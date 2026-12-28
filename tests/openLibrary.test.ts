import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { openLibraryFolder as clientOpen } from '../src/browser/client'
import { type Command, CommandSchema } from '../src/core/types'
import { folderCommand, openLibraryFolder } from '../src/runner/openLibrary'
import { Store } from '../src/runner/store'

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'Agent Office Library '))
  const store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const create = (
    command: Command = { type: 'create', name: 'Trial', owner: 'Adam', positions: 16, zone: 'UTC' },
  ) => store.apply({ company: randomUUID(), expected: 0, request: randomUUID(), command }).snapshot
  const c = create()
  const folder = realpathSync.native(join(root, 'company-001'))
  const library = join(folder, 'library')
  const launches: string[] = []
  const open = (input: unknown, id = c.id) =>
    openLibraryFolder(store, id, input, (program, args, options) => {
      assert(program && options.shell === false && options.stdio === 'ignore')
      launches.push(args[args.length - 1])
      const mock = new ChildProcess()
      queueMicrotask(() => {
        mock.emit('spawn')
        mock.emit('close', 0, null)
      })
      return mock
    })
  return { store, create, c, folder, library, open, launches }
}

test('The desktop owner can open the current Library and visible nested folders without a company command', async (t) => {
  const { store, c, library, open, launches } = setup(t)
  const sub = 'Design & Sales/日本語'
  mkdirSync(join(library, sub), { recursive: true })
  await open({ path: '' })
  await open({ path: sub })
  assert.deepEqual(launches, [library, join(library, sub)])
  assert.equal(store.get(c.id).revision, c.revision)
  assert(!CommandSchema.safeParse({ type: 'openLibraryFolder', path: sub }).success)
  await assert.rejects(clientOpen(c.id, sub), /desktop launcher/)
})

test('Reject stale mappings, other companies, links, nonfolders and private paths before launch', async (t) => {
  const { store, create, c, folder, library, open, launches } = setup(t)
  const other = create()
  const second = store.workspace(other.id).path
  assert(second)
  mkdirSync(join(library, '.git'))
  mkdirSync(join(library, 'credentials'))
  writeFileSync(join(library, 'file.md'), 'plain text')
  symlinkSync(join(second, 'library'), join(library, 'link'), 'junction')
  for (const path of [
    null,
    1,
    [],
    '.',
    '..',
    '../desks',
    '../../company-002/library',
    'C:/Windows',
    '//server/share',
    'file:///tmp',
    'x//y',
    'x/',
    '.git',
    'credentials',
    'file.md',
    'link',
    'link/templates',
    'missing',
    'a\\b',
    'a\0b',
    `${'x/'.repeat(32)}x`,
    'a'.repeat(4097),
    second,
  ]) {
    await assert.rejects(open({ path }))
  }
  assert(!existsSync(join(library, 'missing')))
  await assert.rejects(open({ path: '', company: other.id }))
  await assert.rejects(open({ path: '' }, randomUUID()), /Company not found/)
  await assert.rejects(open({ path: '' }, create({ type: 'example' }).id), /working desktop/)
  await assert.rejects(open({ path: '' }, create({ type: 'restore', snapshot: c }).id), /working desktop/)
  renameSync(library, join(folder, 'saved'))
  symlinkSync(join(second, 'library'), library, 'junction')
  await assert.rejects(open({ path: '' }), /Library folder unavailable/)
  rmSync(library, { force: true })
  renameSync(join(folder, 'saved'), library)
  writeFileSync(join(folder, '.company-id'), other.id)
  await assert.rejects(open({ path: '' }), /Library folder unavailable/)
  assert.deepEqual(launches, [])
})

test('OS commands use fixed utilities and single folder arguments with a minimal environment', () => {
  const untrusted = {
    SystemRoot: 'C:\\Windows',
    PATH: '/untrusted',
    DISPLAY: ':1',
    AO_LAUNCH_KEY: 'secret',
    OPENAI_API_KEY: 'secret',
    AO_SMTP_PASS: 'secret',
    NODE_OPTIONS: 'secret',
    LD_PRELOAD: 'secret',
    BROWSER: 'secret',
  }
  const folder = '/home/Company records/Library & Research'
  const linux = folderCommand(folder, 'linux', untrusted)
  assert.deepEqual(linux, {
    file: '/usr/bin/gio',
    args: ['open', folder],
    cwd: '/',
    env: { PATH: '/usr/bin:/bin', DISPLAY: ':1' },
  })
  const mac = folderCommand(folder, 'darwin', untrusted)
  assert.deepEqual(mac, {
    file: '/usr/bin/open',
    args: ['-b', 'com.apple.finder', folder],
    cwd: '/',
    env: { PATH: '/usr/bin:/bin' },
  })
  const local = 'C:\\Company data\\library'
  const win = folderCommand(local, 'win32', untrusted)
  assert.deepEqual(win, {
    file: 'C:\\Windows\\explorer.exe',
    args: [local],
    cwd: 'C:\\Windows',
    env: { SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows' },
  })
  assert.throws(() => folderCommand('\\\\host\\remote', 'win32', untrusted))
  assert.throws(() => folderCommand(local, 'win32', { SystemRoot: '../unsafe' }))
  assert.throws(() => folderCommand('/run.app', 'darwin', untrusted))
  assert.throws(() => folderCommand(folder, 'freebsd', untrusted))
})

test('An opener failure gives a useful message without passing native errors or paths to the UI', async (t) => {
  const { store, c } = setup(t)
  await assert.rejects(
    openLibraryFolder(store, c.id, { path: '' }, () => {
      const child = new ChildProcess()
      queueMicrotask(() => child.emit('error', Error('unsafe native error')))
      return child
    }),
    (error) =>
      error instanceof Error && error.message.includes('file manager') && !error.message.includes('unsafe'),
  )
})
