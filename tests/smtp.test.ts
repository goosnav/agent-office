import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import net, { type Socket, type TcpNetConnectOpts } from 'node:net'
import { createInterface } from 'node:readline'
import { type TestContext, test } from 'node:test'
import tls, { type ConnectionOptions } from 'node:tls'
import { SMTP, SMTPInput } from '../src/runner/smtp'

const company = randomUUID()
const session = randomUUID()
const from = 'sender@example.invalid'
const draft = {
  to: 'client+inquiry@example.invalid',
  subject: 'Order question',
  body: 'Hello,\n.\n<b>Plain text only</b>\nThanks,\nSam',
}
const env = {
  AO_SMTP_COMPANY: company,
  AO_SMTP_HOST: '127.0.0.1',
  AO_SMTP_PORT: '465',
  AO_SMTP_FROM: from,
  AO_SMTP_USER: 'fixture-login',
  AO_SMTP_PASS: 'fixture-secret',
}
function setup(t: TestContext) {
  const original = { ...process.env }
  Object.assign(process.env, env)
  t.after(() => {
    for (const name of Object.keys(env)) {
      if (original[name] === undefined) delete process.env[name]
      else process.env[name] = original[name]
    }
  })
  return new SMTP()
}

test('An owner must configure a complete SMTP account for exactly one company', (t) => {
  const smtp = setup(t)
  const status = smtp.status(company)
  assert.equal(status?.from, from)
  assert.match(status.service, /^127\.0\.0\.1:465 \/ [a-f0-9]{64}$/)
  assert.doesNotMatch(JSON.stringify(status), /fixture/)
  assert.equal(smtp.status(randomUUID()), null)
  assert.throws(() => smtp.prepare(randomUUID(), session, draft))
  for (const name of Object.keys(env)) {
    delete process.env[name]
    assert.equal(smtp.status(company), null)
    Object.assign(process.env, env)
  }
  for (const change of [
    { AO_SMTP_HOST: 'https://mail.example.invalid' },
    { AO_SMTP_USER: 'one\ntwo' },
    { AO_SMTP_PORT: '25' },
    { AO_SMTP_FROM: 'Sender <sender@example.invalid>' },
    { AO_SMTP_FROM: 'a@example.invalid, b@example.invalid' },
  ]) {
    Object.assign(process.env, env, change)
    assert.equal(smtp.status(company), null)
  }
  Object.assign(process.env, env, { AO_SMTP_COMPANY: 'name' })
  assert.equal(smtp.status('name'), null)
})

test('Only one bare address, one subject line and plain message text can be approved', (t) => {
  const smtp = setup(t)
  for (const change of [
    { to: 'client' },
    { to: 'x@local' },
    { to: 'A <a@example.invalid>' },
    { to: 'a@example.invalid\r\nBcc: b@example.invalid' },
    { to: 'a@example.invalid,b@example.invalid' },
    { subject: '  ' },
    { subject: 'a\r\nTo: other@example.invalid' },
    { subject: 'a\u2028b' },
    { subject: 'x'.repeat(181) },
    { body: '    ' },
    { body: 'x'.repeat(4001) },
    { body: '\0' },
    { body: '\ud800' },
    { body: { path: '/tmp/private' } },
    { body: { href: 'https://example.invalid/' } },
    { html: '<p>test</p>' },
    { attachments: [] },
    { headers: {} },
    { cc: from },
    { bcc: from },
    { from },
    { envelope: {} },
    { raw: 'text' },
  ]) {
    assert.throws(() => smtp.prepare(company, session, { ...draft, ...change }))
  }
  assert(SMTPInput.safeParse({ ...draft, subject: 'x'.repeat(180), body: 'y'.repeat(4000) }).success)
})

