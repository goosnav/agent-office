import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createPublicKey, randomUUID, verify } from 'node:crypto'
import { once } from 'node:events'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type IncomingMessage, type RequestListener } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { EventPayload, EventSource } from '../src/core/events'

const script = fileURLToPath(new URL('../scripts/office-event.mjs', import.meta.url))
const company = randomUUID()
const fields = ['--company', company, '--source', 'dispatch', '--topic', 'shipment']
const id = 'Parcel:42_v1.0-a'

function run(args: string[], text: string | Buffer = '') {
  return new Promise<{ code: number | string; stdout: string; stderr: string }>((resolve) => {
    const child = execFile(process.execPath, [script, ...args], { timeout: 12000 }, (error, stdout, stderr) =>
      resolve({ code: error ? (error.code ?? 'killed') : 0, stdout, stderr }),
    )
    child.stdin?.end(text)
  })
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-sender-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const key = join(root, 'dispatch.pem')
  const init = (file = key) => run(['init', ...fields, '--key', file])
  async function configure() {
    const result = await init()
    assert.equal(result.code, 0, result.stderr)
    assert.equal(result.stderr, '')
    return EventSource.parse(JSON.parse(result.stdout))
  }
  async function listen(handle: RequestListener) {
    const server = createServer(handle)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    const address = server.address()
    assert(address && typeof address !== 'string')
    const args = ['send', ...fields, '--key', key, '--port', String(address.port)]
    return (text: string | Buffer, eventId = id) => run([...args, '--id', eventId], text)
  }
  return { root, key, init, configure, listen }
}

test('init creates one owner-only signing key and prints just a usable public permission', async (t) => {
  const { key, configure, init } = fixture(t)
  const help = await run(['--help'])
  assert.equal(help.code, 0)
  assert.match(help.stdout, /permissions\/events\/dispatch\.json/)
  const source = await configure()
  if (process.platform !== 'win32') assert.equal(statSync(key).mode & 0o777, 0o600)
  const privateKey = readFileSync(key)
  const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64')
  assert.deepEqual(source, {
    company,
    source: 'dispatch',
    publicKey,
    duties: [
      {
        id: 'review-event',
        topic: 'shipment',
        owner: 'E-101',
        profile: 1,
        brief: 'Summarize what changed and recommend the next step.',
      },
    ],
  })
  const duplicate = await init()
  assert.equal(duplicate.code, 1)
  assert.equal(duplicate.stdout, '')
  assert.match(duplicate.stderr, /already exists/)
  assert(readFileSync(key).equals(privateKey))
})

test('init refuses keys inside repositories, companies and aliases of those folders', async (t) => {
  const { root, init } = fixture(t)
  mkdirSync(join(root, 'repo', '.git'), { recursive: true })
  mkdirSync(join(root, 'company-002', 'library'), { recursive: true })
  mkdirSync(join(root, 'moved'))
  writeFileSync(join(root, 'moved', '.company-id'), company)
  symlinkSync(join(root, 'repo'), join(root, 'alias'), 'junction')
  for (const dir of ['repo', 'company-002/library', 'moved', 'alias']) {
    const path = join(root, dir, 'test.pem')
    const result = await init(path)
    assert.equal(result.code, 1)
    assert.match(result.stderr, /outside company folders and repositories/)
    assert(!existsSync(path))
  }
})

test('init validates all arguments before creating the key', async (t) => {
  const { key } = fixture(t)
  for (const [index, value] of [
    [1, 'ABCDEFAB-1234-4345-8221-0123456789ab'],
    [3, '../dispatch'],
    [5, 'x'.repeat(49)],
  ] as const) {
    const result = await run(['init', ...fields.with(index, value), '--key', key])
    assert.equal(result.code, 1)
    assert(!existsSync(key))
  }
})

