import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { type TestContext, test } from 'node:test'
import tls, { type ConnectionOptions } from 'node:tls'
import { defaultPRL } from '../src/core/prl'
import { analysts, human } from '../src/core/team'
import { Scheduler } from '../src/runner/scheduler'
import { SMTP } from '../src/runner/smtp'
import { Store } from '../src/runner/store'

const send = SMTP.prototype.send
const from = 'dispatch@example.invalid'
const proposal = {
  action: 'email',
  target: 'client@example.invalid',
  subject: 'Order update',
  body: 'The next delivery is due on Thursday.',
}
const approve = { id: 'A-1', decision: 'approve' }

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ao-prl-mail-'))
  const id = randomUUID()
  const account = {
    AO_SMTP_COMPANY: id,
    AO_SMTP_HOST: '127.0.0.1',
    AO_SMTP_PORT: '465',
    AO_SMTP_USER: 'private-smtp-login',
    AO_SMTP_PASS: 'private-smtp-password',
    AO_SMTP_FROM: from,
  }
  const before = { ...process.env }
  Object.assign(process.env, account)
  let store = new Store(root)
  let scheduler = new Scheduler(store)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
    for (const name of Object.keys(account)) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  })
  store.apply({
    company: id,
    expected: 0,
    request: randomUUID(),
    command: { type: 'create', name: 'Depot', owner: 'Adam', zone: 'UTC', positions: 16, people: analysts },
  })
  const path = scheduler.approvals.info(id).path
  assert.ok(path)
  const blocked = () => assert.fail('Unexpected network connection')
  t.mock.method(net, 'connect', blocked)
  const forbidden = t.mock.method(tls, 'connect', blocked)
  const attempts = t.mock.method(SMTP.prototype, 'send')
  return {
    id,
    account,
    attempts,
    forbidden,
    get c() {
      return store.get(id)
    },
    get broker() {
      return scheduler.approvals
    },
    get latest() {
      return store.get(id).approvals?.at(-1)
    },
    policy(approvers: string) {
      writeFileSync(path, defaultPRL.replace('email,*,,owner', `email,*,,${approvers}`))
    },
    reopen() {
      store.close()
      store = new Store(root)
      scheduler = new Scheduler(store)
    },
    async tick() {
      scheduler.visit(id)
      await scheduler.tick()
    },
  }
}

test('PRL blocks denied targets, unknown or offline reviewers and changed submissions before SMTP', async (t) => {
  const f = fixture(t)
  const preview = () => f.broker.preview(f.id, proposal)
  f.policy('deny')
  assert.throws(preview, /denies/)
  f.policy('E-9999')
  assert.throws(preview, /employee/)
  f.policy('E-101')
  assert.throws(preview, /Connect/)
  f.policy('owner')
  const review = preview()
  assert.equal(review.from, from)
  assert.deepEqual(
    review.approvers.map((v) => v.id),
    [human(f.c).id],
  )
  assert.doesNotMatch(JSON.stringify([review, f.broker.info(f.id)]), /private-smtp/)
  const request = { proposal, binding: review.binding }
  for (const change of [
    { body: 'Edited text' },
    { subject: 'New subject' },
    { target: 'other@example.invalid' },
  ]) {
    assert.throws(
      () => f.broker.submit(f.id, { ...request, proposal: { ...proposal, ...change } }),
      /changed/,
    )
  }
  process.env.AO_SMTP_USER = 'private-smtp-another'
  assert.throws(() => f.broker.submit(f.id, request), /changed/)
  Object.assign(process.env, f.account)
  f.policy(human(f.c).id)
  assert.throws(() => f.broker.submit(f.id, request), /changed/)
  assert.equal(f.c.approvals?.length ?? 0, 0)
  f.policy('owner')
  assert.equal(f.broker.submit(f.id, request), 'A-1')
  assert.throws(() => f.broker.submit(f.id, request), /awaiting/)
  assert.throws(() => f.broker.decide(f.id, { ...approve, reviewer: 'E-101' }))
  await f.tick()
  assert.equal(f.latest?.state, 'pending')
  f.broker.decide(f.id, { ...approve, decision: 'reject' })
  await f.tick()
  assert.equal(f.latest?.state, 'rejected')
  assert.throws(() => f.broker.decide(f.id, approve), /closed/)
  assert.equal(f.attempts.mock.callCount(), 0)
  assert.equal(f.forbidden.mock.callCount(), 0)
})

test('An owner vote cannot bypass a policy or sender change before dispatch', async (t) => {
  const f = fixture(t)
  const request = { proposal, binding: f.broker.preview(f.id, proposal).binding }
  f.broker.submit(f.id, request)
  f.policy('deny')
  assert.throws(() => f.broker.decide(f.id, approve), /denies/)
  await f.tick()
  assert.equal(f.latest?.state, 'canceled')
  f.policy('owner')
  const id = f.broker.submit(f.id, request)
  f.broker.decide(f.id, { ...approve, id })
  process.env.AO_SMTP_USER = 'private-smtp-another'
  await f.tick()
  assert.equal(f.latest?.state, 'canceled')
  Object.assign(process.env, f.account)
  f.reopen()
  await f.tick()
  assert.equal(f.latest?.state, 'canceled')
  assert.equal(f.attempts.mock.callCount(), 0)
  assert.equal(f.forbidden.mock.callCount(), 0)
})

