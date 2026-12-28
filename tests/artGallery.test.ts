import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { decode, encode } from 'jpeg-js'
import { PNG } from 'pngjs'
import { pinned } from '../src/core/art'
import { artGallery } from '../src/runner/artGallery'
import { DeskDisk } from '../src/runner/disk'

const signal = new AbortController().signal
const unsplash = 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05'
const commons = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Test.jpg/640px-Test.jpg'
const png = () => PNG.sync.write(new PNG({ width: 256, height: 192, fill: true }))
const jpg = () =>
  encode({ width: 96, height: 72, data: randomBytes(96 * 72 * 4), comments: ['PRIVATE'] }, 95).data

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-gallery-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const disk = new DeskDisk(root)
  const folder = disk.allocate()
  const path = join(root, folder, 'library', 'art')
  assert.deepEqual(artGallery(disk, folder, true), [])
  disk.mkdir(folder, 'library', 'art')
  return {
    path,
    write: (name: string, data: string | Buffer) => writeFileSync(join(path, name), data),
    gallery: (web = false) => artGallery(disk, folder, web),
  }
}

function check(uri: string) {
  pinned.parse({ slot: 'wall', work: { title: 'Flight', image: uri } })
  assert.match(uri, /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/)
  assert(uri.length <= 8192)
  const bytes = Buffer.from(uri.split(',')[1], 'base64')
  assert(!bytes.includes('PRIVATE'))
  const image = decode(bytes)
  assert.equal(image.width, 96)
  assert.equal(image.height, 72)
}

test('JPEG and PNG files yield bounded, metadata-free JPEG pictures, skipping hidden and linked files', async (t) => {
  const { path, write, gallery } = setup(t)
  write('Flight.jpg', jpg())
  write('Cloud.png', png())
  write('password.PNG', png())
  write('large.jpg', Buffer.alloc(2 * 1024 * 1024 + 1))
  write('.hidden.png', png())
  write('script.svg', 'no')
  write('shared.png', png())
  linkSync(join(path, 'shared.png'), join(path, 'linked.png'))
  if (process.platform !== 'win32') symlinkSync('Cloud.png', join(path, 'alias.png'))
  const choices = gallery()
  assert.deepEqual(
    choices.map((c) => c.title),
    ['Cloud', 'Flight'],
  )
  for (const choice of choices) check(await choice.read(signal))
  await assert.rejects(choices[0].read(AbortSignal.abort()), /abort/i)
  for (let i = 0; i < 10; i++) write(`plane${i}.png`, png())
  assert.equal(gallery().length, 8)
  if (process.platform !== 'win32') {
    rmSync(join(path, 'Cloud.png'))
    symlinkSync('Flight.jpg', join(path, 'Cloud.png'))
    await assert.rejects(choices[0].read(signal))
  }
})

test('Header spoofing, oversized dimensions, truncation and interlaced PNGs fail closed', async (t) => {
  const { write, gallery } = setup(t)
  const big = png()
  big.writeUInt32BE(99999, 16)
  const interlace = png()
  interlace[28] = 1
  const wide = jpg()
  wide.writeUInt16BE(2049, wide.indexOf(Buffer.from([0xff, 0xc0])) + 7)
  write('wide.jpeg', wide)
  write('huge.png', big)
  write('interlaced.png', interlace)
  write('truncated.png', png().subarray(0, 30))
  write('bad.jpg', png())
  write('script.png', '<script>alert(1)</script>')
  assert.equal(gallery().length, 6)
  for (const item of gallery()) await assert.rejects(item.read(signal))
})

test('Web pictures require an opt-in, exact public address and unchanged manifest, and only fetch on selection', async (t) => {
  const { write, gallery } = setup(t)
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    urls.push(url)
    assert.equal(init.redirect, 'error')
    assert.equal(init.credentials, 'omit')
    assert(init.signal)
    return new Response(new Uint8Array(jpg()), { headers: { 'Content-Type': 'image/jpeg' } })
  })
  const rejected = [
    unsplash.replace('https:', 'http:'),
    unsplash.replace('images', 'guest@images'),
    unsplash.replace('.com/', '.com:443/'),
    unsplash.replace('.com/', '.com.evil/'),
    unsplash.replace('.com/', '.com/private/../'),
    `${unsplash}?w=300&token=123`,
    `${unsplash}?w=2&w=5`,
    `${unsplash}?w=9999`,
    `${commons}#key`,
    commons.replace('/Test.jpg/', '/%2e%2e/'),
    commons.replace('/thumb/', '/'),
    commons.replace('/a/ab/', '/a/bc/'),
    commons.replace('640px-Test', '640px-Other'),
    'file:///etc/local.jpg',
    'https://127.0.0.1/image.jpg',
  ]
  write(
    'sources.txt',
    [`Jet | ${unsplash}?w=640&q=80`, `Cloud | ${commons}`, ...rejected.map((u, i) => `No ${i} | ${u}`)].join(
      '\n',
    ),
  )
  assert.equal(gallery().length, 0)
  const web = gallery(true)
  assert.deepEqual(
    web.map((i) => i.title),
    ['Jet', 'Cloud'],
  )
  assert.equal(urls.length, 0)
  check(await web[1].read(signal))
  write('sources.txt', '')
  await assert.rejects(web[0].read(signal))
  assert.deepEqual(urls, [commons])
})

test('Web choices remain reachable when the local gallery fills all eight slots', (t) => {
  const { write, gallery } = setup(t)
  for (let i = 0; i < 9; i++) write(`Jet ${i}.png`, png())
  write(
    'sources.txt',
    Array.from({ length: 9 }, (_, i) => `Cloud ${i} | ${unsplash}?w=${320 + i}`).join('\n'),
  )
  assert.deepEqual(
    gallery(true).map((item) => item.title),
    ['Jet 0', 'Jet 1', 'Jet 2', 'Jet 3', 'Cloud 0', 'Cloud 1', 'Cloud 2', 'Cloud 3'],
  )
  assert.equal(gallery()[7].title, 'Jet 7')
})

test('Redirects, unexpected media types, HTTP failures and oversized streams never become saved pictures', async (t) => {
  const { write, gallery } = setup(t)
  write('sources.txt', `Jet | ${unsplash}`)
  const [item] = gallery(true)
  const jpgHeaders = { 'content-type': 'image/jpeg' }
  const failures = [
    Response.redirect(unsplash),
    new Response('missing', { status: 404 }),
    new Response(new Uint8Array(jpg()), { headers: { 'content-type': 'text/html' } }),
    new Response(new Uint8Array(png()), { headers: jpgHeaders }),
    new Response(null, { headers: jpgHeaders }),
    new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: jpgHeaders }),
    new Response(new Uint8Array(jpg()), { headers: { ...jpgHeaders, 'content-length': '99999999' } }),
  ]
  t.mock.method(globalThis, 'fetch', async () => failures.shift())
  const count = failures.length
  for (let i = 0; i < count; i++) await assert.rejects(item.read(signal))
  assert.equal(failures.length, 0)
})
