import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type OutgoingHttpHeaders, request } from 'node:http'
import { type TestContext, test } from 'node:test'
import { receiveEvent } from '../src/runner/eventReceiver'
import type { Store } from '../src/runner/store'

const company = randomUUID()
const source = 'order-feed'
const endpoint = `/api/events/${company}/${source}`
const seconds = 1_800_000_000
const now = seconds * 1000
const event = { id: 'order:42', topic: 'arrived', text: 'Two cafés received a delivery.' }
const wire = Buffer.from(`${JSON.stringify(event, null, 2)}\n`)
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const config = {
  company,
  source,
  publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  duties: [{ id: 'review', topic: event.topic, owner: 'E-101', profile: 1, brief: 'Review the delivery.' }],
}
const accepted = { status: 201, body: { replay: false, deliveries: 1 } }
const denied = { status: 403, body: {} }

function signature(path = endpoint, timestamp = String(seconds), data = wire) {
  const prefix = Buffer.from(`agent-office-event-v1\n${path}\n${timestamp}\n`)
  return sign(null, Buffer.concat([prefix, data]), privateKey).toString('base64')
}

type ReceiverStore = Pick<Store, 'eventSource' | 'acceptEvent'>
async function listen(t: TestContext, overrides: Partial<ReceiverStore> = {}, afterHeaders?: () => void) {
  const calls: Parameters<ReceiverStore['acceptEvent']>[] = []
  const store: ReceiverStore = {
    eventSource: (id, name) => (id === company && name === source ? config : undefined),
    acceptEvent(...args) {
      calls.push(args)
      return accepted
    },
    ...overrides,
  }
  const server = createServer(async (req, res) => {
    const pending = receiveEvent(req, store, afterHeaders ? undefined : now)
    afterHeaders?.()
    const result = await pending
    res.writeHead(result.status).end(JSON.stringify(result.body))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address !== 'string')
  const { port } = address
  async function send({
    method = 'POST',
    path = endpoint,
    timestamp = String(seconds),
    data = wire,
    headers = {} as OutgoingHttpHeaders,
  } = {}) {
    const client = request({
      host: '127.0.0.1',
      port,
      method,
      path,
      headers: {
        'content-type': 'application/json',
        'x-office-timestamp': timestamp,
        'x-office-signature': signature(path, timestamp, data),
        ...headers,
      },
    })
    client.end(data)
    const [response] = await once(client, 'response')
    let body = ''
    for await (const chunk of response) body += chunk
    return { status: response.statusCode, body: JSON.parse(body) }
  }
  return { calls, send }
}

test('a signed local event passes the configured source, decoded payload and receipt time to the store', async (t) => {
  const { send, calls } = await listen(t)
  for (const offset of [-300, 300]) {
    const headers = { 'content-type': 'application/json; charset=UTF-8' }
    assert.deepEqual(await send({ headers, timestamp: String(seconds + offset) }), accepted)
  }
  assert.deepEqual(calls, [
    [config, event, now],
    [config, event, now],
  ])
})

test('the receiver checks freshness and records time when the body finishes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const { send, calls } = await listen(t, {}, () => t.mock.timers.tick(1000))
  assert.deepEqual(await send({ timestamp: String(seconds - 300) }), denied)
  assert.deepEqual(await send(), accepted)
  assert.deepEqual(calls, [[config, event, now + 2000]])
})

