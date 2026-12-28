import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { commit } from '../src/core/company'
import { addFile, sample } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { commandGuide } from '../src/runner/commandGuide'
import { DeskDisk } from '../src/runner/disk'
import { type Purpose, Workspace } from '../src/runner/workspace'

const model = 'local-test'
const send = (c: Company | undefined, x: Command | WorkerCommand) =>
  commit(c, 'fixture', x, 1000 + (c?.revision ?? 0), randomUUID())

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-workspace-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const disk = new DeskDisk(root)
  const name = disk.allocate()
  const ws = new Workspace(disk, name)
  const file = (...parts: string[]) => join(root, name, ...parts)
  const read = (...parts: string[]) => readFileSync(file(...parts), 'utf8')
  const owner = send(undefined, { type: 'create', positions: 16, owner: 'Lee', name: 'Office', zone: 'UTC' })
  const c = send(send(owner, { type: 'bind', model, enabled: true }), {
    type: 'hire',
    people: [...analysts, { ...analysts[1], name: 'Robert' }].map((e) => ({ ...e, model })),
  })
  return { c, owner, disk, name, ws, file, read }
}

test('Library folders and the command guide are restored at startup without replacing owner files', (t) => {
  const { c, ws, file, read } = setup(t)
  const dirs = ['art', 'branding', 'metrics', 'policies', 'reference', 'templates']
  ws.sync(c)
  assert.deepEqual(readdirSync(file('library')).sort(), dirs)
  for (const dir of dirs)
    assert.deepEqual(readdirSync(file('library', dir)), dir === 'reference' ? ['Agent Office.md'] : [])
  const guide = 'library/reference/Agent Office.md'
  assert.equal(read(guide), commandGuide)
  assert.equal(ws.portable(c)[guide], undefined)
  writeFileSync(file('library/templates/brief.md'), 'Owner template')
  mkdirSync(file('library/branding/.git'))
  writeFileSync(file('library/branding/colors.md'), 'Owner checkout')
  rmSync(file('library/policies'), { recursive: true })
  writeFileSync(file('library/policies'), 'Keep this file')
  rmSync(file('library/reference'), { recursive: true })
  ws.sync(c, c)
  assert(!existsSync(file('library/reference')))
  ws.sync(c)
  assert.equal(read(guide), commandGuide)
  writeFileSync(file(guide), 'Our local reference')
  ws.sync(c)
  assert.equal(read(guide), 'Our local reference')
  assert.equal(ws.portable(c)[guide], 'Our local reference')
  assert.equal(read('library/templates/brief.md'), 'Owner template')
  assert.equal(read('library/policies'), 'Keep this file')
  assert.deepEqual(readdirSync(file('library/branding')).sort(), ['.git', 'colors.md'])
  assert.equal(read('library/branding/colors.md'), 'Owner checkout')
})

test('Starter folders never appear inside a Library checkout or linked worktree', (t) => {
  const { c, ws, file } = setup(t)
  mkdirSync(file('library'))
  writeFileSync(file('library/.git'), 'gitdir: elsewhere')
  ws.sync(c)
  assert.deepEqual(readdirSync(file('library')), ['.git'])
  rmSync(file('library/.git'))
  mkdirSync(file('library/.git'))
  ws.sync(c)
  assert.deepEqual(readdirSync(file('library')), ['.git'])
})

