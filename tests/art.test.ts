import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PNG } from 'pngjs'
import { artChoice, canRedraw, officeArt, pinned } from '../src/core/art'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const art = {
  title: 'Desert sky',
  paper: '#193c72',
  shapes: [
    ['circle', '#ffaa53', 85, 27, 16],
    ['poly', '#de7044', 0, 80, 45, 35, 110, 89],
  ],
}
const message = JSON.stringify(art)

test('Only bounded, portable illustration primitives or numbered photos are accepted', () => {
  assert.deepEqual(artChoice(message), art)
  assert.deepEqual(artChoice('{"photo":3}'), { photo: 3 })
  for (const bad of [
    { photo: 0 },
    { photo: 9 },
    { photo: 'http://test.example/abc.jpg' },
    { ...art, image: 'data:image/svg+xml;base64,AAAA' },
    { ...art, shapes: [['rect', 'red', 1, 2, 3, 4]] },
    { ...art, shapes: [['poly', '#123456', 0, 0, 1, 2, 3]] },
    { ...art, shapes: [['circle', '#123456', 1200, 30, 1]] },
    { ...art, shapes: Array(17).fill(art.shapes[0]) },
    { ...art, title: '<svg onload="x">' },
  ])
    assert.equal(artChoice(JSON.stringify(bad)), undefined)
  assert(
    !pinned.safeParse({ slot: 'desk', work: { title: 'invalid', image: 'data:image/jpeg;base64,AA==' } })
      .success,
  )
})

test('Employees hang, rotate and take down their own work only. Seat moves and restores preserve authorship.', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'art-'))
  const s = new Store(root)
  t.after(() => {
    s.close()
    rmSync(root, { recursive: true, force: true })
  })
  const company = randomUUID()
  const local = { name: 'local', digest: '8'.repeat(64), size: 100000000 }
  const model = `${local.name}@${local.digest}`
  const send = (command: Command) =>
    s.apply({ company, request: randomUUID(), expected: s.list()[0]?.revision ?? 0, command })
  send({
    type: 'create',
    positions: 16,
    name: 'Paper',
    owner: 'Lee',
    zone: 'UTC',
    model,
    people: analysts.map((e) => ({ ...e, model })),
  })
  const folder = join(root, 'company-001')
  const calls: string[] = []
  let response = ''
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/tags')) return Response.json({ models: [local] })
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    const { prompt, format } = JSON.parse(String(init.body))
    calls.push(prompt)
    if (response === '{"photo":1}') assert.deepEqual(format.properties.photo.enum, [1])
    return Response.json({ response, done: true, prompt_eval_count: 180, eval_count: 88 })
  })
  const scheduler = new Scheduler(s)
  const get = () => s.get(company)
  const ask = async (body: string, output: string, recipient = 'E-101') => {
    response = output
    send({ type: 'ask', recipient, body })
    scheduler.visit(company)
    await scheduler.tick()
    return get().memos.at(-1)
  }
  const first = await ask('@art desk auto Pick what you like.', message)
  assert.deepEqual(first?.pin?.work, art)
  assert.deepEqual(
    JSON.parse(readFileSync(join(folder, 'desks/E-101/files/M-2-art.json'), 'utf8')),
    first?.pin,
  )
  assert(canRedraw(get(), 'E-101'))
  assert(!canRedraw(get(), 'E-102'))
  const extra = `Okay.\n@pin ${message.replace('Desert sky', 'Evening')}`
  const other = await ask('Hello', extra, 'E-102')
  assert(!other?.pin)
  assert(!calls.at(-1)?.includes('@pin'))
  const second = await ask('Good evening', extra)
  assert(calls.at(-1)?.includes('@pin'))
  assert.equal(second?.body, 'Okay.')
  assert.equal(second?.pin?.work?.title, 'Evening')
  const earlier = get().employees[1].station
  send({ type: 'move', id: 'E-101', station: 'C11' })
  const moved = officeArt(validateSnapshot(get()))
  assert(!moved.desks.has(earlier))
  assert.equal(moved.desks.get('C11')?.title, 'Evening')
  const bad = await ask('@art desk make something', '{"image":"https://test.example/"}')
  assert.equal(bad?.state, 'failed')
  assert.deepEqual(officeArt(get()), moved)
  writeFileSync(
    join(folder, 'library/art/Lake.png'),
    PNG.sync.write(new PNG({ width: 96, height: 72, fill: true })),
  )
  const pic = await ask('@art wall photos Choose a photo', '{"photo":1}')
  assert(calls.at(-1)?.includes('Lake'))
  assert(!calls.at(-1)?.includes('data:image'))
  const work = pic?.pin?.work
  assert(work && 'image' in work)
  assert.equal(work.title, 'Lake')
  assert.deepEqual(officeArt(validateSnapshot(get())).walls, [work])
  const tampered = structuredClone(get())
  const forged = tampered.memos.at(-1)?.pin
  assert(forged)
  forged.slot = 'desk'
  assert.throws(() => validateSnapshot(tampered))
  await ask('@art desk remove', '{"remove":true}')
  assert(!canRedraw(get(), 'E-101'))
  assert.equal(officeArt(get()).desks.size, 0)
  assert.equal(officeArt(get()).walls.length, 1)
  await ask('@art wall remove', '{"remove":true}')
  assert.equal(officeArt(validateSnapshot(get())).walls.length, 0)
  assert.equal(calls.length, 7)
})