test('send signs the exact UTF-8 body, route and time and prints only the accepted or replay receipt', async (t) => {
  const { configure, listen } = fixture(t)
  const config = await configure()
  const publicKey = createPublicKey({
    key: Buffer.from(config.publicKey, 'base64'),
    format: 'der',
    type: 'spki',
  })
  const calls: { req: IncomingMessage; body: Buffer }[] = []
  const send = await listen(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const replay = calls.length > 0
    calls.push({ req, body: Buffer.concat(chunks) })
    res.writeHead(replay ? 200 : 201).end(JSON.stringify({ replay, deliveries: 1, extra: 'hidden' }))
  })
  const text = '  Arrived at the café 📦\r\n'
  const start = Math.floor(Date.now() / 1000)
  for (const replay of [false, true]) {
    const result = await send(text)
    assert.equal(result.code, 0, result.stderr)
    assert.equal(result.stderr, '')
    assert.deepEqual(JSON.parse(result.stdout), { replay, deliveries: 1 })
  }
  assert.equal(calls.length, 2)
  for (const { req, body } of calls) {
    assert.equal(req.method, 'POST')
    assert.equal(req.url, `/api/events/${company}/dispatch`)
    assert.match(req.headers.host ?? '', /^127\.0\.0\.1:\d+$/)
    assert.equal(req.headers['content-type'], 'application/json')
    assert.equal(req.headers['content-length'], String(body.length))
    assert(!Object.keys(req.headers).some((name) => /^(origin|referer|authorization|cookie|sec-)/.test(name)))
    assert.deepEqual(EventPayload.parse(JSON.parse(body.toString())), { id, topic: 'shipment', text })
    const seconds = String(req.headers['x-office-timestamp'])
    assert.match(seconds, /^\d+$/)
    assert(Number(seconds) >= start && Number(seconds) <= Math.floor(Date.now() / 1000))
    const signature = Buffer.from(String(req.headers['x-office-signature']), 'base64')
    assert.equal(signature.length, 64)
    assert.equal(signature.toString('base64'), req.headers['x-office-signature'])
    const prefix = Buffer.from(`agent-office-event-v1\n${req.url}\n${seconds}\n`)
    assert(verify(null, Buffer.concat([prefix, body]), publicKey, signature))
  }
})

test('invalid or sensitive input fails locally without disclosure', async (t) => {
  const { configure, listen, key } = fixture(t)
  await configure()
  let count = 0
  const send = await listen((_req, res) => {
    count++
    res.writeHead(400).end()
  })
  for (const text of [
    '  ',
    'a'.repeat(4001),
    'b'.repeat(16385),
    '\u0001'.repeat(4000),
    Buffer.from([0xff]),
    'api_key=never-print-this',
    '-----BEGIN PRIVATE KEY-----',
    'Bearer never-print-this',
  ]) {
    const result = await send(text)
    assert.equal(result.code, 1)
    assert.equal(result.stdout, '')
    assert.doesNotMatch(result.stderr, /never-print-this|PRIVATE KEY/)
  }
  assert.equal((await send('Parcel', '../bad')).code, 1)
  assert.equal((await send('Parcel', 'api_key:never-print-this')).code, 1)
  if (process.platform !== 'win32') {
    chmodSync(key, 0o644)
    assert.equal((await send('Parcel')).code, 1)
  }
  assert.equal(count, 0)
})

test('send rejects redirects, HTTP errors and malformed or oversized receipts without printing them', async (t) => {
  const { configure, listen } = fixture(t)
  await configure()
  let count = 0
  const replies = [
    [307, 'hidden'],
    [403, 'hidden'],
    [201, 'hidden'],
    [200, '{"replay":false}'],
    [200, JSON.stringify({ replay: true, deliveries: 1, hidden: 'x'.repeat(4096) })],
  ] as const
  const send = await listen((_req, res) => {
    const [status, body] = replies[count++] ?? [400, 'hidden']
    res.writeHead(status, { location: '/other' }).end(body)
  })
  for (const [status] of replies) {
    const result = await send('Parcel')
    assert.equal(result.code, 1)
    assert.equal(result.stdout, '')
    assert.doesNotMatch(result.stderr, /hidden/)
    if (status >= 300) assert.match(result.stderr, new RegExp(`HTTP ${status}`))
  }
  assert.equal(count, replies.length)
})