test('One-shot approvals are bound to company, session and unchanged account settings', async (t) => {
  const smtp = setup(t)
  const blocked = () => assert.fail('An unapproved SMTP connection was attempted.')
  const plain = t.mock.method(net, 'connect', blocked)
  const secure = t.mock.method(tls, 'connect', blocked)
  const prepare = () => smtp.prepare(company, session, draft).token
  await assert.rejects(smtp.send(randomUUID(), session, prepare()), /approval/)
  await assert.rejects(smtp.send(company, randomUUID(), prepare()), /approval/)
  for (const change of [
    { AO_SMTP_HOST: '127.0.0.2' },
    { AO_SMTP_PORT: '587' },
    { AO_SMTP_USER: 'changed' },
    { AO_SMTP_FROM: 'other@example.invalid' },
    { AO_SMTP_PASS: 'changed' },
  ]) {
    const token = prepare()
    Object.assign(process.env, change)
    await assert.rejects(smtp.send(company, session, token), /approval/)
    Object.assign(process.env, env)
    await assert.rejects(smtp.send(company, session, token), /approval/)
  }
  const token = prepare()
  await assert.rejects(
    smtp.send(company, session, token, () => {
      throw Error('Audit failed')
    }),
    /Audit failed/,
  )
  await assert.rejects(smtp.send(company, session, token), /approval/)
  const delayed = prepare()
  await assert.rejects(
    smtp.send(company, session, delayed, async () => {
      throw Error('Audit failed')
    }),
    /Audit failed/,
  )
  await assert.rejects(smtp.send(company, session, delayed), /approval/)
  assert.equal(plain.mock.callCount() + secure.mock.callCount(), 0)
})

test('Limit pending emails and expire their approvals after five minutes', async (t) => {
  const smtp = setup(t)
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 })
  const prepare = () => smtp.prepare(company, session, draft).token
  const tokens = new Set(Array.from({ length: 64 }, prepare))
  assert.equal(tokens.size, 64)
  assert.throws(prepare, /pending/)
  t.mock.timers.tick(300_000)
  const [expired] = tokens
  await assert.rejects(smtp.send(company, session, expired), /expired/)
  assert(!tokens.has(prepare()))
})

