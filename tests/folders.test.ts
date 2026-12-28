import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type TestContext, test } from 'node:test'
import { budgetState } from '../src/core/budget'
import { digest, file } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import type { Command, Envelope } from '../src/core/types'
import { DeskDisk } from '../src/runner/disk'
import { type ReviewUpdate, reviewTransport } from '../src/runner/gitReview'
import { Approval, deliverReview } from '../src/runner/reviewDelivery'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'
import { writingPrompt } from '../src/runner/writing'

const model = `local@${'a'.repeat(64)}`
const create = {
  type: 'create',
  name: 'Same',
  owner: 'Adam',
  positions: 16,
  zone: 'UTC',
  model,
  people: analysts.map((e) => ({ ...e, model })),
} as const
function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'folder check '))
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { force: true, recursive: true })
  })
  const company = randomUUID()
  const envelope = (command: Command): Envelope => ({
    company,
    expected: store.list().find((c) => c.id === company)?.revision ?? 0,
    command,
    request: randomUUID(),
  })
  const send = (command: Command) => store.apply(envelope(command)).snapshot
  send(create)
  const path = (...parts: string[]) => join(home, 'company-001', ...parts)
  const read = (name: string) => readFileSync(path(name), 'utf8')
  const write = (name: string, text: string) => writeFileSync(path(name), text)
  const get = () => store.get(company)
  const resources = (employee = 'E-101') => store.resources(company, employee)
  const poll = (now: number) => store.receive(get(), now)
  function reopen() {
    store.close()
    store = new Store(home)
  }
  function turn(output: string) {
    const lease = randomUUID()
    store.step(company, { type: 'claim', id: 'W-1', lease })
    return store.step(company, { type: 'finish', lease, inputTokens: 135, outputTokens: 36, output })
  }
  function receipts() {
    return readdirSync(path('receipts'))
      .filter((n) => n.endsWith('.txt'))
      .map((n) => read(`receipts/${n}`))
      .join('\n')
  }
  return {
    get store() {
      return store
    },
    company,
    send,
    envelope,
    path,
    read,
    write,
    get,
    resources,
    poll,
    reopen,
    turn,
    receipts,
  }
}
const signal = new AbortController().signal
const accepted = JSON.stringify({
  decision: 'accept',
  reason: 'The draft includes the required day and room.',
})
const draft = 'Please visit the Willow room on Tuesday.'
const brief = '@save/brain\nWrite a notice using @library/brain/notice.md.'
const writing = { type: 'write', title: 'Notice', brief, owner: 'E-101', reviewer: 'E-102' } as const

test('A stable inbox item is an ordinary metered request, deduplicated across edits and restarts', (t) => {
  const f = setup(t)
  const name = 'inbox/E-101 Question.txt'
  f.write(name, 'Partial')
  assert.equal(f.poll(100).memos.length, 0)
  f.write(name, 'What day?')
  assert.equal(f.poll(3400).memos.length, 0)
  assert.equal(f.poll(3500).memos.length, 0)
  const request = f.poll(6500).memos[0]
  assert.equal(request.body, 'What day?')
  assert.match(f.receipts(), /Accepted · M-1 · E-101/)
  const lease = randomUUID()
  f.store.step(f.company, { type: 'answer', id: 'M-1', lease })
  f.store.step(f.company, { type: 'finish', lease, inputTokens: 80, outputTokens: 3, output: 'Tuesday.' })
  assert.match(f.read('desks/E-101/messages/M-2.txt'), /Tuesday\./)
  f.reopen()
  f.poll(10000)
  assert.equal(f.poll(14000).memos.length, 2)
  f.write(name, 'What time?')
  f.poll(18000)
  assert.equal(f.poll(22000).memos.length, 3)
  assert.equal(f.get().turns.length, 1)
})

