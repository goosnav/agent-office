import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import {
  exportCompanyTemplate,
  importCompanyTemplate,
  planTemplatePeople,
  templateByteLimit,
} from '../src/core/companyTemplate'
import { options } from '../src/core/rosterTemplates'
import { analysts, ceo, human, offline } from '../src/core/team'
import { type Command, type Company, CreateSchema } from '../src/core/types'

const create = {
  type: 'create',
  name: 'North depot',
  owner: 'Original owner',
  purpose: 'Check ordered supplies.',
  zone: 'America/Los_Angeles',
  positions: 16,
} as const
const model = `fixture:1b@${'a'.repeat(64)}`
const staff = analysts.map((p) => ({ ...p, model }))
const original = () =>
  commit(undefined, randomUUID(), { ...create, model, people: staff }, Date.now(), randomUUID())
const apply = (c: Company, x: Command) => commit(c, c.id, x, Date.now(), randomUUID())
const data = () => JSON.parse(exportCompanyTemplate(original()))
const load = (value: unknown) => importCompanyTemplate(JSON.stringify(value))
const open = (text: string) => {
  const { name, purpose, zone, people, positions } = importCompanyTemplate(text)
  return commit(
    undefined,
    randomUUID(),
    { type: 'create', name, purpose, zone, people, positions, owner: 'New owner' },
    Date.now(),
    randomUUID(),
  )
}

test('a portable roster contains no owner, account, prior work, permissions or durable identities', () => {
  let c = apply(original(), { type: 'hire', people: [{ ...analysts[0], name: 'Retired employee' }] })
  c = apply(c, { type: 'retire', id: 'E-103' })
  c = apply(c, { type: 'background', value: true })
  c = apply(c, {
    type: 'management',
    enabled: true,
    manager: 'E-102',
    objective: 'Private policy',
    allowMeetings: true,
  })
  c = apply(c, {
    type: 'write',
    title: 'Private job',
    brief: 'Private brief',
    owner: 'E-101',
    reviewer: 'E-102',
  })
  c = apply(c, { type: 'memo', kind: 'message', recipient: 'E-101', body: 'Private note' })
  c = apply(c, { type: 'pause', value: true, id: 'E-101' })
  const before = structuredClone(c)
  const text = exportCompanyTemplate(c)
  const portable = JSON.parse(text)
  assert.deepEqual(Object.keys(portable).sort(), [
    'format',
    'modelHint',
    'name',
    'people',
    'positions',
    'purpose',
    'version',
    'zone',
  ])
  assert.equal(portable.modelHint, 'fixture:1b')
  assert.equal(portable.people.length, 2)
  assert.deepEqual(Object.keys(portable.people[0]).sort(), [
    'charter',
    'color',
    'name',
    'personality',
    'rank',
    'roles',
    'station',
  ])
  for (const value of [
    'Original owner',
    'Retired employee',
    'Private',
    model,
    c.id,
    'E-101',
    'W-1',
    ...c.events.map((e) => e.request),
  ])
    assert(!text.includes(value))
  const draft = importCompanyTemplate(text)
  assert.equal(draft.zone, create.zone)
  assert(draft.people.every((p) => p.model === offline))
  draft.people[0].roles.push('Manager')
  assert.deepEqual(c, before)
  const fresh = open(text)
  assert.equal(fresh.name, c.name)
  assert.equal(fresh.purpose, c.purpose)
  assert.equal(fresh.revision, 1)
  assert.equal(fresh.employees[1].paused, false)
  assert.equal(fresh.background, false)
  assert.equal(fresh.management, undefined)
  for (const records of [fresh.jobs, fresh.files, fresh.turns, fresh.memos, fresh.models, fresh.released])
    assert.equal(records.length, 0)
  assert.equal(human(fresh).name, 'New owner')
})

