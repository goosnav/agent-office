import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { request } from 'node:http'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const help = `Agent Office event sender (Node 24)

  node scripts/office-event.mjs init --company UUID --source NAME --topic NAME --key FILE
  node scripts/office-event.mjs send --company UUID --source NAME --topic NAME --key FILE --id ID [--port 43851]

Use the lowercase UUID from the company's .company-id. Source and topic use
lowercase letters, digits and hyphens, starting with a letter (48 characters max).
Choose a new key file in an existing private directory outside companies and
repositories. Keep the key on the sending machine.

  COMPANY=$(cat /path/to/company-001/.company-id)
  KEY="$HOME/.dispatch.pem"
  node scripts/office-event.mjs init --company "$COMPANY" --source dispatch --topic shipment --key "$KEY"

Review the public JSON printed by init. Set the duty's employee, profile number
and brief, then save it as permissions/events/dispatch.json in that company.

  printf '%s' 'Parcel 42 shipped' | node scripts/office-event.mjs send --company "$COMPANY" --source dispatch --topic shipment --key "$KEY" --id shipment-42

Send reads UTF-8 text from stdin (up to 4000 characters, no credentials).
It posts only to 127.0.0.1. Use a unique ID of 1 to 96 letters, digits, dots,
underscores, colons or hyphens starting with a letter or digit. On retry, keep
the same ID, topic and exact text, including line breaks.`

class SenderError extends Error {}

function check(ok, message) {
  if (!ok) throw new SenderError(message)
}

function keyPath(key) {
  check(key, 'Provide --key FILE.')
  const path = resolve(key)
  const parent = realpathSync.native(dirname(path))
  for (let dir = parent; ; dir = dirname(dir)) {
    const has = (name) => lstatSync(join(dir, name), { throwIfNoEntry: false })
    check(
      !(basename(import.meta.dirname) === 'scripts' && dir === dirname(import.meta.dirname)) &&
        !/^company-\d{3,}$/i.test(basename(dir)) &&
        !['.git', '.hg', '.svn', '.company-id'].some(has) &&
        !(has('HEAD') && has('objects')),
      'Keep the private key outside company folders and repositories.',
    )
    if (dir === dirname(dir)) break
  }
  return join(parent, basename(path))
}

function initialize(file, company, source, topic) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  writeFileSync(file, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
  const brief = 'Summarize what changed and recommend the next step.'
  return {
    company,
    source,
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    duties: [{ id: 'review-event', topic, owner: 'E-101', profile: 1, brief }],
  }
}

function loadKey(file) {
  check(lstatSync(file).isFile(), 'Use a regular file for the private key.')
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = fstatSync(fd)
    check(
      stat.isFile() &&
        stat.nlink === 1 &&
        stat.size <= 4096 &&
        (process.platform === 'win32' || !(stat.mode & 0o077)),
      'Use a private regular key file with owner-only permissions.',
    )
    const key = createPrivateKey(readFileSync(fd))
    check(key.asymmetricKeyType === 'ed25519', 'Use a dedicated Ed25519 key.')
    return key
  } finally {
    closeSync(fd)
  }
}

async function readText(stream, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    check(size <= limit, 'Input or response too large.')
    chunks.push(chunk)
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks))
}

// Mirror privateContent in src/core/portable.ts so the sender needs only Node.
const keyBlock =
  /-----BEGIN [A-Z0-9 -]*(?:PRIVATE|SECRET) KEY(?: BLOCK)?-----|PuTTY-User-Key-File-\d+:|openssh-key-v1/i
