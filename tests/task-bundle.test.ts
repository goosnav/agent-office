import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { unzipSync } from 'fflate'
import { bundleFiles, taskBundle } from '../src/browser/taskBundle'
import { commit } from '../src/core/company'
import { addFile, digest } from '../src/core/records'
import { maximumSteps } from '../src/core/adaptivePlan'
import { saveTaskFile, taskFileName } from '../src/core/taskFiles'
import { analysts } from '../src/core/team'
import type { Job } from '../src/core/types'
import { assignTask } from '../src/core/work'

function task(...commands: string[]) {
  const at = Date.UTC(2026, 11, 28)
  const model = `fixture@${'a'.repeat(64)}`
  const c = commit(
    undefined,
    'fixture',
    {
      type: 'create',
      name: 'Studio',
      owner: 'Lee',
      positions: 16,
      zone: 'UTC',
      model,
      people: analysts.map((p) => ({ ...p, model })),
    },
    at,
    randomUUID(),
  )
  const j = assignTask(c, 'E-101', 'Private assignment details.', at, 'test')
  const outputs = commands.map((command) => saveTaskFile(c, j, `@tools/${command}`, at))
  const report = addFile(c, 'result.md', 'Summary only.', j.owner, at, j.id)
  j.stage = 'complete'
  j.report = report.id
  return { c, j, outputs, report }
}

test('ZIP contains just the current assignee’s last revisions in this task, with exact UTF-8 bytes', async () => {
  const script = '  const title = "月 📦"\r\n'
  const tail = '\tconsole.log(title)\n\n'
  const notes = '\uFEFF# Notes\r\n'
  const { c, j, outputs } = task(
    'save Demo.js\nOld draft',
    `save Demo.js\n${script}`,
    `append Demo.js\n${tail}`,
    `save notes.md\n${notes}`,
    'save Demo.js\nOther job',
    'save prior.txt\nPrevious assignee',
  )
  outputs[4].work = 'W-2'
  outputs[5].author = 'E-102'
  assert.deepEqual(bundleFiles(c, j), [outputs[2], outputs[3]])
  const blob = taskBundle(c, j)
  assert.equal(blob.type, 'application/zip')
  const names: string[] = []
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
    filter({ name, attrs }) {
      names.push(name)
      assert.equal(attrs, 0)
      return true
    },
  })
  assert.deepEqual(names.sort(), ['Demo.js', 'notes.md'])
  assert.deepEqual(Buffer.from(entries['Demo.js']), Buffer.from(script + tail))
  assert.deepEqual(Buffer.from(entries['notes.md']), Buffer.from(notes))
})

test('the ZIP action is unavailable for unfinished work, other job types, or no saved outputs', () => {
  const { c, j } = task('save sample.txt\nOne')
  const cases: Partial<Job>[] = [
    { stage: 'blocked' },
    { stage: 'prepare' },
    { stage: 'vetoed' },
    { lease: 'active' },
    { consult: { request: 'pending', recipient: 'E-102' } },
    { kind: 'writing' },
    { kind: undefined },
    { report: undefined },
  ]
  for (const change of cases) {
    const job = { ...j, ...change }
    assert.deepEqual(bundleFiles(c, job), [])
    assert.throws(() => taskBundle(c, job))
  }
  const empty = task()
  assert.deepEqual(bundleFiles(empty.c, empty.j), [])
  assert.throws(() => taskBundle(empty.c, empty.j))
})

test('refuse excess entries, case collisions, unsafe paths and mismatched desk names', () => {
  const excess = task(...Array.from({ length: maximumSteps + 1 }, (_, i) => `save ${i}.md\nText`))
  assert.throws(() => taskBundle(excess.c, excess.j))
  const { c, j, outputs } = task('save demo.js\nOne', 'save test.js\nTwo')
  const f = outputs[1]
  f.name = 'test.js'
  assert.throws(() => taskBundle(c, j))
  f.taskFile = 'Demo.js'
  f.name = taskFileName(f.taskFile)
  assert.throws(() => taskBundle(c, j), /same name/)
  for (const name of ['../outside.js', 'sub/file.js', 'a\\b.js', '/x.js', 'NUL.js', 'bad.exe', 'a.js\0']) {
    f.taskFile = name
    f.name = `output-${name}.txt`
    assert.throws(() => taskBundle(c, j))
  }
})

test('check report and file integrity and reject invalid text even with a matching digest', () => {
  const { c, j, report, outputs } = task('save demo.py\nprint(1)')
  assert.throws(() => taskBundle(c, { ...j, report: j.source }))
  report.digest = digest('changed')
  assert.throws(() => taskBundle(c, j))
  report.digest = digest(report.body)
  const [f] = outputs
  f.body += 'changed'
  assert.throws(() => taskBundle(c, j))
  for (const body of ['\ud800', 'A\0B', '界'.repeat(32769), 'password=unsafe']) {
    f.body = body
    f.digest = digest(body)
    assert.throws(() => taskBundle(c, j))
  }
})
