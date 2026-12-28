import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { commit } from '../src/core/company'
import { analysts } from '../src/core/team'
import { DeskDisk } from '../src/runner/disk'
import { Resources } from '../src/runner/resources'

const deskGrant = 'desks/E-101/tools.txt'
const rankGrant = 'permissions/specialist.txt'
const note = 'library/brain/nested/cedar.md'

function office(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-library-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const disk = new DeskDisk(root)
  function create(folder: string) {
    const id = randomUUID()
    const path = (name: string) => join(root, folder, name)
    const put = (name: string, text: string) => {
      mkdirSync(dirname(path(name)), { recursive: true })
      writeFileSync(path(name), text)
    }
    put('.company-id', id)
    const company = commit(
      undefined,
      id,
      { type: 'create', name: 'Archive', owner: 'Ada', positions: 16, zone: 'UTC', people: analysts },
      Date.now(),
      randomUUID(),
    )
    const desk = (employee = 'E-101') => new Resources(disk, folder, employee, id, () => company)
    return { path, put, desk }
  }
  return { ...create('company-001'), create }
}

async function read(desk: Resources, selector: string, tools = desk.taskTools()) {
  const line = `@tools/reference ${selector}`
  return (await desk.observe('W-1', randomUUID(), line, tools, new AbortController().signal)) ?? ''
}

test('Rank and desk grants combine for search, listing and paged reads inside a checkout', async (t) => {
  const { desk, put } = office(t)
  put(rankGrant, 'browse library/brain')
  put(deskGrant, 'browse library/atlas')
  put('library/brain/.git/HEAD', 'ref: refs/heads/main')
  put('library/brain/index.md', 'Contents')
  put(note, `cedar 森 ${'x'.repeat(1800)} late marker`)
  put('library/atlas/cedar-map.md', 'cedar forest')
  const hits = await read(desk(), 'find cedar')
  assert.match(hits, /cedar\.md/)
  assert.match(hits, /cedar-map\.md/)
  assert.match(await read(desk(), 'find late marker'), /cedar\.md/)
  assert.match(await read(desk(), 'list library/brain'), /index\.md/)
  assert.match(await read(desk('E-102'), note), /森/)
  assert.match(await read(desk(), `${note}#2`), /late marker/)
  assert.equal(await read(desk(), `${note}#page2`), await read(desk(), `"${note}"#2`))
  await assert.rejects(read(desk(), 'library/other/file.md#page2'), /grant/)
  for (let i = 0; i < 80; i++) put(`library/brain/archive-entry-number-${i}.md`, 'entry')
  const next = await read(desk(), 'list library/brain#2')
  assert.match(next, /archive-entry-number-/)
  assert(Buffer.byteLength(next) <= 1900)
})

test('Only explicit library subfolder grants authorize descendants', async (t) => {
  const { desk, put } = office(t)
  put(note, 'cedar')
  put('desks/E-101/files/team/plan.md', 'desk only')
  put('tools/team/plan.md', 'tool only')
  put(deskGrant, 'read library/brain\nbrowse library\nbrowse desk/team\nbrowse guide/team\nbrowse tools/team')
  for (const target of [note, 'desk/team/plan.md', 'guide/team/plan.md', 'tools/team/plan.md'])
    await assert.rejects(read(desk(), target))
})