test('rank follows the person across export and import, independently of titles and permissions', () => {
  const base = data()
  const executive = { ...base.people[0], rank: 'executive', roles: ['Assistant'] }
  const operator = {
    ...base.people[1],
    rank: 'operator',
    roles: ['Operations manager'],
    reportsTo: executive.station,
  }
  const fresh = open(JSON.stringify({ ...base, people: [executive, operator] }))
  assert.deepEqual(
    fresh.employees.slice(1).map((e) => e.rank),
    ['executive', 'operator'],
  )
  assert.deepEqual(JSON.parse(exportCompanyTemplate(fresh)).people, [executive, operator])
  assert(!fresh.management && !fresh.staffing && !fresh.approvals?.length)

  const old = open(
    JSON.stringify({
      ...base,
      people: [
        { ...executive, rank: undefined },
        { ...operator, rank: undefined },
      ],
    }),
  )
  assert.deepEqual(
    old.employees.slice(1).map((e) => e.rank),
    ['manager', 'specialist'],
  )
  for (const [lead, report] of [
    ['manager', 'executive'],
    [undefined, 'executive'],
    ['specialist', 'operator'],
    ['operator', 'specialist'],
  ]) {
    const people = [
      { ...executive, rank: lead },
      { ...operator, rank: report },
    ]
    assert.throws(() => load({ ...base, people }), /managers and executives/)
    const input = { ...create, people: people.map((p) => ({ ...p, model: offline })) }
    assert.throws(
      () => commit(undefined, randomUUID(), input, Date.now(), randomUUID()),
      /managers and executives/,
    )
  }
})

test('owners can supply a broader reporting line than the automatic hiring limit', () => {
  const base = data()
  const lead = { ...base.people[0], rank: 'manager', station: 'O01' }
  const reports = Array.from({ length: 8 }, (_, i) => ({
    ...base.people[1],
    station: `C0${i + 1}`,
    reportsTo: lead.station,
  }))
  const c = open(JSON.stringify({ ...base, people: [lead, ...reports] }))
  assert.deepEqual(Object.values(c.reporting ?? {}), Array(8).fill(c.employees[1].id))
  assert(!c.staffing?.length)
})

test('staffing templates distinguish routine roles from management without making anyone an executive', () => {
  const managers = ['Manager', 'Operations manager', 'HR manager', 'Project manager', 'Service manager']
  const operators = ['Stock clerk', 'Proofreader', 'Receptionist']
  for (const title of [...managers, ...operators]) {
    const job = options.find((p) => p.roles[0] === title)
    assert.equal(job?.rank, managers.includes(title) ? 'manager' : 'operator')
  }
  assert(!options.some((p) => p.rank === 'executive'))
})

test('all 64 AI staff can start together, including reserved offices and a former CEO with 12 other roles', () => {
  const people = planTemplatePeople(
    Array.from({ length: 64 }, (_, i) => ({
      ...analysts[0],
      name: `Robert ${i}`,
      roles: i === 0 ? Array.from({ length: 12 }, (_, j) => `Duty ${j}`) : ['Analyst'],
    })),
    64,
  )
  let c = commit(undefined, randomUUID(), { ...create, positions: 64, people }, Date.now(), randomUUID())
  assert.equal(c.employees.length, 65)
  assert.deepEqual(c.released, [])
  c = apply(c, { type: 'transfer', id: 'E-101', swap: true })
  assert.equal(ceo(c).roles.length, 13)
  const text = exportCompanyTemplate(c)
  const fresh = open(text)
  assert.equal(ceo(fresh), human(fresh))
  assert.equal(ceo(fresh).station, 'visitor')
  assert.equal(fresh.employees.length, 65)
  assert.equal(new Set(fresh.employees.map((p) => p.station)).size, 65)
  for (const [i, p] of people.entries()) {
    assert.equal(fresh.employees[i + 1].station, p.station)
    assert.deepEqual(fresh.employees[i + 1].roles, p.roles)
    assert.equal(fresh.employees[i + 1].name, p.name)
  }
  assert.deepEqual(fresh.released, [])
  assert.throws(() => planTemplatePeople(people, 32), /positions/)
  assert(!CreateSchema.safeParse({ ...create, positions: 64, people: [...people, people[0]] }).success)
  const onlyCEO = apply(c, { type: 'edit', id: 'E-101', ...analysts[0], roles: ['CEO'] })
  const changed = importCompanyTemplate(exportCompanyTemplate(onlyCEO))
  assert.deepEqual(changed.people[0].roles, ['Advisor'])
  assert.match(changed.notes.join(' '), /CEO.*Advisor/)
})

