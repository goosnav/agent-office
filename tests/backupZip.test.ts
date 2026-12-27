import assert from 'node:assert/strict'
import { createCipheriv, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { unzipSync, zipSync } from 'fflate'
import { backup, openZip, saveZip, unlock } from '../src/browser/backup'
import { commit } from '../src/core/company'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'

const pass = randomUUID()
const encoder = new TextEncoder()
const company = commit(
  undefined,
  'source',
  {
    type: 'create',
    name: 'North company — 市場',
    owner: 'Walt',
    zone: 'UTC',
    positions: 16,
    people: analysts,
  },
  Date.UTC(2026, 11, 28),
  randomUUID(),
)
const files = {
  'prompts/company.md': 'Start with the delivery schedule.\n',
  'desks/E-101/job.md': 'Count the cartons. 📦',
  'desks/E-101/files/Weekly/Review.txt': 'First week\r\n',
  'library/Stock counts.csv': 'label,count\ncartons,14',
}
const snapshot = validateSnapshot(JSON.parse(JSON.stringify(company)))
const entry = 'company.encrypted'
const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())
const wrap = (members: Record<string, Uint8Array>, level: 0 | 6 = 0) =>
  new Blob([zipSync(members, { level, mtime: new Date(2000, 0, 1, 12) })])

test('standard ZIP reveals only instructions and ciphertext, including for non-ASCII desks', async () => {
  const first = await saveZip(company, pass, files)
  const second = await saveZip(company, pass, files)
  assert.equal(first.type, 'application/zip')
  const data = await bytes(first)
  assert.notDeepEqual(data, await bytes(second))
  const members = unzipSync(data)
  assert.deepEqual(Object.keys(members), [entry, 'README.txt'])
  assert.match(new TextDecoder().decode(members['README.txt']), /Agent Office/)
  const raw = Buffer.from(data)
  for (const value of [
    company.name,
    company.employees[1].name,
    pass,
    ...Object.keys(files),
    ...Object.values(files),
  ])
    assert(!raw.includes(value))
  assert.deepEqual(await openZip(first, pass), { snapshot, files })
  await assert.rejects(openZip(first, randomUUID()), /passphrase/i)
  await assert.rejects(saveZip(company, 'short', files), /12 characters/)
  await assert.rejects(unlock(new Blob([members[entry]]), pass), /version/)
})

test('legacy backups remain separate and portable records can omit editable files', async () => {
  const old = await backup(company, pass)
  assert.equal(await old.slice(0, 8).text(), 'OFFICE01')
  assert.deepEqual(await unlock(old, pass), snapshot)
  await assert.rejects(openZip(old, pass), /ZIP/)
  const current = await saveZip(company, pass)
  assert.deepEqual(await openZip(current, pass), { snapshot, files: {} })
  const members = unzipSync(await bytes(current))
  await assert.rejects(openZip(wrap({ ...members, [entry]: await bytes(old) }), pass), /version/)
})

test('reject changed ciphertext, repacked headers, duplicate and unsafe names without extracting', async () => {
  const original = await saveZip(company, pass, files)
  const data = await bytes(original)
  const members = unzipSync(data)
  const damaged = members[entry].slice()
  damaged[damaged.length - 1] ^= 1
  // A new CRC does not authorize a modified payload.
  await assert.rejects(openZip(wrap({ ...members, [entry]: damaged }), pass), /damaged/)
  const duplicate = Buffer.from(await bytes(wrap({ ...members, 'README.tx2': members['README.txt'] })))
  for (let i = duplicate.indexOf('README.tx2'); i >= 0; i = duplicate.indexOf('README.tx2', i + 1))
    duplicate.write('README.txt', i)
  const inflatedSize = data.slice()
  new DataView(inflatedSize.buffer).setUint32(22, 0xffffffff, true)
  for (const bad of [
    new Blob([duplicate]),
    new Blob([inflatedSize]),
    original.slice(0, -1),
    new Blob([data, 'x']),
    wrap({ ...members, 'README.txt': encoder.encode('replacement') }),
    wrap({ ...members, '../outside': new Uint8Array() }),
    wrap({ ...members, 'other.txt': new Uint8Array() }),
    wrap({ [entry]: new Uint8Array(2 ** 20), 'README.txt': members['README.txt'] }, 6),
    wrap(members, 6),
  ])
    await assert.rejects(openZip(bad, pass), /ZIP/)
  await assert.rejects(openZip({ size: 30_001_000 } as Blob, pass), /ZIP/)
})

test('validate joins, desk ownership, path collisions, text bounds and likely credentials before export', async () => {
  await assert.rejects(saveZip({ ...company, revision: 1000 }, pass), /company records/)
  await assert.rejects(
    saveZip({ ...company, purpose: 'Authorization: Bearer synthetic-unusable-key' }, pass),
    /credential/,
  )
  const badFiles: Record<string, string>[] = [
    { 'desks/E-405/context.md': 'Missing employee.' },
    { 'tools/tool.js': 'return input' },
    { 'library/notes.txt': 'secret_key=hidden' },
    { 'desks/E-101/tools.txt': 'grant' },
    { 'library/../outside.md': 'no' },
    { 'library/Notes.md': 'first', 'library/notes.md': 'second' },
    { 'prompts/manager.md': '💡'.repeat(1537) },
  ]
  for (const invalid of badFiles)
    await assert.rejects(saveZip(company, pass, invalid), /credential|portable file/)
})

// A transfer produced outside the app still needs valid evidence, a supported
// schema and approved file paths. Build it independently with Node's native API.
test('authenticated records still undergo import validation', async () => {
  const original = unzipSync(await bytes(await saveZip(company, pass)))
  function external(text: string) {
    const signature = Buffer.from('OFFZIP01')
    const salt = randomBytes(16),
      iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(pass, salt, 600000, 32, 'sha256'), iv)
    cipher.setAAD(signature)
    const data = Buffer.concat([
      signature,
      salt,
      iv,
      cipher.update(text),
      cipher.final(),
      cipher.getAuthTag(),
    ])
    return wrap({ ...original, [entry]: data })
  }
  const value = { format: 'agent-office-company', version: 1, snapshot, files }
  const text = JSON.stringify(value)
  assert.deepEqual(await openZip(external(text), pass), { snapshot, files })
  const invalid = [
    text.replace('"version":1', '"version":2,"version":1'),
    JSON.stringify({ ...value, version: 2 }),
    JSON.stringify({ ...value, authority: true }),
    JSON.stringify({ ...value, snapshot: { ...snapshot, events: [] } }),
    JSON.stringify({ ...value, files: { 'library/../../outside.md': 'x' } }),
  ]
  for (const bad of invalid)
    await assert.rejects(openZip(external(bad), pass), /ZIP|company records|portable file/)
})