test('Browsing excludes siblings, hidden files, links and credential content from discovery and reads', async (t) => {
  const { desk, put, path } = office(t)
  put(deskGrant, 'browse library/brain')
  put(note, 'cedar')
  const blocked = [
    'library/brainstorm/cedar-outside.md',
    'library/brain/.git/cedar-config.md',
    'library/brain/.cedar-hidden.md',
    'library/brain/cedar-unsafe.md',
  ]
  for (const file of blocked) put(file, 'cedar forbidden')
  put(blocked[3], 'cedar forbidden\napi_key = example')
  put('library/elsewhere.md', 'cedar forbidden')
  linkSync(path('library/elsewhere.md'), path('library/brain/cedar-hard.md'))
  symlinkSync(
    path('library/brainstorm'),
    path('library/brain/redirect'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  for (const target of [
    ...blocked,
    'library/brain/cedar-hard.md',
    'library/brain/redirect/cedar-outside.md',
    'library/brain/../brainstorm/cedar-outside.md',
  ])
    await assert.rejects(read(desk(), target))
  const hits = await read(desk(), 'find cedar')
  assert.match(hits, /cedar\.md/)
  assert.doesNotMatch(hits, /cedar-|forbidden/)
  assert.doesNotMatch(
    await read(desk(), 'list library/brain'),
    /\.git|cedar-hidden|redirect|cedar-hard|cedar-unsafe|forbidden/,
  )
})

test('Every read requires an original and current grant for this desk in this company', async (t) => {
  const a = office(t)
  const b = a.create('company-002')
  a.put(note, 'first company')
  b.put(note, 'other company')
  a.put(deskGrant, 'browse library/brain')
  const tools = a.desk().taskTools()
  assert.match(await read(a.desk(), note, tools), /first company/)
  await assert.rejects(read(a.desk('E-102'), note, tools))
  await assert.rejects(read(b.desk(), note, tools))
  a.put('library/other/new.md', 'new grant')
  a.put(deskGrant, 'browse library/other')
  await assert.rejects(read(a.desk(), note, tools))
  await assert.rejects(read(a.desk(), 'library/other/new.md', tools))
  assert.match(await read(a.desk(), 'library/other/new.md'), /new grant/)
})

function payload(response: string) {
  assert(Buffer.byteLength(response) <= 1900)
  return JSON.parse(response.slice(response.indexOf('\n') + 1))
}

test('A partial search can be narrowed to a quoted subfolder but never outside a grant', async (t) => {
  const { desk, put } = office(t)
  put(deskGrant, 'browse library/brain')
  for (let i = 0; i < 100; i++) put(`library/brain/old-${i}.md`, 'old')
  const folder = 'library/brain/Vendor Records'
  const path = `${folder}/stock cards.txt`
  put(path, 'Meridian 210')
  const d = desk()
  const initial = payload(await read(d, 'find meridian'))
  assert.equal(initial.partial, true)
  assert.deepEqual(initial.matches, [])
  assert.deepEqual(payload(await read(d, `find "${folder}" Meridian`)), {
    partial: false,
    matches: [{ path, page: 1 }],
  })
  assert.equal(payload(await read(d, `"${path}"#1`)).text, 'Meridian 210')
  for (const outside of ['library/brainstorm', 'library/brain/../elsewhere', 'library/brain/.git']) {
    await assert.rejects(read(d, `find "${outside}" meridian`), /grant/)
    await assert.rejects(read(d, `list ${outside}`), /grant/)
  }
  await assert.rejects(read(d, 'list library/brain/missing'), { message: 'Library folder unavailable.' })
})

test('Search reports crossing phrases using the original Unicode and JSON page boundaries', async (t) => {
  const { desk, put } = office(t)
  put(deskGrant, 'browse library/brain')
  const d = desk()
  const prefix = 'İ"\t森'.repeat(135)
  put(note, prefix + 'a'.repeat(2000))
  const length = payload(await read(d, note)).text.length
  const key = 'Riverside (A+B)'
  const content = `${prefix}${'a'.repeat(length - prefix.length - 4)}${key} 210`
  put(note, content)
  assert.deepEqual(payload(await read(d, `find ${key}`)).matches, [{ path: note, page: 1, through: 2 }])
  assert.equal(payload(await read(d, note)).text + payload(await read(d, `${note}#2`)).text, content)
  assert.deepEqual(payload(await read(d, 'find 210')).matches, [{ path: note, page: 2 }])
})

test('Existing folder grants never authorize an exchanged capability even with identical roots', async (t) => {
  const a = office(t)
  const b = a.create('company-002')
  for (const org of [a, b]) {
    org.put(rankGrant, 'browse library/brain')
    org.put(note, 'Meridian')
  }
  const tools = a.desk().taskTools()
  for (const d of [a.desk('E-102'), b.desk()]) {
    assert.match(await read(d, 'find Meridian'), /cedar\.md/)
    for (const q of ['find Meridian', 'list library/brain', note])
      await assert.rejects(read(d, q, tools), /another company or employee/)
  }
  a.put('.company-id', randomUUID())
  await assert.rejects(read(a.desk(), 'find Meridian', tools), /Wrong company/)
})

test('New files appear on demand. Revoking the folder keeps only explicitly granted file reads.', async (t) => {
  const { desk, put } = office(t)
  put(deskGrant, `read ${note}\nbrowse library/brain`)
  put(note, 'past')
  const d = desk()
  const tools = d.taskTools()
  assert.deepEqual(payload(await read(d, 'find recent', tools)).matches, [])
  const path = 'library/brain/today.md'
  put(path, 'recent')
  assert.deepEqual(payload(await read(d, 'find recent', tools)).matches, [{ path, page: 1 }])
  put(deskGrant, `read ${note}`)
  await assert.rejects(read(d, 'find recent', tools), /grant/)
  await assert.rejects(read(d, path, tools), /grant/)
  assert.equal(payload(await read(d, note, tools)).text, 'past')
})

test('A stop or revocation during a search discards its results', async (t) => {
  const { desk, put } = office(t)
  put(deskGrant, 'browse library/brain')
  put(note, 'Meridian')
  const d = desk()
  const cancel = new AbortController()
  const search = d.observe(
    'W-1',
    randomUUID(),
    '@tools/reference find Meridian',
    d.taskTools(),
    cancel.signal,
  )
  cancel.abort()
  await assert.rejects(search, { name: 'AbortError' })
  const pending = read(d, 'find Meridian')
  put(deskGrant, '')
  await assert.rejects(pending, /grant changed/)
})

test('A question gets only common Library paths, with no delegated desk, code, directory or save rights', async (t) => {
  const { desk, put, create } = office(t)
  const sender = desk()
  const peer = desk('E-102')
  const grant = 'desks/E-102/tools.txt'
  const unshared = 'library/brain/nested/extra.md'
  put(note, 'Cedar')
  put(unshared, 'Other information')
  put('desks/E-102/files/routes.md', 'local')
  put('tools/reference.js', 'return "local"')
  const common = 'read desk/routes.md\nread guide/reference.js'
  put(deskGrant, `read ${note}\n${common}\nbrowse library/another`)
  put(grant, `browse library/brain\n${common}\nbrowse library/another-team`)
  const tools = peer.consultationTools(sender, [], true)
  assert.deepEqual(tools.documents, [note])
  assert.deepEqual(tools.folders, [])
  assert.deepEqual(tools.names, ['@tools/reference'])
  assert(!tools.grants.size && !tools.files)
  assert.match(await read(peer, note, tools), /Cedar/)
  for (const name of [unshared, 'desk/routes.md', 'guide/reference.js', 'find Cedar', 'list library/brain'])
    await assert.rejects(read(peer, name, tools))
  for (const command of [
    '@tools/desk list',
    '@tools/directory',
    '@tools/ask E-101 Which file?',
    '@tools/save log.md\nHello',
    '@tools/append log.md\nHello',
    '@tools/reference',
    '@"tools/reference" hello',
  ])
    await assert.rejects(peer.observe('W-1', randomUUID(), command, tools, new AbortController().signal))
  assert.throws(() => peer.consultationTools(peer, [], true))
  assert.throws(() => peer.consultationTools(create('company-002').desk(), [], true))
  const exhausted = peer.consultationTools(sender, [], false)
  await assert.rejects(read(peer, note, exhausted))
  put(deskGrant, 'browse library/brain')
  await assert.rejects(read(peer, unshared, tools))
  const fresh = peer.consultationTools(sender, [], true)
  assert.match(await read(peer, unshared, fresh), /Other information/)
})

test('Overlapping Library trees expose only the shared branch in either direction', async (t) => {
  const { desk, put } = office(t)
  put(note, 'Cedar')
  put('library/brain/nested-old/unshared.md', 'Cedar')
  put('library/brain/outside.md', 'Cedar')
  put(deskGrant, 'browse library/brain')
  put('desks/E-102/tools.txt', 'browse library/brain/nested')
  const a = desk(),
    b = desk('E-102')
  for (const [sender, peer] of [
    [a, b],
    [b, a],
  ]) {
    const tools = peer.consultationTools(sender, [], true)
    assert.deepEqual(tools.folders, ['library/brain/nested'])
    assert.deepEqual(payload(await read(peer, 'find Cedar', tools)).matches, [{ path: note, page: 1 }])
    await assert.rejects(read(peer, 'list library/brain', tools))
    await assert.rejects(read(peer, 'library/brain/outside.md', tools))
  }
  const inFlight = read(b, 'find Cedar', b.consultationTools(a, [], true))
  put(deskGrant, '')
  await assert.rejects(inFlight, /grant changed/)
})