test('editing the plan keeps valid stations and seats new people according to their roles', () => {
  const current = [
    { ...analysts[0], station: 'C42' },
    { ...analysts[0], station: 'C01' },
    { ...analysts[1], roles: ['Manager'] },
    { ...analysts[0], roles: ['Reception'] },
  ]
  const planned = planTemplatePeople(current, 16)
  assert.deepEqual(
    planned.map((p) => p.station),
    ['C02', 'C01', 'O01', 'R01'],
  )
  assert('station' in current[0] && current[0].station === 'C42')
  for (const people of [
    [{ ...analysts[0], station: 'O00' }],
    [{ ...analysts[0], station: 'R02' }],
    [planned[1], planned[1]],
  ])
    assert.throws(
      () => commit(undefined, randomUUID(), { ...create, people }, Date.now(), randomUUID()),
      /space/,
    )
  const c = commit(
    undefined,
    randomUUID(),
    { ...create, people: [{ ...analysts[0], station: 'O02' }] },
    Date.now(),
    randomUUID(),
  )
  const retired = apply(c, { type: 'retire', id: 'E-101' })
  assert.throws(() => apply(retired, { type: 'hire', people: [{ ...analysts[0], station: 'O02' }] }), /space/)
})

test('only versioned, bounded, data-only templates are accepted', () => {
  const base = data()
  for (const invalid of [
    { format: 'backup' },
    { version: 2 },
    { id: randomUUID() },
    { name: ' ' },
    { positions: 12 },
    { zone: 'invalid/time' },
    { owner: 'Evan' },
    { models: [model] },
    { modelHint: model },
    { modelHint: 'repo/../../secret' },
    { management: [] },
    { released: ['O02'] },
    { purpose: 'x'.repeat(801) },
    { people: Array.from({ length: 17 }, () => base.people[0]) },
  ])
    assert.throws(() => load({ ...base, ...invalid }))
  for (const invalid of [
    { id: 'E-101' },
    { roles: ['ceo'] },
    { rank: 'president' },
    { roles: [] },
    { roles: Array(13).fill('Writer') },
    { charter: 'x'.repeat(4001) },
    { avatar: 'https://example.invalid/profile.glb' },
    { permissions: ['write'] },
    { model },
    { personality: '\0' },
    { station: 'O00' },
    { station: 'C34' },
    { station: base.people[1].station },
    { color: 'red' },
  ])
    assert.throws(() => load({ ...base, people: [{ ...base.people[0], ...invalid }, base.people[1]] }))
  assert.throws(() => importCompanyTemplate('not JSON'), /version 1/)
  assert.throws(() => importCompanyTemplate('📦'.repeat(templateByteLimit / 4 + 1)), /24 MB/)
  const blank = load({ ...base, zone: undefined, people: [] })
  assert.equal(blank.zone, 'UTC')
  assert.deepEqual(blank.people, [])
})

test('possible credentials and local paths are rejected both ways without echoing private values', () => {
  for (const detail of [
    'OPENAI_API_KEY=private',
    'Bearer 12345678901234',
    'password: do-not-share',
    'C:\\Users\\must-not-leak',
    '/home/user/agent-office',
    'file:///tmp/secret',
    `sk-${'a'.repeat(40)}`,
  ]) {
    const c = original()
    c.employees[1].charter = detail
    assert.throws(() => exportCompanyTemplate(c), /Remove possible credentials/)
    assert.throws(() => load({ ...data(), purpose: detail }), /Remove possible credentials/)
  }
})

test('local character bytes survive a round trip and external or damaged GLB records fail closed', () => {
  const raw = readFileSync(new URL('../public/models/ao-employee.glb', import.meta.url))
  const uri = (data: Buffer) => `data:model/gltf-binary;base64,${data.toString('base64')}`
  const before = original()
  before.employees[1].avatar = uri(raw)
  const text = exportCompanyTemplate(before)
  assert.equal(open(text).employees[1].avatar, before.employees[1].avatar)
  const external = Buffer.from(raw)
  const offset = external.indexOf('"generator":')
  assert(offset >= 20)
  external.write('"uri"      :', offset)
  for (const invalid of [Buffer.from('not a model'), raw.subarray(0, -1), external]) {
    const value = JSON.parse(text)
    value.people[0].avatar = uri(invalid)
    assert.throws(() => load(value), /self-contained GLB/)
  }
})
