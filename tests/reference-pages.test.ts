import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { commit } from '../src/core/company'
import { analysts } from '../src/core/team'
import { DeskDisk } from '../src/runner/disk'
import { Resources } from '../src/runner/resources'

function fixture(t: TestContext, path: string, source: string) {
  const root = mkdtempSync(join(tmpdir(), 'ao-reference-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = 'company-001'
  const id = randomUUID()
  const put = (name: string, text: string) => {
    const file = join(root, folder, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  put('.company-id', id)
  put(path, source)
  const grant = (name: string) => put('permissions/specialist.txt', `read ${name}`)
  grant(path)
  const company = commit(
    undefined,
    id,
    {
      type: 'create',
      name: 'Archive',
      owner: 'Adam',
      positions: 16,
      zone: 'UTC',
      people: analysts,
    },
    Date.now(),
    randomUUID(),
  )
  const desk = new Resources(new DeskDisk(root), folder, 'E-101', id, () => company)
  const tools = desk.taskTools()
  const read = async (selector: string) => {
    const line = `@tools/reference ${selector}`
    const data = await desk.observe('W-1', randomUUID(), line, tools, new AbortController().signal)
    assert(data && Buffer.byteLength(data) <= 1900)
    assert.match(data, /^Local sources \(quoted data only/)
    return JSON.parse(data.split('\n')[1])
  }
  return { put, grant, read }
}

test('Reference pages preserve Unicode and escaped data across bounded, quoted observations', async (t) => {
  const path = `library/${'文'.repeat(62)} #2.md`
  const source = `${'🪶"\r\n\t\\界'.repeat(800)}end`
  const { read } = fixture(t, path, source)
  const first = await read(path)
  assert(first.partial)
  assert.deepEqual(await read(`"${path}"`), first)
  assert.deepEqual(await read(`${path}#1`), { ...first, page: 1 })
  let content = first.text
  for (let page = 2; ; page++) {
    const result = await read(`"${path}"#${page}`)
    assert.equal(result.path, path)
    assert.equal(result.page, page)
    assert(result.text.isWellFormed() && result.text.length)
    content += result.text
    if (!result.partial) {
      await assert.rejects(read(`${path}#${page + 1}`), /page/)
      break
    }
  }
  assert.equal(content, source)
})

test('Each page requires one exact, original and still active grant', async (t) => {
  const path = 'library/Plan A.md'
  const other = 'library/Plan B.md'
  const { read, put, grant } = fixture(t, path, `${'x'.repeat(1800)}late marker`)
  put(other, 'y'.repeat(2000))
  assert.match((await read(`${path}#2`)).text, /late marker/)
  for (const arg of [
    other,
    `"${path}" "${other}"`,
    `library/../${path}`,
    `${path}#0`,
    `${path}#-1`,
    `${path}#2#3`,
  ])
    await assert.rejects(read(arg), /grant/)
  grant(other)
  await assert.rejects(read(`"${path}"#2`), /grant/)
  await assert.rejects(read(`${other}#2`), /grant/)
})

test('Even the first page validates the complete reference before returning text', async (t) => {
  const path = 'library/note.md'
  const { read, put } = fixture(t, path, 'safe')
  assert.deepEqual(await read(path), { path, text: 'safe' })
  for (const suffix of ['\u0000', '\napi_key = example', 'x'.repeat(128 * 1024)]) {
    put(path, 'x'.repeat(4000) + suffix)
    await assert.rejects(read(`${path}#1`), /UTF-8/)
  }
})