test('Paused companies ignore the inbox. A rejected item remains rejected after restart', (t) => {
  const f = setup(t)
  f.send({ type: 'pause', value: true })
  f.write('inbox/E-101 Task.txt', 'password=do-not-submit')
  f.write('inbox/E-102 Request.txt', 'Basic inventory question')
  f.poll(100)
  f.poll(4000)
  assert.equal(f.receipts(), '')
  f.send({ type: 'pause', value: false })
  f.poll(8000)
  f.poll(12000)
  f.poll(16000)
  assert.match(f.receipts(), /Rejected/)
  assert.doesNotMatch(f.receipts(), /do-not-submit/)
  assert.equal(f.get().memos.length, 1)
  assert.equal(f.get().memos[0].recipient, 'E-102')
  f.reopen()
  f.poll(20000)
  assert.equal(f.poll(24000).memos.length, 1)
})

test('Ordinary chat and assignments can request verified Library folder hints without expanding the contents', (t) => {
  const f = setup(t)
  mkdirSync(f.path('library/reference/Field notes'))
  f.write('library/reference/Field notes/notes.md', 'Open this only on demand.')
  f.write('library/dispatch.md', 'Friday')
  f.write('library/restricted.txt', 'password: withheld')
  const desk = f.resources()
  const folder = '@"library/reference/Field notes/"'
  assert.throws(() => desk.references(folder))
  const refs = desk.references(`Read ${folder} and @library/dispatch.md.`, true)
  assert(refs.includes('"path":"library/reference/Field notes","folder":true'))
  assert.match(refs, /Friday/)
  assert.doesNotMatch(refs, /Open this only on demand/)
  mkdirSync(f.path('library/.hidden'))
  mkdirSync(f.path('library/private'))
  for (const ref of [
    '@library/.hidden',
    '@library/private',
    '@library/../desks',
    '@library/missing',
    '@library/restricted.txt',
    '@desk/files',
  ])
    assert.throws(() => desk.references(ref, true))
  if (process.platform !== 'win32') {
    symlinkSync(f.path('library/reference'), f.path('library/shortcut'))
    assert.throws(() => desk.references('@library/shortcut', true))
  }
})

test('Referenced data stays within a single company and desk and never causes recursive loading', async (t) => {
  const f = setup(t)
  f.write('library/notes.md', '@desk/note.md\n@tools/bad.js hello')
  f.write('desks/E-101/files/note.md', 'Only Miles')
  f.write('desks/E-102/files/note.md', 'Only Julian')
  f.write('tools/get started.txt', 'Use the green handle')
  const ask = f.resources()
  const refs = ask.references('Read @"guide/get started.txt" (@desk/note.md) and @library/notes.md.')
  assert.match(refs, /Only Miles/)
  assert.match(refs, /green handle/)
  assert.doesNotMatch(refs, /Only Julian/)
  const local = await ask.question('M-1', 'Read @library/notes.md', signal)
  assert.doesNotMatch(local.notes, /Only Miles/)
  assert.equal(await local.reply('@tools/bad.js hello'), '@tools/bad.js hello')
  assert.equal(ask.references('unrelated text'), '')
  f.write('library/large.md', '🏢'.repeat(2800))
  assert.match(ask.references('@library/large.md'), /"partial":true/)
  for (const ref of [
    '@library/../desks/E-102/job.md',
    '@desk/../../E-102/files/note.md',
    '@library/.git/config',
    '@library//etc/passwd',
  ])
    assert.throws(() => ask.references(ref))
  assert.throws(() => f.store.catalog(f.company, 'desk', ['E-999']))
  const other = randomUUID()
  f.store.apply({ company: other, command: create, expected: 0, request: randomUUID() })
  assert.throws(() => f.store.resources(other, 'E-101').references('@library/notes.md'))
  assert.deepEqual(
    f.store.catalog(other, 'library', []).entries,
    ['art', 'branding', 'metrics', 'policies', 'reference', 'templates'].map((name) => ({
      name,
      kind: 'folder',
    })),
  )
  const backup = randomUUID()
  f.store.apply({
    company: backup,
    command: { type: 'restore', snapshot: f.get() },
    expected: 0,
    request: randomUUID(),
  })
  assert.throws(() => f.store.catalog(backup, 'library', []))
  assert.throws(() => f.store.metrics(backup), /working company/)
})