const assignment =
  /(?:^|[^a-z0-9])(?:password|passwd|passphrase|credentials?|authorization|(?:api|private|signing|secret|access)[ _.-]?key|(?:client|api)?[ _.-]?secret|(?:access|refresh|auth|api|session|bearer)?[ _.-]?token)["']?\s*[:=]/i
const credential =
  /\b(?:bearer\s+[\w./+=-]{8,}|basic\s+[A-Za-z\d+/]{12,}={0,2}|(?:AKIA|ASIA)[A-Z0-9]{16}|github_pat_[\w-]{16,}|gh[pousr]_[\w-]{16,}|(?:sk-|glpat-|xox[baprs]-|AIza)[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|[a-z]{1,20}:\/\/[^/\s@:]{1,200}:[^/\s@]{1,200}@)/i

function privateContent(value) {
  return keyBlock.test(value) || assignment.test(value) || credential.test(value)
}

async function payload(id, topic) {
  check(
    id && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(id) && !privateContent(id),
    'Provide a valid --id (1 to 96 characters without credentials).',
  )
  const text = await readText(process.stdin, 16384)
  check(
    text.trim() && text.length <= 4000 && !text.includes('\0') && !privateContent(text),
    'Provide nonblank text on stdin, up to 4000 characters without credentials.',
  )
  const body = Buffer.from(JSON.stringify({ id, topic, text }))
  check(body.length <= 16384, 'Encoded event exceeds 16384 bytes.')
  return body
}

async function deliver(port, path, key, body) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const prefix = Buffer.from(`agent-office-event-v1\n${path}\n${timestamp}\n`)
  const headers = {
    Host: `127.0.0.1:${port}`,
    'Content-Type': 'application/json',
    'Content-Length': body.length,
    'X-Office-Timestamp': timestamp,
    'X-Office-Signature': sign(null, Buffer.concat([prefix, body]), key).toString('base64'),
  }
  const signal = AbortSignal.timeout(5000)
  const response = await new Promise((resolve, reject) => {
    const options = { hostname: '127.0.0.1', port, method: 'POST', path, headers, agent: false, signal }
    const req = request(options, resolve)
    req.once('error', reject)
    req.end(body)
  })
  if (response.statusCode !== 200 && response.statusCode !== 201) {
    response.destroy()
    throw new SenderError(`Event rejected (HTTP ${response.statusCode}).`)
  }
  const raw = await readText(response, 4096).catch((error) => {
    signal.throwIfAborted()
    throw error
  })
  const { replay, deliveries } = JSON.parse(raw)
  check(
    typeof replay === 'boolean' && Number.isSafeInteger(deliveries) && deliveries >= 0,
    'Invalid receipt.',
  )
  return { replay, deliveries }
}

async function main([command, ...args]) {
  if (command === '--help' || args.includes('--help')) return console.log(help)
  check(command === 'init' || command === 'send', 'Choose init or send. See --help.')
  const names = ['company', 'source', 'topic', 'key']
  if (command === 'send') names.push('id', 'port')
  const options = Object.fromEntries(names.map((name) => [name, { type: 'string' }]))
  const { values } = parseArgs({ args, options })
  const { company, source, topic, key, id, port = '43851' } = values
  const uuid =
    /^(?:[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/
  const slug = (value) => value && /^[a-z][a-z0-9-]{0,47}$/.test(value) && !privateContent(value)
  check(uuid.test(company), 'Provide a lowercase company UUID.')
  check(slug(source) && slug(topic), 'Provide valid --source and --topic names without credentials.')
  const file = keyPath(key)
  if (command === 'init')
    return console.log(JSON.stringify(initialize(file, company, source, topic), null, 2))
  check(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535, 'Use a port from 1 to 65535.')
  const receipt = await deliver(
    Number(port),
    `/api/events/${company}/${source}`,
    loadKey(file),
    await payload(id, topic),
  )
  console.log(JSON.stringify(receipt))
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  // Never print supplied arguments, key material, event text or server output.
  if (error instanceof SenderError) console.error(error.message)
  else if (error.code === 'EEXIST') console.error('Key already exists. Choose a new file.')
  else if (error.code === 'ABORT_ERR' || error.name === 'TimeoutError')
    console.error('Event request timed out. Retry with the same ID, topic and text.')
  else console.error('Could not process event. Check arguments, key, input and local runner. See --help.')
  process.exitCode = 1
}