test('Only four named files reach a turn, with decision advice scoped to managers and analysts', (t) => {
  const { c, ws, disk, file, read } = setup(t)
  ws.sync(c)
  assert.match(read('README.md'), /fixture/)
  assert.match(read('desks/E-01/job.md'), /Lee/)
  for (const purpose of [
    'inventory',
    'writing',
    'talk',
    'manager',
    'analysis',
    'interview',
    'meeting',
  ] as const) {
    const notes = ws.context(c, 'E-101', purpose)
    if (purpose === 'manager' || purpose === 'analysis') {
      assert.match(notes, /people .*workload.*planet .*reuse resources.*profit .*long-term/i)
      assert.match(notes, /Never invent savings/)
    } else assert.equal(notes, '')
    appendFileSync(file('prompts', `${purpose}.md`), `For ${purpose} only.`)
  }
  appendFileSync(file('prompts/company.md'), 'Use plain language.')
  appendFileSync(file('desks/E-101/job.md'), 'Check cartons.')
  writeFileSync(file('desks/E-101/context.md'), 'West warehouse.\n<!-- Ignored -->')
  writeFileSync(file('desks/E-102/context.md'), 'Private to reviewer.')
  writeFileSync(file('desks/E-101/files/other.md'), 'Never read this.')
  const reads = t.mock.method(disk, 'read')
  const context = ws.context(c, 'E-101', 'writing')
  assert.equal(reads.mock.callCount(), 4)
  assert.match(context, /permissions/)
  assert.equal(
    context.slice(context.indexOf('## ')),
    [
      '## prompts/company.md\nUse plain language.',
      '## prompts/writing.md\nFor writing only.',
      '## desks/E-101/job.md\nCheck cartons.',
      '## desks/E-101/context.md\nWest warehouse.\n',
    ].join('\n\n'),
  )
  writeFileSync(file('desks/E-101/context.md'), 'North warehouse.')
  assert.match(ws.context(c, 'E-101', 'manager'), /North warehouse/)
  assert.doesNotMatch(ws.context(c, 'E-102', 'talk'), /Check cartons|North warehouse/)
})

test('company decision prompts can be replaced or cleared and existing files are never rewritten', (t) => {
  const { c, ws, file, read } = setup(t)
  ws.sync(c)
  const manager = file('prompts/manager.md')
  const analyst = file('prompts/analysis.md')
  const old = '<!-- Add manager instructions below. -->\n\n'
  writeFileSync(manager, old)
  const legacy = ws.context(c, 'E-103', 'manager')
  assert.match(legacy, /people .*planet .*profit/)
  assert.equal(read('prompts/manager.md'), old)
  const company = file('prompts/company.md')
  const note = 'x'.repeat(3800)
  writeFileSync(company, note)
  const full = ws.context(c, 'E-103', 'manager')
  assert(full.includes(note) && !full.includes('planet'))
  writeFileSync(company, '')
  writeFileSync(manager, `${old}Prefer existing equipment.`)
  writeFileSync(analyst, '')
  ws.sync(c)
  const custom = ws.context(c, 'E-103', 'manager')
  assert.match(custom, /Prefer existing equipment/)
  assert.doesNotMatch(custom, /planet/)
  assert.equal(ws.context(c, 'E-101', 'analysis'), '')
})