const header = 'period,metric,value,unit,source'
const sales = '2026-11,Revenue,15231.56,USD,Shopify'

test('Metrics follow manual edits and atomic export replacements without modifying the company', (t) => {
  const f = setup(t)
  const view = () => f.store.metrics(f.company)
  const before = f.get().revision
  assert.deepEqual(view(), { rows: [], errors: [] })
  const path = 'library/metrics/sales.csv'
  f.write(path, `\uFEFF${header}\r\n${sales}\r\n`)
  const { rows, errors } = view()
  assert.deepEqual(errors, [])
  assert(rows[0].modified > 0)
  assert.deepEqual(rows, [
    {
      file: 'metrics/sales.csv',
      period: '2026-11',
      metric: 'Revenue',
      value: 15231.56,
      unit: 'USD',
      source: 'Shopify',
      modified: rows[0].modified,
    },
  ])
  f.write(
    'library/metrics/.pending',
    `${header}\n2026-10,"Refunds, net",-42,USD,Shopify\n2026-12-03,Sales,4,orders,Store`,
  )
  assert.deepEqual(view().rows, rows)
  renameSync(f.path('library/metrics/.pending'), f.path(path))
  assert.deepEqual(
    view().rows.map((r) => [r.metric, r.value]),
    [
      ['Sales', 4],
      ['Refunds, net', -42],
    ],
  )
  const other = randomUUID()
  f.store.apply({ company: other, command: create, expected: 0, request: randomUUID() })
  assert.deepEqual(f.store.metrics(other), { rows: [], errors: [] })
  assert.equal(f.get().revision, before)
  assert.equal(f.get().turns.length, 0)
})

test('A reviewed CSV is attributed only to its matching employee, work and original bytes', (t) => {
  for (const fenced of [true, false]) {
    const f = setup(t)
    const view = () => f.store.metrics(f.company)
    const csv = `${header}\n${sales}`
    f.send({ ...writing, brief: `@save/metrics\nWrite only CSV.\n${csv}` })
    const text = fenced ? ['```csv', csv, '```'].join('\n') : csv
    f.turn(text)
    assert.deepEqual(view(), { rows: [], errors: [] })
    f.turn(JSON.stringify({ decision: 'accept', reason: 'The November revenue matches the brief.' }))
    f.reopen()
    const target = 'metrics/agent-office/E-101-W-1.md'
    assert.equal(f.read(`library/${target}`), text)
    assert.deepEqual(view().errors, [])
    assert.deepEqual(
      view().rows.map((r) => [r.file, r.author, r.work, r.value]),
      [[target, 'E-101', 'W-1', 15231.56]],
    )
    f.write(`library/${target}`, text.replace('15231.56', '1'))
    f.write('library/metrics/agent-office/E-102-W-1.md', text)
    assert.equal(view().rows.length, 0)
    assert.equal(view().errors.length, 2)
  }
})

test('Unreadable or malformed metrics never partially load or expose private content', (t) => {
  const f = setup(t)
  const view = () => f.store.metrics(f.company)
  f.write('library/metrics/good.csv', `${header}\n${sales}`)
  for (const row of [
    '2026-02-29,Sales,10,USD,Store',
    '2026-01,Sales,10,USD',
    '2026-01,Sales,NaN,USD,Store',
    '2026-01,Sales,1e99,USD,Store',
    '2026-01,Sales,987654321012.3456,USD,Store',
    '2026-01,=1+2,0,USD,Store',
    '2026-01,Sales,1,USD,password=hidden',
    sales.replace('15231.56', '1'),
    'x'.repeat(32768),
    Array(366).fill(sales).join('\n'),
  ]) {
    f.write('library/metrics/bad.csv', `${header}\n${sales}\n${row}`)
    const result = view()
    assert.deepEqual(
      result.rows.map((r) => r.file),
      ['metrics/good.csv'],
    )
    assert.equal(result.errors.length, 1)
    assert(!JSON.stringify(result).includes('hidden'))
  }
  mkdirSync(f.path('library/metrics/.git'))
  assert.equal(view().rows.length, 0)
})

