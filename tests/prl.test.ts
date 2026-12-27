import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { defaultPRL, routePRL } from '../src/core/prl'
import { analysts } from '../src/core/team'
import { DeskDisk } from '../src/runner/disk'
import { Workspace } from '../src/runner/workspace'

const c = commit(
  undefined,
  randomUUID(),
  { type: 'create', positions: 16, owner: 'Lee', name: 'Desk', zone: 'UTC', people: analysts },
  1000,
  randomUUID(),
)
const header = 'Action,Target,UpToUSD,Approvers\n'
const email = (target: string) => ({ action: 'email', target }) as const
const pay = (cents: number, target = 'Supply, Inc.') => ({ action: 'payment', target, cents }) as const
const task = { action: 'task', target: 'Ship cartons' } as const
const owner = ['E-01']

test('Every default requires the human owner even after a leadership transfer', () => {
  const other = commit(c, c.id, { type: 'transfer', id: 'E-101', swap: true }, 1001, randomUUID())
  for (const request of [email('team@example.com'), pay(50), task]) {
    assert.deepEqual(routePRL(c, defaultPRL, request), owner)
    assert.deepEqual(routePRL(other, defaultPRL, request), owner)
  }
})

test('Exact mailbox beats exact domain, subdomains fall back independently and all required people survive', () => {
  const rows = [
    'email,example.com,,E-102 owner',
    'email,*,,deny',
    'email,Orders+one@example.com,,E-101 E-102 owner',
  ]
  for (const order of [rows, [...rows].reverse()]) {
    const csv = header + order.join('\n')
    assert.deepEqual(routePRL(c, csv, email(' orders+one@EXAMPLE.com ')), ['E-01', 'E-101', 'E-102'])
    assert.deepEqual(routePRL(c, csv, email('orders@example.com')), ['E-01', 'E-102'])
    for (const host of ['sub.example.com', 'anotherexample.com', 'example.com.test'])
      assert.throws(() => routePRL(c, csv, email(`orders@${host}`)), /denies/)
  }
})

test('Reordered UTF-8 spreadsheet columns, escaped quotes and inclusive payment thresholds are exact', () => {
  const rows = [
    'Approvers,Target,UpToUSD,Action',
    'E-101,"Supply, Inc.",0.29,payment',
    'E-102,"Supply, Inc.","$1,000.00",Payment',
    'deny,"Supply, Inc.",,payment',
    'owner,*,,payment',
    'owner,"Box ""A""",,task',
  ]
  const csv = `\uFEFF${rows.join('\r\n')}\r\n`
  assert.deepEqual(routePRL(c, csv, pay(29)), ['E-101'])
  assert.deepEqual(routePRL(c, csv, pay(30)), ['E-102'])
  assert.deepEqual(routePRL(c, csv, pay(100000)), ['E-102'])
  assert.throws(() => routePRL(c, csv, pay(100001)), /denies/)
  assert.deepEqual(routePRL(c, csv, pay(100001, 'Other')), owner)
  assert.deepEqual(routePRL(c, csv, { action: 'task', target: 'Box "A"' }), owner)
  assert.throws(() => routePRL(c, csv, task), /No PRL/)
})

test('A payment over its exact ceiling cannot slip through a broader rule', () => {
  const csv = `${header}payment,*,,owner\npayment,Payee,10,E-101`
  assert.throws(() => routePRL(c, csv, pay(1001, 'payee')), /exceeds/)
  assert.deepEqual(routePRL(c, csv, pay(1000, 'payee')), ['E-101'])
  for (const cents of [0, -1, 0.01, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => routePRL(c, csv, pay(cents)))
  assert.throws(() => routePRL(c, csv, { action: 'payment', target: 'Payee' }))
  assert.throws(() => routePRL(c, csv, { ...task, cents: 10 }))
  assert.throws(() => routePRL(c, csv, pay(1, '*')))
})

test('Even malformed nonmatching rules, ambiguous rows, stale people and spreadsheet injection block routing', () => {
  for (const rule of [
    'email,bad address,,owner',
    'email,Jane <a@example.com>,,owner',
    'email,*.example.com,,owner',
    'task,Named,1,owner',
    'email,example.com,1,owner',
    'mail,*,12,owner',
    'task,Named,,',
    'task,Named,,E-999',
    'task,Named,,owner E-01',
    'task,Named,,E-101 E-101',
    'task,Named,,deny E-101',
    'task,Named,,allow',
    'task,Named,,owner,extra',
    'task,Named,owner',
    'task,*, ,E-101',
    'payment,x,1.001,owner',
    'payment,x,1e4,owner',
    'payment,x,"123,4",owner',
    'payment,x,15.00,owner\npayment,X,15,deny',
    'payment,x,9999999999999999999999,owner',
    'task, =A1,,owner',
    'task,"+formula",,owner',
    'task,"@name",,owner',
    'task,-1,,owner',
    'task,\tHidden,,owner',
    'task,\u200Bhidden,,owner',
    'task,\0bad,,owner',
    'task,"other\nline",,owner',
    'task,"unfinished,,owner',
    'task,broken"quote,,owner',
  ])
    assert.throws(() => routePRL(c, defaultPRL + rule, task), rule)
  for (const value of [
    '',
    header,
    'Target,Action,Approvers,Approvers\nx,task,owner,owner',
    'x'.repeat(131073),
  ])
    assert.throws(() => routePRL(c, value, task))
  const retired = structuredClone(c)
  retired.employees[1].archived = true
  assert.throws(() => routePRL(retired, `${header}task,*,,E-101`, task), /current employee/)
})

test('Workspace seeds a local owner policy once, keeps edits and excludes approval rules from ZIP text', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'office-prl-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const disk = new DeskDisk(root)
  const name = disk.allocate()
  const ws = new Workspace(disk, name)
  ws.sync(c)
  const file = join(root, name, 'PRL.csv')
  assert.equal(readFileSync(file, 'utf8'), defaultPRL)
  assert.match(readFileSync(join(root, name, 'FOLDERS.md'), 'utf8'), /PRL\.csv/)
  const edited = `${header}task,*,,deny`
  writeFileSync(file, edited)
  ws.sync(c)
  assert.equal(readFileSync(file, 'utf8'), edited)
  assert(!Object.hasOwn(ws.portable(c), 'PRL.csv'))
})