test('Talk shares an 800-byte budget fairly, keeps complete characters and never invents references', (t) => {
  const { c, ws, file } = setup(t)
  ws.sync(c)
  const read = (n?: number) => ws.context(c, 'E-101', 'talk', n)
  const files = ['prompts/company.md', 'prompts/talk.md', 'desks/E-101/job.md', 'desks/E-101/context.md']
  for (const [index, path] of files.entries())
    writeFileSync(file(path), `source ${index}\n${'台🌿'.repeat(10000)}`)
  const result = read()
  assert(Buffer.byteLength(result) <= 800)
  assert.equal(result.match(/source /g)?.length, 4)
  assert.doesNotMatch(result, /�/)
  assert.match(result, /…/)
  for (const n of [0, 5, 156, 350, 708, 50000]) assert(Buffer.byteLength(read(n)) <= Math.min(n, 800))
  writeFileSync(file(files[0]), `Use @desk/ok.md\n@library/${'x'.repeat(500)}`)
  writeFileSync(file(files[1]), `@"guide/notes ${'y'.repeat(500)}.md"`)
  assert.match(read(), /@desk\/ok.md/)
  assert.doesNotMatch(read(), /@library|@"guide/)
  writeFileSync(file(files[2]), 'Speak plainly.')
  assert.match(read(), /Speak plainly/)
  assert(Buffer.byteLength(ws.context(c, 'E-101', 'inventory', 401)) <= 401)
  assert(Buffer.byteLength(ws.context(c, 'E-101', 'writing')) <= 4096)
})

test('Oversize files are skipped but invalid, missing and linked instructions still fail closed', (t) => {
  const { c, ws, file } = setup(t)
  ws.sync(c)
  const prompt = file('prompts/talk.md')
  const read = () => ws.context(c, 'E-101', 'talk')
  writeFileSync(prompt, 'x'.repeat(128 * 1024 + 1))
  writeFileSync(file('desks/E-101/context.md'), 'Use examples.')
  assert.match(read(), /Use examples/)
  assert.doesNotMatch(read(), /xxxx/)
  linkSync(prompt, file('desks/E-102/files/other.md'))
  assert.throws(read, /talk.md/)
  rmSync(prompt)
  writeFileSync(prompt, Buffer.from([0xff]))
  assert.throws(read, /talk.md.*UTF-8/)
  writeFileSync(prompt, 'binary\0data')
  assert.throws(read, /talk.md.*UTF-8/)
  rmSync(prompt)
  assert.throws(read, /talk.md.*missing/)
})

test('Profile revisions retain employee instructions and never become implicit file grants', (t) => {
  const { c, ws, file, read } = setup(t)
  ws.sync(c)
  const first = 'desks/E-101/profile-1.md'
  const second = 'desks/E-101/profile-2.md'
  const original = read(first)
  for (const text of ['E-101', analysts[0].roles[0], analysts[0].charter, analysts[0].personality])
    assert(original.includes(text))
  appendFileSync(file(first), 'Private annotations')
  writeFileSync(file('desks/E-101/job.md'), 'Review notes.')
  const edited = send(c, {
    type: 'edit',
    id: 'E-101',
    ...analysts[0],
    model,
    personality: 'Careful',
    charter: 'Keep @desk/notes.txt handy.',
    roles: ['Analyst', 'Buyer'],
  })
  ws.sync(edited, c)
  ws.sync(edited)
  assert.match(read(first), /Private annotations/)
  assert.match(read(second), /Analyst, Buyer[\s\S]*Careful[\s\S]*Keep @desk/)
  assert(!existsSync(file('desks/E-102/profile-2.md')))
  assert.match(ws.context(edited, 'E-101', 'talk'), /Review notes/)
  assert.doesNotMatch(ws.context(edited, 'E-101', 'talk'), /Private annotations|@desk/)
  const transferred = send(edited, { type: 'transfer', id: 'E-101', swap: false })
  ws.sync(transferred, edited)
  assert.match(read('desks/E-101/profile-3.md'), /CEO/)
  assert.doesNotMatch(read('desks/E-01/profile-2.md'), /CEO/)
})

test('Sync extends the workspace on hire and only repairs gaps at startup, preserving local edits', (t) => {
  const { c, owner, disk, name, ws, file, read } = setup(t)
  ws.sync(owner)
  ws.sync(c, owner)
  assert.match(read('desks/E-101/job.md'), /Miles/)
  const prompt = file('prompts/writing.md')
  const context = file('desks/E-101/context.md')
  writeFileSync(context, 'Local context.')
  rmSync(prompt)
  const seed = t.mock.method(disk, 'seed')
  const edited = send(c, { type: 'move', id: 'E-101', station: 'C08' })
  ws.sync(edited, c)
  assert.equal(seed.mock.callCount(), 0)
  assert(!existsSync(prompt))
  const resumed = new Workspace(disk, name)
  resumed.sync(edited)
  assert(existsSync(prompt))
  assert.equal(readFileSync(context, 'utf8'), 'Local context.')
  assert.match(resumed.context(edited, 'E-101', 'writing'), /Local context/)
})

test('Artifact and message projections are scoped to authors and participants, with no private notes', (t) => {
  const { c, ws, file, read } = setup(t)
  ws.sync(c)
  let state = c
  function step(x: Command | WorkerCommand) {
    const next = send(state, x)
    ws.sync(next, state)
    state = next
  }
  const finish = (lease: string, output: string) =>
    step({ type: 'finish', lease, output, inputTokens: 120, outputTokens: 20 })
  step({ type: 'ask', body: 'Status?', recipient: 'E-101' })
  step({ type: 'answer', id: 'M-1', lease: 'question' })
  finish('question', 'Awaiting a count.')
  for (const id of ['E-01', 'E-101']) {
    assert.match(read('desks', id, 'messages/M-1.txt'), /Status\?/)
    assert.match(read('desks', id, 'messages/M-2.txt'), /Awaiting a count/)
  }
  step({ type: 'management', manager: 'E-103', objective: 'Check results.', enabled: true })
  function count(id: string, target: number) {
    step({ type: 'assign', title: 'Stock', owner: 'E-101', reviewer: 'E-102', csv: sample, target })
    for (const role of ['owner', 'reviewer']) {
      const lease = id + role
      step({ type: 'claim', id, lease })
      finish(
        lease,
        JSON.stringify({ available: 8, incoming: 0, target, shortfall: target - 8, note: 'Check stock.' }),
      )
    }
  }
  count('W-1', 12)
  assert.equal(read('desks/E-01/files/F-1-inventory.csv'), sample)
  assert.equal(read('desks/E-101/files/F-2-stock.csv'), state.files[1].body)
  assert.equal(read('desks/E-102/files/F-3-review.txt'), state.files[2].body)
  assert(!existsSync(file('desks/E-101/messages/D-1.txt')))
  step({ type: 'dispatch', id: 'D-1', lease: 'manager' })
  finish(
    'manager',
    JSON.stringify({
      action: 'interview',
      recipient: 'E-101',
      body: 'Any concerns?',
      observation: 'Private note.',
    }),
  )
  step({ type: 'dispatch', id: 'D-2', lease: 'staff' })
  finish('staff', JSON.stringify({ body: 'None today.', report: 'Private report.' }))
  for (const id of ['E-101', 'E-103']) {
    const messages = join('desks', id, 'messages')
    assert.match(read(messages, 'D-1.txt'), /Any concerns/)
    assert.match(read(messages, 'D-2.txt'), /None today/)
    assert.doesNotMatch(read(messages, 'D-1.txt') + read(messages, 'D-2.txt'), /Private/)
  }
  assert.deepEqual(readdirSync(file('desks/E-102/messages')), [])
  count('W-2', 14)
  step({ type: 'dispatch', id: 'D-3', lease: 'escalate' })
  finish('escalate', JSON.stringify({ action: 'escalate', recipient: '', body: 'Confirm the target.' }))
  step({ type: 'respond', dispatch: 'D-3', body: 'Confirmed.' })
  for (const id of ['E-01', 'E-103']) assert.match(read('desks', id, 'messages/D-3-reply.txt'), /Confirmed/)
  writeFileSync(file('desks/E-101/files/F-2-stock.csv'), 'Local copy')
  ws.sync(state)
  assert.equal(read('desks/E-101/files/F-2-stock.csv'), 'Local copy')
  assert.notEqual(state.files[1].body, 'Local copy')
})

test('Examples and review copies stay out of workspaces, and untrusted input cannot choose paths', (t) => {
  const { c, ws, disk, file, read } = setup(t)
  for (const copy of [
    { ...c, example: true },
    { ...c, reviewOnly: true },
  ]) {
    ws.sync(copy)
    assert.equal(ws.context(copy, 'E-101', 'talk'), '')
    assert(!existsSync(file('README.md')))
  }
  assert.throws(() => new Workspace(disk, '../other'))
  assert.throws(() => ws.context(c, 'E-101', '../other' as Purpose), /activity/)
  assert.throws(() => ws.context(c, '../other', 'talk'), /employee/)
  assert.throws(() => ws.context(c, 'E-01', 'talk'), /employee/)
  addFile(c, '../../other.csv', 'Unsafe name', 'E-101', 1000)
  addFile(c, 'run.sh', 'Unsafe extension', 'E-101', 1001)
  ws.sync(c)
  assert.equal(read('desks/E-101/files/F-1-document.txt'), 'Unsafe name')
  assert.equal(read('desks/E-101/files/F-2-document.txt'), 'Unsafe extension')
  c.files[0].id = '../bad'
  assert.throws(() => ws.sync(c), /file ID/)
})
