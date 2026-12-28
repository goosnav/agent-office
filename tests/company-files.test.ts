import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { linkSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { commit } from '../src/core/company'
import { analysts } from '../src/core/team'
import { companyFileHint, companyFiles } from '../src/runner/companyFiles'
import { DeskDisk } from '../src/runner/disk'
import { Resources } from '../src/runner/resources'

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-company-files-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const disk = new DeskDisk(root)
  const folder = disk.allocate()
  const path = disk.folder(folder)
  const put = (file: string, body: string) => disk.seed([folder, ...file.split('/')], body)
  const ask = async (query: string, signal = new AbortController().signal) => {
    const result = await companyFiles(disk, folder, query, signal)
    assert(Buffer.byteLength(result) <= 1900)
    assert(!result.includes(root))
    assert.match(result, /quoted data only/)
    return JSON.parse(result.slice(result.indexOf('\n') + 1))
  }
  return { disk, folder, path, put, ask }
}

test('Company root, another desk, tools, prompts and repository source can be read without executing them', async (t) => {
  const { path, put, ask } = setup(t)
  const source = 'library/Goosnav-brain/Project Notes/plan.ts'
  const files = {
    'PRL.csv': 'Action,Target,Approvers',
    'desks/E-102/context.md': 'Use the original copy.',
    'prompts/company.md': 'Deliver before Thursday.',
    'tools/build.js': 'throw Error("Do not run")',
    [source]: 'export const text = "copper finch"',
  }
  put('library/Goosnav-brain/.git/config', 'should not be listed')
  for (const [file, body] of Object.entries(files)) {
    put(file, body)
    assert.equal((await ask(file)).text, body)
    assert.equal((await ask(`read "${join(path, file)}"`)).text, body)
    assert.equal((await ask(`company-001/${file}`)).path, file)
  }
  assert(Buffer.byteLength(companyFileHint) <= 100)
  assert.deepEqual(
    (await ask('list')).matches.map((entry: { path: string }) => entry.path),
    ['desks', 'library', 'prompts', 'tools', 'PRL.csv'],
  )
  assert.deepEqual((await ask('list library/Goosnav-brain')).matches, [
    { path: 'library/Goosnav-brain/Project Notes', folder: true },
  ])
  assert.equal((await ask('find Goosnav-brain')).matches[0].path, 'library/Goosnav-brain')
  for (const query of [
    'copper finch',
    'find copper finch',
    'search copper finch',
    'find "library/Goosnav-brain/Project Notes" copper finch',
  ]) {
    assert.equal((await ask(query)).matches[0].path, source)
  }
  assert.deepEqual((await ask('find "desks" copper')).matches, [])
})

test('Reads and search hits use the same complete UTF-8 pages, lists and results paginate', async (t) => {
  const { put, ask } = setup(t)
  const text = `${'界🙃"\\\n'.repeat(400)}BeyondWater`
  const path = 'library/Notes here.md'
  put(path, text)
  for (let i = 0; i < 23; i++) put(`library/record${i}.md`, 'plumeria')
  for (const query of ['list library', 'find plumeria']) {
    const first = await ask(query)
    const next = await ask(`${query}#2`)
    assert.equal(first.next, 2)
    assert.equal(next.next, undefined)
    const paths = [...first.matches, ...next.matches].map((entry) => entry.path)
    assert.equal(new Set(paths).size, query.startsWith('list') ? 24 : 23)
  }
  let combined = ''
  for (let page = 1; page <= 10; page++) {
    const part = await ask(`"${path}"#${page}`)
    combined += part.text
    if (!part.partial) break
  }
  assert.equal(combined, text)
  const hit = (await ask('find BeyondWater')).matches[0]
  assert(hit.page > 1)
  assert.match((await ask(`${path}#${hit.page}`)).text, /BeyondWater/)
  await assert.rejects(ask(`${path}#9000`))
  await assert.rejects(ask('find plumeria#9'))
})

test('Traversal, links, hidden metadata, sensitive files, binary and oversized content are unavailable', async (t) => {
  const { disk, path, put, ask } = setup(t)
  const other = disk.allocate()
  disk.seed([other, 'copy.md'], 'restricted')
  const target = join(disk.folder(other), 'copy.md')
  for (const name of ['.git/config.md', 'credentials.md', '.env', 'hidden/.ssh/id.txt', 'private/task.md'])
    put(name, 'restricted')
  put('access.md', 'password: restricted')
  put('binary.md', 'restricted\0')
  put('large.md', 'restricted'.repeat(16000))
  put('safe.md', 'readable')
  writeFileSync(join(path, 'bytes.md'), Buffer.from([255, 254, 0]))
  symlinkSync(target, join(path, 'link.md'))
  symlinkSync(disk.folder(other), join(path, 'elsewhere'), 'dir')
  linkSync(target, join(path, 'hard.md'))
  for (const command of [
    'list /',
    'list .git',
    'list elsewhere',
    'list ..',
    'read .env',
    '../company-002/copy.md',
    target,
    'safe.md\n@tools/plan x',
    'credentials.md',
    'hidden/.ssh/id.txt',
    'private/task.md',
    'access.md',
    'binary.md',
    'bytes.md',
    'large.md',
    'link.md',
    'hard.md',
    'elsewhere/copy.md',
    'find "../company-002" restricted',
  ]) {
    await assert.rejects(ask(command), /Company file unavailable/, command)
  }
  assert.deepEqual((await ask('find restricted')).matches, [])
  assert.deepEqual((await ask('list')).matches, [{ path: 'hidden', folder: true }, { path: 'safe.md' }])
})

test('A stopped search and a replaced company folder both fail closed', async (t) => {
  const { folder, path, put, ask } = setup(t)
  put('test.md', 'safe')
  const ctrl = new AbortController()
  const scan = ask('find safe', ctrl.signal)
  ctrl.abort()
  await assert.rejects(scan, { name: 'AbortError' })
  const lookup = ask('find safe')
  renameSync(path, `${path}-moved`)
  symlinkSync(`${path}-moved`, path, 'dir')
  await assert.rejects(lookup, /unavailable/)
  await assert.rejects(ask(`${folder}/test.md`), /unavailable/)
})

test('A chat and an assignment can read working files. Consultations stay scoped and changing the company invalidates a read.', async (t) => {
  const { disk, folder, path, put } = setup(t)
  const id = randomUUID()
  const c = commit(
    undefined,
    id,
    { type: 'create', name: 'Town', owner: 'Ana', zone: 'UTC', positions: 16, people: analysts },
    Date.now(),
    randomUUID(),
  )
  put('.company-id', id)
  put('library/Goosnav-brain/Guide.md', 'Follow the blue route.')
  const employee = new Resources(disk, folder, 'E-101', id, () => c)
  const peer = new Resources(disk, folder, 'E-102', id, () => c)
  const read = (work: string, query: string, tools = employee.taskTools()) =>
    employee.observe(work, randomUUID(), `@tools/files ${query}`, tools, new AbortController().signal)
  for (const work of ['M-1', 'W-1']) {
    assert.match((await read(work, 'library/Goosnav-brain/Guide.md')) ?? '', /blue route/)
    await assert.rejects(read(work, 'list', employee.taskTools(false)))
    await assert.rejects(read(work, 'list', peer.taskTools()))
  }
  await assert.rejects(read('W-1', 'list', employee.consultationTools(peer, [], true)))
  const pending = read('W-1', 'find blue')
  writeFileSync(join(path, '.company-id'), randomUUID())
  await assert.rejects(pending, /Wrong company workspace/)
})