test('authentication covers the exact URL, timestamp and bytes and conceals unknown sources', async (t) => {
  const { send, calls } = await listen(t)
  const valid = signature()
  for (const value of [
    '',
    valid.slice(0, -2),
    `${valid.slice(0, -1)}!`,
    [valid, valid],
    signature(`${endpoint}-other`),
    signature(endpoint, String(seconds - 1)),
    signature(endpoint, String(seconds), Buffer.from(JSON.stringify(event))),
  ])
    assert.deepEqual(await send({ headers: { 'x-office-signature': value } }), denied)
  for (const value of [
    '',
    `0${seconds}`,
    `${seconds}.0`,
    String(now),
    String(seconds - 301),
    String(seconds + 301),
  ])
    assert.deepEqual(await send({ timestamp: value }), denied)
  assert.deepEqual(
    await send({ headers: { 'x-office-timestamp': [String(seconds), String(seconds)] } }),
    denied,
  )
  assert.deepEqual(await send({ path: `${endpoint}-other` }), denied)
  assert.deepEqual(await send({ path: endpoint.replace(company, randomUUID()) }), denied)
  assert.equal(calls.length, 0)
})

test('only a literal local POST without browser, session or ambiguous headers can deliver', async (t) => {
  const { send, calls } = await listen(t, { eventSource: () => config })
  assert.equal((await send({ method: 'PUT' })).status, 405)
  for (const path of [
    '/api/events',
    endpoint.replace(company, `A${company.slice(1)}`),
    endpoint.replace(company, 'company'),
    `${endpoint}?query=1`,
    `${endpoint}/`,
    `${endpoint}/../${source}`,
    endpoint.replace(source, '%6Frder-feed'),
    endpoint.replace(source, 'Upper'),
    endpoint.replace(source, '1'),
    endpoint.replace(source, 'x'.repeat(49)),
  ])
    assert.equal((await send({ path })).status, 404)
  for (const headers of [
    { origin: '' },
    { origin: 'null' },
    { 'sec-fetch-mode': 'cors' },
    { 'sec-fetch-site': 'same-origin' },
    { authorization: 'Bearer synthetic' },
    { cookie: 'session=synthetic' },
    { 'Content-Type': ['application/json', 'text/plain'] },
    { 'content-type': 'text/plain' },
    { 'content-type': 'application/json;charset=latin1' },
    { 'content-encoding': 'gzip' },
  ])
    assert.ok((await send({ headers })).status >= 400)
  assert.equal(calls.length, 0)
})

test('JSON parsing is strict, covers UTF-8, and happens only after authentication', async (t) => {
  const { send, calls } = await listen(t)
  const invalid = Buffer.from(wire)
  invalid[invalid.indexOf('Two')] = 0xff
  for (const data of [
    invalid,
    Buffer.from('{'),
    Buffer.from(JSON.stringify({ ...event, owner: 'E-101' })),
    Buffer.from(JSON.stringify({ ...event, topic: 'Bad Topic' })),
  ]) {
    assert.deepEqual(await send({ data }), { status: 400, body: {} })
    assert.deepEqual(await send({ data, headers: { 'x-office-signature': signature() } }), denied)
  }
  assert.equal(calls.length, 0)
})

test('the 16 KiB limit covers fixed-length and chunked bodies before source lookup', async (t) => {
  let lookups = 0
  const { send, calls } = await listen(t, {
    eventSource: () => {
      lookups++
      return config
    },
  })
  const full = Buffer.concat([wire, Buffer.alloc(16_384 - wire.length, 32)])
  for (const headers of [{}, { 'transfer-encoding': 'chunked' }]) {
    assert.deepEqual(await send({ headers, data: full }), accepted)
    assert.equal((await send({ headers, data: Buffer.concat([full, Buffer.from(' ')]) })).status, 413)
  }
  assert.equal(lookups, 2)
  assert.equal(calls.length, 2)
})

test('configuration and storage errors never expose internal data', async (t) => {
  const broken = () => {
    throw Error('synthetic secret')
  }
  const unauthorized = await listen(t, { eventSource: broken })
  assert.deepEqual(await unauthorized.send(), denied)
  const invalid = await listen(t, { eventSource: () => ({ ...config, publicKey: 'invalid' }) })
  assert.deepEqual(await invalid.send(), denied)
  const unavailable = await listen(t, { acceptEvent: broken })
  assert.deepEqual(await unavailable.send(), { status: 503, body: {} })
})
