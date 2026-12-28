import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const local = { name: 'fixture:1b', digest: 'a'.repeat(64), size: 15_000_000 }
const model = `${local.name}@${local.digest}`
const employee = 'E-101'

function companies(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office boundary — '))
  const store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  function send(company: string, command: Command, request = randomUUID()) {
    const expected = store.list().find((c) => c.id === company)?.revision ?? 0
    return store.apply({ company, command, expected, request })
  }
  function create(marker: string) {
    const id = randomUUID()
    send(id, { type: 'create', name: 'Same name', owner: 'Adam', positions: 16, zone: 'UTC' })
    send(id, { type: 'bind', model, enabled: true })
    send(id, { type: 'hire', people: analysts.map((p) => ({ ...p, model })) })
    send(id, { type: 'background', value: true })
    const path = store.workspace(id).path
    assert(path)
    const desk = join(path, 'desks', employee)
    writeFileSync(join(desk, 'job.md'), `Remember ${marker}`)
    writeFileSync(join(desk, 'files', 'notes.md'), `Evidence ${marker}`)
    writeFileSync(join(path, 'library', 'notes.md'), `Library ${marker}`)
    return { id, path, desk, marker }
  }
  return { store, send, a: create('orchard'), b: create('sequoia') }
}

test('T19 · Identical desks resolve local files, memories, search results, grants and exports', async (t) => {
  const { store, a, b } = companies(t)
  writeFileSync(join(a.path, 'library', 'private.md'), a.marker)
  writeFileSync(join(a.desk, 'tools.txt'), 'read library/notes.md\n')
  const signal = new AbortController().signal
  const granted = store.resources(a.id, employee).taskTools()
  const read = '@tools/reference library/notes.md'
  for (const [own, other] of [
    [a, b],
    [b, a],
  ]) {
    const { id, marker } = own
    assert.equal(store.catalog(id, 'desk', [employee, 'notes.md']).text, `Evidence ${marker}`)
    assert.equal(store.catalog(id, 'library', ['notes.md']).text, `Library ${marker}`)
    const traversal = store.catalog(id, 'library', ['..', '..', basename(other.path), 'library', 'notes.md'])
    assert(traversal.error)
    assert.equal(traversal.text, undefined)
    assert.equal(traversal.path, undefined)
    const memory = store.recall(id, employee, '@self/job.md')
    assert(memory.includes(marker))
    assert(!memory.includes(other.marker))
    const resources = store.resources(id, employee)
    const tools = resources.taskTools(true, true)
    const hit = await resources.observe('W-1', randomUUID(), '@tools/desk evidence', tools, signal)
    assert(hit)
    assert(hit.includes(marker))
    assert(!hit.includes(other.marker))
    const files = store.portable(id, store.get(id).revision)
    assert.equal(files['library/notes.md'], `Library ${marker}`)
    assert.equal(files[`desks/${employee}/files/notes.md`], `Evidence ${marker}`)
    assert(!JSON.stringify(files).includes(other.marker))
  }
  assert(store.catalog(b.id, 'library', ['private.md']).error)
  assert.throws(() => store.resources(b.id, employee).references('@library/private.md'))
  const allowed = await store.resources(a.id, employee).observe('W-1', randomUUID(), read, granted, signal)
  assert(allowed?.includes(a.marker))
  // A stale capability from A must fail in B even with the same employee, rank and filename.
  await assert.rejects(
    store.resources(b.id, employee).observe('W-1', randomUUID(), read, granted, signal),
    /file grant/,
  )
})

test('T19 · Switching companies while a background reply arrives isolates drafts, messages and mutations', async (t) => {
  const { store, send, a, b } = companies(t)
  const scheduler = new Scheduler(store)
  const request = randomUUID()
  const ask = (marker: string) => ({ type: 'ask', recipient: employee, body: `Report on ${marker}` }) as const
  const first = send(a.id, ask(a.marker), request)
  assert(!first.replay)
  const message = first.snapshot.memos[0].id
  const before = structuredClone(store.get(b.id))
  assert.equal(
    store.replay({ company: b.id, command: ask(a.marker), expected: before.revision, request }),
    undefined,
  )
  const prompts: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert(url.endsWith('/generate'))
    prompts.push(JSON.parse(String(init.body)).prompt)
    const marker = prompts.length === 1 ? a.marker : b.marker
    const encode = (part: object) => new TextEncoder().encode(`${JSON.stringify(part)}\n`)
    const reply = `Update from ${marker}`
    return new Response(
      new ReadableStream({
        async start(controller) {
          controller.enqueue(encode({ done: false, response: reply }))
          await new Promise<void>((resolve) => setImmediate(resolve))
          const [sender, other] = marker === a.marker ? [a, b] : [b, a]
          scheduler.visit(other.id)
          assert.equal(scheduler.draft(sender.id, message), reply)
          assert.equal(scheduler.draft(other.id, message), '')
          controller.enqueue(encode({ done: true, response: '', prompt_eval_count: 100, eval_count: 20 }))
          controller.close()
        },
      }),
    )
  })
  // A has never been visited. Its authorized background work must progress anyway.
  await scheduler.tick()
  assert.equal(prompts.length, 1)
  assert(prompts[0].includes(a.marker))
  assert(!prompts[0].includes(b.marker))
  assert(JSON.stringify(store.get(a.id).memos).includes(`Update from ${a.marker}`))
  assert.deepEqual(store.get(b.id), before)
  const completed = structuredClone(store.get(a.id))
  const second = send(b.id, ask(b.marker), request)
  assert(!second.replay)
  assert.equal(second.snapshot.memos[0].id, message)
  await scheduler.tick()
  assert.equal(prompts.length, 2)
  assert(prompts[1].includes(b.marker))
  assert(!prompts[1].includes(a.marker))
  assert(JSON.stringify(store.get(b.id).memos).includes(`Update from ${b.marker}`))
  assert(!JSON.stringify(store.get(b.id)).includes(a.marker))
  assert.deepEqual(store.get(a.id), completed)
})