test('Writing inbox freezes the source and only the accepted draft reaches the targeted checkout', (t) => {
  const f = setup(t)
  mkdirSync(f.path('library/brain'))
  f.write('library/brain/notice.md', 'Tuesday at Willow')
  f.write('inbox/E-101+E-102 Notice.md', brief)
  f.poll(100)
  const c = f.poll(3300)
  assert.match(f.receipts(), /Accepted · W-1/)
  const source = file(c, c.jobs[0].source)
  assert.match(source.body, /Tuesday at Willow/)
  f.write('library/brain/notice.md', 'Wednesday')
  assert.doesNotMatch(writingPrompt(c, c.jobs[0]), /@save|Wednesday/)
  const review = f.turn(draft)
  assert.match(writingPrompt(review, review.jobs[0]), /Tuesday at Willow/)
  const target = 'library/brain/agent-office/E-101-W-1.md'
  assert(!existsSync(f.path(target)))
  f.reopen()
  assert.equal(f.turn(accepted).jobs[0].stage, 'complete')
  assert.equal(f.read(target), draft)
  assert.match(f.receipts(), /Saved locally/)
  f.write(target, 'Revised by owner')
  f.reopen()
  assert.equal(f.read(target), 'Revised by owner')
  assert.equal(f.get().turns.length, 2)
})

test('A changed checkout, existing file or rejected review cannot receive a draft', (t) => {
  for (const mode of ['changed', 'existing', 'blocked']) {
    const f = setup(t)
    mkdirSync(f.path('library/brain'))
    f.write('library/brain/notice.md', 'Tuesday at Willow')
    const request = f.envelope(writing)
    f.store.apply(request)
    rmSync(f.path('library/brain/notice.md'))
    assert.equal(f.store.apply(request).replay, true)
    f.turn(draft)
    const target = 'library/brain/agent-office/E-101-W-1.md'
    if (mode === 'changed') {
      renameSync(f.path('library/brain'), f.path('library/old'))
      mkdirSync(f.path('library/brain'))
    }
    if (mode === 'existing') {
      mkdirSync(f.path('library/brain/agent-office'))
      f.write(target, 'Original')
    }
    f.turn(
      mode === 'blocked'
        ? JSON.stringify({ decision: 'block', reason: 'Need more evidence from the owner.' })
        : accepted,
    )
    if (mode === 'existing') assert.equal(f.read(target), 'Original')
    else assert(!existsSync(f.path(target)))
    assert.match(f.receipts(), mode === 'blocked' ? /blocked/ : /Library copy failed/)
  }
})

test('An unauthorized tool fails before generation with a usable receipt on disk', async (t) => {
  const f = setup(t)
  const calls: Request[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(new Request(url, options))
    return Response.json({ models: [{ name: 'local', digest: 'a'.repeat(64), size: 15_000_000 }] })
  })
  f.send({ type: 'ask', recipient: 'E-101', body: '@tools/secret hello' })
  f.send({ type: 'background', value: true })
  await new Scheduler(f.store).tick()
  assert.deepEqual(
    calls.map((r) => [r.method, r.url, r.body, [...r.headers]]),
    [['GET', 'http://127.0.0.1:11434/api/tags', null, []]],
  )
  const state = budgetState(f.get(), Date.now())
  assert.equal(state.pending, 0)
  assert.equal(state.spent, 0)
  assert.equal(f.get().turns.length, 1)
  assert.equal(f.get().turns[0].input, 0)
  assert.equal(f.get().turns[0].output, 0)
  assert.equal(f.get().memos[0].state, 'failed')
  assert.match(f.read('receipts/M-1.txt'), /approve this version/)
  assert(!existsSync(f.path('receipts/M-1-tool.json')))
})

const supported =
  process.platform === 'linux' &&
  process.arch === 'x64' &&
  process.versions.node.startsWith('24.') &&
  existsSync('/usr/bin/prlimit') &&
  existsSync('/usr/bin/bwrap')