// Only the test socket trusts this in-memory certificate. Delay DATA's reply
// until the test has verified the durable, non-repeatable submission record.
let pem: Buffer
async function localMail(t: TestContext, f: ReturnType<typeof fixture>) {
  pem ??= execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      '-',
      '-out',
      '-',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const received = Promise.withResolvers<tls.TLSSocket>()
  const messages: string[] = []
  const envelope: string[] = []
  const sockets: tls.TLSSocket[] = []
  const server = tls.createServer({ key: pem, cert: pem }, (socket) => {
    sockets.push(socket)
    socket.write('220 fixture ready\r\n')
    let data = false
    const message: string[] = []
    createInterface({ input: socket, crlfDelay: Infinity }).on('line', (line) => {
      if (data) {
        if (line !== '.') return message.push(line)
        data = false
        messages.push(message.join('\r\n'))
        return received.resolve(socket)
      }
      if (line.startsWith('EHLO ')) return socket.write('250 AUTH PLAIN\r\n')
      if (line.startsWith('AUTH PLAIN ')) {
        const auth = Buffer.from(line.split(' ')[2], 'base64').toString()
        assert(auth === `\0${f.account.AO_SMTP_USER}\0${f.account.AO_SMTP_PASS}`)
        return socket.write('235 authenticated\r\n')
      }
      if (line === 'DATA') {
        assert.deepEqual(envelope, [`MAIL FROM:<${from}>`, `RCPT TO:<${proposal.target}>`])
        data = true
        return socket.write('354 send message\r\n')
      }
      if (line === 'QUIT') return socket.end('221 done\r\n')
      envelope.push(line)
      socket.write('250 accepted\r\n')
    })
  })
  t.after(() => {
    for (const socket of sockets) socket.destroy()
    server.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  f.forbidden.mock.restore()
  const connect = tls.connect
  t.mock.method(tls, 'connect', (options: ConnectionOptions, callback: () => void) => {
    assert.equal(options.host, '127.0.0.1')
    assert.equal(options.port, 465)
    assert.equal(options.rejectUnauthorized, true)
    assert.equal(f.latest?.state, 'unknown')
    return connect({ ...options, ca: pem, port: address.port }, callback)
  })
  return { received: received.promise, messages, sockets }
}

for (const outcome of ['accepted', 'unknown'] as const) {
  test(`Owner approval permits one TLS SMTP submission, durable ${outcome} and no restart replay`, {
    timeout: 15000,
  }, async (t) => {
    const f = fixture(t)
    const wire = await localMail(t, f)
    const binding = f.broker.preview(f.id, proposal).binding
    assert.equal(f.broker.submit(f.id, { proposal, binding }), 'A-1')
    await f.tick()
    assert.equal(wire.sockets.length, 0)
    assert.equal(f.attempts.mock.callCount(), 0)
    f.broker.decide(f.id, approve)
    await f.tick()
    assert.equal(f.latest?.state, 'unknown')
    const socket = await wire.received
    assert(f.broker.isBusy(f.id))
    assert.equal(f.attempts.mock.callCount(), 1)
    const attempt = f.attempts.mock.calls[0]
    const [company, session, token] = attempt.arguments
    assert.equal(company, f.id)
    assert.equal(session, 'A-1')
    assert(attempt.this instanceof SMTP)
    await assert.rejects(send.call(attempt.this, company, session, token), /approval/)
    for (let i = 0; i < 3; i++) await f.tick()
    assert.throws(() => f.broker.decide(f.id, approve), /closed/)
    assert.throws(() => f.broker.submit(f.id, { proposal, binding }), /submitted/)
    socket.write(
      outcome === 'accepted' ? '250 accepted\r\n' : '554 private-smtp-password private-smtp-login\r\n',
    )
    assert(attempt.result)
    if (outcome === 'accepted') await attempt.result
    else await assert.rejects(attempt.result, /unconfirmed/)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(f.latest?.state, outcome)
    assert(!f.broker.isBusy(f.id))
    const prior = structuredClone(f.latest)
    f.reopen()
    for (let i = 0; i < 3; i++) await f.tick()
    assert.deepEqual(f.latest, prior)
    assert.equal(wire.sockets.length, 1)
    assert.equal(wire.messages.length, 1)
    assert.equal(f.attempts.mock.callCount(), 1)
    const [headers, payload] = wire.messages[0].split('\r\n\r\n')
    for (const header of [`From: ${from}`, `To: ${proposal.target}`, `Subject: ${proposal.subject}`])
      assert.ok(headers.includes(header))
    assert.equal(Buffer.from(payload, 'base64').toString(), proposal.body)
    assert.doesNotMatch(JSON.stringify([f.c, wire.messages]), /private-smtp/)
    assert(!JSON.stringify(f.c).includes(token))
    assert.throws(
      () => f.broker.preview(f.id, { ...proposal, target: proposal.target.toUpperCase() }),
      /submitted/,
    )
  })
}
