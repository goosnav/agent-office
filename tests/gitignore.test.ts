import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Store } from '../src/runner/store'

test('Generated companies and private runtime files stay out of Git while nested checkouts work', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'private office '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1' },
    }).trim()
  git(root, 'init', '-q', '--template=')
  copyFileSync('.gitignore', join(root, '.gitignore'))
  const blocked = [
    'companies/owner.sqlite',
    'company-001/desks/E-101/job.md',
    'folder/company-1000/tools/new.js',
    'company-002/library/brain/README.md',
    'company-003/inbox/E-101 Task.txt',
    'data/companies/company-001/receipts/W-1.txt',
    '.agent-office/launcher.key',
    'folder/.company-id',
    'other/company.sqlite-wal',
    'other/company.sqlite-shm',
    'other/company.sqlite-journal',
    'other/launcher.key',
    'other/startup.lock',
    'other/tray.lock',
    'Backups/Studio.office',
    'E-101-report.txt',
  ]
  assert.deepEqual(
    git(
      root,
      'check-ignore',
      '--',
      ...blocked,
      'dev/company-file.md',
      'src/runner/store.ts',
      'tools/build.sh',
      'package-lock.json',
    ).split(/\r?\n/),
    blocked,
  )
  // Simulate an unrelated Git checkout that has none of our root rules.
  rmSync(join(root, '.gitignore'))
  const store = new Store(root)
  const id = randomUUID()
  store.apply({
    company: id,
    request: randomUUID(),
    expected: 0,
    command: { type: 'create', name: 'Private', owner: 'Adam', positions: 16, zone: 'UTC' },
  })
  store.close()
  const folder = join(root, 'company-001')
  assert.equal(
    git(root, 'check-ignore', '--', 'company-001/desks/E-01/job.md'),
    'company-001/desks/E-01/job.md',
  )
  const brain = join(folder, 'library', 'brain')
  git(root, 'init', '-q', '--template=', brain)
  writeFileSync(join(brain, 'guide.md'), 'Team notes')
  assert.equal(git(brain, 'status', '--porcelain'), '?? guide.md')
  git(brain, 'add', '--', 'guide.md')
  assert.equal(git(brain, 'ls-files'), 'guide.md')
  const ignore = join(folder, '.gitignore')
  writeFileSync(ignore, '# customized by owner\n*\n')
  new Store(root).close()
  assert.equal(readFileSync(ignore, 'utf8'), '# customized by owner\n*\n')
})