// Generate an ephemeral loopback certificate. Only the two test sockets below
// trust it and neither can reach an external address or a real mail service.
let pem: Buffer
async function wire(t: TestContext, port: '465' | '587', reject?: 'tls' | 'certificate' | 'data') {
  const smtp = setup(t)
  process.env.AO_SMTP_PORT = port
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
  const secureContext = tls.createSecureContext({ key: pem, cert: pem })
  const commands: string[] = []
  const message: string[] = []
  const connections: Socket[] = []
  const upgrade = (socket: Socket) => {
    const encrypted = new tls.TLSSocket(socket, { isServer: true, secureContext })
    encrypted.once('secure', () => serve(encrypted, true))
  }
  function serve(socket: Socket, secure: boolean) {
    if (port === '465' || !secure) socket.write('220 test ready\r\n')
    let data = false
    const lines = createInterface({ input: socket, crlfDelay: Infinity })
    lines.on('line', (line) => {
      if (data) {
        if (line !== '.') return message.push(line)
        data = false
        return socket.write(reject === 'data' ? '554 fixture-secret fixture-login\r\n' : '250 accepted\r\n')
      }
      const command = line.split(' ')[0]
      commands.push(command)
      if (command === 'EHLO') return socket.write(secure ? '250 AUTH PLAIN\r\n' : '250 STARTTLS\r\n')
      if (command === 'STARTTLS') {
        assert(!secure)
        if (reject === 'tls') return socket.write('454 unavailable\r\n')
        lines.close()
        socket.write('220 start TLS\r\n')
        return upgrade(socket)
      }
      assert(secure, 'Never submit credentials or mail before TLS')
      if (command === 'AUTH') {
        assert.equal(Buffer.from(line.split(' ')[2], 'base64').toString(), '\0fixture-login\0fixture-secret')
        return socket.write('235 authenticated\r\n')
      }
      if (command === 'MAIL') assert.equal(line, `MAIL FROM:<${from}>`)
      else if (command === 'RCPT') assert.equal(line, `RCPT TO:<${draft.to}>`)
      else if (command === 'DATA') {
        data = true
        return socket.write('354 continue\r\n')
      } else if (command === 'QUIT') return socket.end('221 done\r\n')
      else assert.fail('Unexpected command')
      socket.write('250 accepted\r\n')
    })
  }
  const server = net.createServer((socket) => {
    connections.push(socket)
    if (port === '465') upgrade(socket)
    else serve(socket, false)
  })
  t.after(() => {
    for (const socket of connections) socket.destroy()
    server.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const local = server.address()
  assert(local && typeof local !== 'string')
  const tcpConnect = net.connect,
    tlsConnect = tls.connect
  t.mock.method(net, 'connect', (options: TcpNetConnectOpts, callback: () => void) => {
    assert.equal(options.host, '127.0.0.1')
    assert.equal(options.port, 587)
    return tcpConnect({ ...options, port: local.port }, callback)
  })
  t.mock.method(tls, 'connect', (options: ConnectionOptions, callback: () => void) => {
    assert.equal(options.host, '127.0.0.1')
    assert.equal(options.rejectUnauthorized, true)
    assert.equal(options.minVersion, 'TLSv1.2')
    if (!options.socket) assert.equal(options.port, 465)
    return tlsConnect({ ...options, ca: reject === 'certificate' ? [] : pem, port: local.port }, callback)
  })
  return { smtp, commands, message, connections }
}

for (const port of ['465', '587'] as const) {
  test(`Wire test on SMTP ${port} binds the exact message and permits one in-flight send`, async (t) => {
    const { smtp, commands, message, connections } = await wire(t, port)
    const input = { ...draft }
    const preview = smtp.prepare(company, session, input)
    input.body = 'Changed input'
    preview.to = 'alternate@example.invalid'
    const send = smtp.send(company, session, preview.token, (mail) => {
      assert.equal(connections.length, 0)
      assert.deepEqual(mail, { from, ...draft })
      mail.subject = 'Changed receipt'
    })
    await assert.rejects(smtp.send(company, session, preview.token), /approval/)
    await send
    await assert.rejects(smtp.send(company, session, preview.token), /approval/)
    assert.equal(connections.length, 1)
    assert.deepEqual(commands.slice(0, commands.indexOf('DATA') + 1), [
      'EHLO',
      ...(port === '587' ? ['STARTTLS', 'EHLO'] : []),
      'AUTH',
      'MAIL',
      'RCPT',
      'DATA',
    ])
    const [headers, body] = message.join('\r\n').split('\r\n\r\n')
    for (const line of [`From: ${from}`, `To: ${draft.to}`, `Subject: ${draft.subject}`])
      assert(headers.includes(line))
    assert.match(headers, /Content-Type: text\/plain/i)
    assert.doesNotMatch(headers, /fixture|text\/html|attachment/i)
    // MIME text uses CRLF even when the user entered LF.
    assert.equal(Buffer.from(body, 'base64').toString(), draft.body.replaceAll('\n', '\r\n'))
  })
}
for (const reject of ['tls', 'certificate', 'data'] as const) {
  test(`SMTP ${reject} rejection never leaks provider text or retries`, async (t) => {
    const { smtp, commands, connections } = await wire(t, '587', reject)
    const { token } = smtp.prepare(company, session, draft)
    await assert.rejects(smtp.send(company, session, token), (error) => {
      assert(error instanceof Error)
      assert.match(error.message, /unconfirmed/)
      assert.doesNotMatch(error.message, /fixture/)
      return true
    })
    await assert.rejects(smtp.send(company, session, token), /approval/)
    assert.equal(connections.length, 1)
    if (reject !== 'data') assert.deepEqual(commands, ['EHLO', 'STARTTLS'])
    else assert.equal(commands.filter((command) => command === 'DATA').length, 1)
  })
}