test('Tool grants are desk-specific and pinned from prompt to execution and delivery', {
  skip: !supported,
}, async (t) => {
  const f = setup(t)
  const source = 'return input.toUpperCase()'
  const code = 'tools/all caps.js'
  const grants = 'desks/E-101/tools.txt'
  const command = '@"tools/all caps.js" twelve'
  const ask = f.resources()
  f.write(code, source)
  f.write(grants, `${digest(source)} all caps.js\n`)
  await assert.rejects(f.resources('E-102').question('M-1', command, signal), /approve/)
  const choice = await ask.question('M-1', 'Capitalize this word', signal)
  assert.deepEqual(choice.tools, ['@"tools/all caps.js"'])
  assert.equal(await choice.reply(`A sample ${command}`), `A sample ${command}`)
  await assert.rejects(choice.reply(`${command}\n${command}`), /one approved/)
  assert.match(await choice.reply(`Here is the calculation.\n\n${command}`), /TWELVE/)
  const receipt = JSON.parse(f.read('receipts/M-1-tool.json'))
  assert.equal(receipt.source, digest(source))
  assert.equal(receipt.output, 'TWELVE')
  const explicit = await ask.question('M-3', command, signal)
  assert.match(explicit.notes, /TWELVE/)
  const modified = 'return input.toLowerCase()'
  f.write(code, modified)
  await assert.rejects(explicit.reply('Result'), /approve/)
  await assert.rejects(ask.question('M-5', command, signal), /approve/)
  f.write(grants, `${digest(modified)} all caps.js\n`)
  await assert.rejects(choice.reply(command), /approve/)
  rmSync(f.path(grants))
  symlinkSync(f.path('desks/E-102/tools.txt'), f.path(grants))
  await assert.rejects(ask.question('M-5', command, signal), /approve/)
})

test('One explicit review approval recovers after a lost response without a second push', async (t) => {
  const f = setup(t)
  mkdirSync(f.path('library/brain'))
  f.write('library/brain/notice.md', 'Tuesday at Willow')
  f.send(writing)
  f.turn(draft)
  f.turn(accepted)
  const disk = new DeskDisk(f.path('..'))
  const database = f.path('..', 'ledger.db')
  let db = new DatabaseSync(database)
  t.after(() => db.close())
  const permission = Approval.parse({
    company: f.company,
    employee: 'E-101',
    work: 'W-1',
    library: 'brain',
    repository: 'studio/brain',
    base: 'c'.repeat(40),
    sha256: digest(draft),
  })
  const oid = 'f'.repeat(40)
  const branch = `agent-office/${f.company}/W-1`
  let sent = 0,
    reads = 0,
    visible = false
  const adapter = {
    async pushReview(
      update: ReviewUpdate,
      signal: AbortSignal,
      authorize: (commit: string) => void,
    ): Promise<string> {
      assert.equal(update.branch, branch)
      assert.equal(signal.aborted, false)
      assert.equal(update.body, draft)
      assert.equal(update.path, 'agent-office/E-101-W-1.md')
      authorize(oid)
      assert.equal(db.prepare('SELECT oid FROM git_delivery').get()?.oid, oid)
      sent++
      throw Error('Reply lost')
    },
    async verifyReview(update: ReviewUpdate, commit: string) {
      assert.equal(update.branch, branch)
      assert.equal(commit, oid)
      reads++
      return visible
    },
  }
  const invoke = (p = permission) => deliverReview(db, disk, 'company-001', f.get, p, signal, adapter)
  await assert.rejects(invoke({ ...permission, sha256: digest('different') }))
  await assert.rejects(invoke({ ...permission, employee: 'E-102' }))
  await assert.rejects(invoke({ ...permission, library: 'other' }))
  f.send({ type: 'pause', value: true })
  await assert.rejects(invoke())
  f.send({ type: 'pause', value: false })
  f.write('library/brain/agent-office/E-101-W-1.md', 'Owner edited')
  await assert.rejects(invoke())
  assert.equal(sent, 0)
  f.write('library/brain/agent-office/E-101-W-1.md', draft)
  await assert.rejects(invoke(), /Reply lost/)
  assert.equal(JSON.parse(f.read('receipts/W-1-git-attempt.json')).verified, false)
  db.close()
  db = new DatabaseSync(database)
  await assert.rejects(invoke({ ...permission, repository: 'studio/other' }), /original/)
  await assert.rejects(invoke(), /unknown/)
  visible = true
  const result = { branch, commit: oid, verified: true }
  assert.deepEqual(await invoke(), result)
  assert.deepEqual(await invoke(), result)
  assert.equal(JSON.parse(f.read('receipts/W-1-git-verified.json')).commit, oid)
  assert.equal(sent, 1)
  assert.equal(reads, 2)
})

