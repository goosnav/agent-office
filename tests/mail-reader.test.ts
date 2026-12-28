import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { bytes } from '../src/core/context'
import { mailRead, recentMail } from '../src/core/mailReader'
import { privateContent } from '../src/core/portable'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'

const model = `test@${'a'.repeat(64)}`
const employee = 'E-101'
const copy = 'E-102'
const mail: Extract<Command, { type: 'mail' }> = {
  type: 'mail',
  recipient: employee,
  cc: [],
  subject: 'North dock',
  body: 'Inspect crate 704.',
  reply: false,
}
function office() {
  let c = commit(
    undefined,
    randomUUID(),
    {
      type: 'create',
      owner: 'Sam',
      name: 'Harbor',
      zone: 'UTC',
      positions: 16,
      model,
      people: analysts.map((e) => ({ ...e, model })),
    },
    1000,
    randomUUID(),
  )
  return (x: Command | WorkerCommand) => {
    c = commit(c, c.id, x, 1000, randomUUID())
    return c
  }
}
const read = (c: Company, line: string, who = employee) => mailRead(c, who, `@tools/mail ${line}`)

test('Mailbox access follows each delivery, including CC and Everyone, without inheriting an entire thread', () => {
  const send = office()
  send({ ...mail, cc: [copy], reply: true })
  send({ type: 'answer', id: 'M-1', lease: 'mail' })
  send({ type: 'finish', lease: 'mail', inputTokens: 65, outputTokens: 6, output: 'Private reply.' })
  send({ ...mail, body: 'Same subject, separate thread.' })
  send({ ...mail, parent: 'M-2', cc: [copy], body: 'Shared update.' })
  send({ ...mail, cc: [copy], everyone: true, body: 'Company notice.' })
  send({ type: 'memo', kind: 'message', recipient: copy, body: 'Private chat.' })
  const c = validateSnapshot(send({ type: 'hire', people: [{ ...analysts[0], model, name: 'Later' }] }))
  const before = structuredClone(c)
  assert.deepEqual(JSON.parse(read(c, 'M-1')).replies, ['M-2'])
  assert.equal(JSON.parse(read(c, 'M-2')).body, 'Private reply.')
  assert.equal(JSON.parse(read(c, 'M-4')).parent, 'M-2')
  assert.equal(JSON.parse(read(c, 'M-4', copy)).parent, undefined)
  const list = JSON.parse(read(c, 'list', copy)).mail
  assert.deepEqual(
    list.map((m: { id: string }) => m.id),
    ['M-5', 'M-4', 'M-1'],
  )
  assert.equal(list[0].via, 'everyone')
  assert.equal(list[2].via, 'cc')
  for (const id of ['M-2', 'M-3', 'M-6']) assert.equal(read(c, id, copy), read(c, 'M-999', copy))
  assert.equal(recentMail(c, copy, 'Read M-2'), '')
  assert.equal(recentMail(c, 'E-103', 'Latest email'), '')
  assert.equal(read(c, 'M-5', 'E-103'), read(c, 'M-999'))
  assert.deepEqual(c, before)
})

test('Mail lookup and chat excerpts respect profile changes even at identical timestamps and employee IDs', () => {
  const send = office()
  const prior = send(mail)
  const separate = office()({ ...mail, body: 'Elsewhere.' })
  assert.match(read(prior, 'M-1'), /704/)
  assert.doesNotMatch(read(separate, 'M-1'), /704/)
  assert.doesNotMatch(recentMail(separate, employee, 'M-1'), /704/)
  const changed = send({ type: 'edit', id: employee, ...analysts[0], model, roles: ['Dispatcher'] })
  assert.equal(recentMail(changed, employee, 'North dock'), '')
  assert.equal(read(changed, 'M-1'), read(prior, 'M-999'))
  send({ ...mail, parent: 'M-1', body: 'Late truck.' })
  const next = validateSnapshot(send({ ...mail, subject: 'East pier', body: 'Refill supplies.' }))
  assert.equal(JSON.parse(read(next, 'M-2')).parent, undefined)
  assert.match(recentMail(next, employee, 'Latest email'), /Refill supplies/)
  assert.match(recentMail(next, employee, 'Which truck was late?'), /Late truck/)
  assert.match(recentMail(next, employee, 'M-2'), /@tools\/mail M-2/)
  assert.equal(recentMail(next, employee, 'M-1'), '')
  for (const held of [
    send({ type: 'pause', id: employee, value: true }),
    send({ type: 'pause', value: true }),
  ]) {
    assert.equal(recentMail(held, employee, 'Latest email'), '')
    assert.equal(read(held, 'M-3'), read(prior, 'M-999'))
  }
})

test('Find requires all keywords on one visible message and pages newest first without credentials', () => {
  const send = office()
  for (let i = 1; i <= 6; i++) send({ ...mail, body: `Vessel ${i} arrived.` })
  send({ ...mail, subject: 'Unrelated', body: 'Vessel 7' })
  send({ ...mail, subject: 'password=fixture', body: 'Vessel 8' })
  const c = send({ ...mail, body: `Vessel 9 ${'z'.repeat(2000)} token=fixture` })
  for (const request of ['list', 'find NORTH vessel']) {
    const page = JSON.parse(read(c, request))
    assert.equal(page.next, `@tools/mail ${request}#2`)
    assert.equal(page.mail[0].id, request === 'list' ? 'M-7' : 'M-6')
    assert.equal(JSON.parse(mailRead(c, employee, page.next)).mail.at(-1).id, 'M-1')
  }
  assert.match(recentMail(c, employee, 'Latest mail'), /Vessel 7/)
  for (const request of [
    'M-8',
    'M-9',
    'M-1#0',
    'M-1#999999',
    'M-1\n@tools/mail M-2',
    'find password=fixture',
    'find',
    'list#0',
  ]) {
    assert.equal(read(c, request), read(c, 'M-999'))
  }
})

test('Every read preserves quoted multilingual text within the UTF-8 chat limits', () => {
  const send = office()
  const body = '🚢"\n税\\'.repeat(630)
  const subject = '“'.repeat(180)
  const c = send({ ...mail, subject, body })
  const preview = recentMail(c, employee, 'M-1')
  assert.match(preview, /quoted data/)
  assert(bytes(preview) <= 400)
  assert(!preview.includes('\n'))
  let command = '@tools/mail M-1',
    text = ''
  for (let i = 0; command && i < 32; i++) {
    const page = mailRead(c, employee, command)
    assert(page.isWellFormed() && bytes(page) <= 1900 && !privateContent(page))
    const data = JSON.parse(page)
    assert.equal(data.subject, subject)
    text += data.body
    command = data.next
  }
  assert.equal(text, body)
})