test('Review transport sees no changed file or paused company at dispatch', async (t) => {
  const f = setup(t)
  mkdirSync(f.path('library/brain'))
  f.write('library/brain/notice.md', 'Tuesday at Willow')
  f.send(writing)
  f.turn(draft)
  f.turn(accepted)
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const permission = Approval.parse({
    company: f.company,
    employee: 'E-101',
    work: 'W-1',
    library: 'brain',
    repository: 'studio/brain',
    base: 'c'.repeat(40),
    sha256: digest(draft),
  })
  const disk = new DeskDisk(f.path('..'))
  const approved = async (change: () => void) =>
    deliverReview(db, disk, 'company-001', f.get, permission, signal, {
      async pushReview(_update, _signal, authorize) {
        change()
        authorize('e'.repeat(40))
        throw Error('Authorization unexpectedly succeeded.')
      },
      async verifyReview() {
        throw Error('No verification expected.')
      },
    })
  await assert.rejects(
    approved(() => f.send({ type: 'pause', value: true })),
    /Review the completed/,
  )
  f.send({ type: 'pause', value: false })
  await assert.rejects(
    approved(() => f.write('library/brain/agent-office/E-101-W-1.md', 'New content')),
    /Review the completed/,
  )
  assert.equal(db.prepare('SELECT count(*) AS n FROM git_delivery').get()?.n, 0)
  await assert.rejects(f.store.pushReview({ ...permission, body: 'Replace draft' }), /Invalid Git review/)
})

test('A reviewed checkout reaches one real Git branch without changing main or publishing adjacent files', {
  skip: process.platform !== 'linux',
}, async (t) => {
  const f = setup(t)
  const repo = f.path('../isolated.git')
  const home = f.path('..')
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, {
      cwd: home,
      encoding: 'utf8',
      env: { HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' },
    }).trim()
  git('init', '--bare', '--template=', '--initial-branch=main', repo)
  const tree = git('--git-dir', repo, 'mktree')
  const base = git(
    '--git-dir',
    repo,
    '-c',
    'user.name=Owner',
    '-c',
    'user.email=owner@example.invalid',
    'commit-tree',
    tree,
    '-m',
    'Initial',
  )
  git('--git-dir', repo, 'update-ref', 'refs/heads/main', base)
  git('clone', '-q', repo, f.path('library/brain'))
  f.write('library/brain/notice.md', 'Tuesday at Willow')
  f.send(writing)
  f.turn(draft)
  f.turn(accepted)
  const disk = new DeskDisk(home)
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const p = Approval.parse({
    company: f.company,
    employee: 'E-101',
    work: 'W-1',
    library: 'brain',
    repository: 'studio/brain',
    base,
    sha256: digest(draft),
  })
  const adapter = reviewTransport(() => ({ url: repo, env: { GIT_ALLOW_PROTOCOL: 'file' } }))
  const receipt = await deliverReview(db, disk, 'company-001', f.get, p, signal, adapter)
  assert.equal(receipt.verified, true)
  assert.equal(git('--git-dir', repo, 'rev-parse', 'main'), base)
  assert.equal(git('--git-dir', repo, 'rev-parse', receipt.branch), receipt.commit)
  assert.equal(
    git('--git-dir', repo, 'ls-tree', '-r', '--name-only', receipt.branch),
    'agent-office/E-101-W-1.md',
  )
  assert.equal(git('--git-dir', repo, 'show', `${receipt.branch}:agent-office/E-101-W-1.md`), draft)
  assert.equal(git('-C', f.path('library/brain'), 'rev-parse', 'HEAD'), base)
})
