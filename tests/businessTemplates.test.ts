import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { choices } from '../src/core/businessTemplates'
import { commit } from '../src/core/company'
import { exportCompanyTemplate, importCompanyTemplate, planTemplatePeople } from '../src/core/companyTemplate'
import { inventory } from '../src/core/inventory'
import { dispatchFields, dispatchPrompt } from '../src/core/management'
import { policyFor, supervisor } from '../src/core/organization'
import { profilePrompt } from '../src/core/profile'
import { validateSnapshot } from '../src/core/restore'
import { removeStarter } from '../src/core/starter'
import { type Command, CreateSchema, type WorkerCommand } from '../src/core/types'
import { Store } from '../src/runner/store'

const templates = choices.filter((t) => t.handbook)
const model = `trial:1b@${'7'.repeat(64)}`
function setup(t: (typeof templates)[number], ai = false) {
  const positions = t.positions ?? 16
  return CreateSchema.parse({
    type: 'create',
    name: t.name,
    owner: 'Paul',
    positions,
    zone: t.zone,
    purpose: t.purpose,
    handbook: t.handbook,
    people: planTemplatePeople(t.people, positions).map((p) => (ai ? { ...p, model } : p)),
    ...(ai ? { model, manageTeams: true } : {}),
  })
}
const create = (x: Command) => commit(undefined, randomUUID(), x, Date.now(), randomUUID())

test('All four businesses are editable portable companies with complete teams and readable first assignments', () => {
  assert.deepEqual(
    templates.map((t) => t.name),
    ['GOOSNAV LLC', 'Goosnav Comics', 'Goosnav Labs', 'Marketing firm'],
  )
  for (const t of templates) {
    const c = validateSnapshot(create(setup(t)))
    assert.equal(c.management, undefined)
    assert.equal(c.staffing, undefined)
    assert(!c.background && !c.jobs.length && !c.turns.length && !c.models.length && !c.memos.length)
    const people = c.employees.slice(1)
    assert(people.every((e) => e.rank))
    assert.equal(people.filter((e) => e.rank === 'executive').length, t.name === 'GOOSNAV LLC' ? 1 : 0)
    for (const e of people) {
      const leads = Object.values(c.reporting ?? {}).includes(e.id)
      assert.equal(leads, e.rank === 'manager' || e.rank === 'executive')
    }
    assert(new Set(people.map((e) => e.name)).size === people.length)
    assert.equal(new Set(c.employees.map((e) => e.color.toLowerCase())).size, c.employees.length)
    assert.equal(new Set(people.map((e) => e.charter)).size, people.length)
    assert.equal(new Set(people.map((e) => e.personality)).size, people.length)
    const book = c.handbook
    assert(book)
    const guide = book['START.md']
    assert(guide.includes('## Brief') && Object.keys(book).length >= 7)
    for (const text of Object.values(book)) {
      assert(Buffer.byteLength(text) <= 1800)
      for (const match of text.matchAll(/@library\/templates\/([\w-]+\.md)/g)) assert(book[match[1]])
    }
    const live = validateSnapshot(create(setup(t, true)))
    assert(live.management && live.management.length >= 2)
    assert(live.management.every((p) => p.allowMeetings))
    for (const e of people) {
      const boss = supervisor(live, e.id)
      assert(e.charter.length <= (live.teamBriefs?.[e.id] ? 250 : 300))
      if (boss === 'E-01') {
        assert(live.teamBriefs?.[e.id])
        continue
      }
      assert.equal(policyFor(live, e.id)?.manager, boss)
      const lead = people.find((p) => p.id === boss)
      assert(lead)
      assert(profilePrompt(live, e.id, '{colleague}').includes(`You report to ${lead.name}`))
    }
    assert(!live.staffing?.length && !live.approvals?.length && !live.turns.length && !live.jobs.length)
    const fresh = importCompanyTemplate(exportCompanyTemplate(live))
    assert.deepEqual(fresh.people, t.people)
    assert.deepEqual(fresh.handbook, book)
    assert.equal(fresh.modelHint, 'trial:1b')
  }
})

test('Only authorized new template reviews offer a meeting with the assigned employee', () => {
  const settings = setup(templates[0], true)
  assert.equal(create({ ...settings, manageTeams: false, allowMeetings: true }).management, undefined)
  for (const allow of [true, false]) {
    let c = create(allow ? settings : { ...settings, allowMeetings: false })
    const person = c.employees.find((e) => e.kind === 'ai' && policyFor(c, e.id))
    assert(person)
    const policy = policyFor(c, person.id)
    assert(policy)
    assert.equal(!!policy.allowMeetings, allow)
    const apply = (command: Command | WorkerCommand) => {
      c = commit(c, c.id, command, Date.now(), randomUUID())
    }
    apply({ type: 'task', owner: person.id, brief: 'Check the handoff plan.' })
    assert(!c.dispatches?.length)
    apply({ type: 'claim', id: 'W-1', lease: 'assignment' })
    apply({
      type: 'finish',
      lease: 'assignment',
      inputTokens: 100,
      outputTokens: 8,
      output: 'Two steps conflict.',
    })
    const review = c.dispatches?.[0]
    assert(review)
    assert.equal(review.employee, policy.manager)
    assert(!c.meetings?.length)
    const fields = dispatchFields(c, review.id)
    assert(fields && 'action' in fields)
    assert.equal(fields.action.enum.includes('meeting'), allow)
    assert.equal(dispatchPrompt(c, review.id).includes('meeting = chair'), allow)
    apply({ type: 'dispatch', id: review.id, lease: 'review' })
    apply({
      type: 'finish',
      lease: 'review',
      inputTokens: 130,
      outputTokens: 40,
      output: JSON.stringify({ action: 'meeting', recipient: person.id, body: 'Which step comes first?' }),
    })
    const restored = validateSnapshot(JSON.parse(JSON.stringify(c)))
    assert.equal(restored.dispatches?.[0].state, allow ? 'complete' : 'failed')
    if (allow) {
      const meeting = restored.meetings?.[0]
      assert.equal(meeting?.origin, review.id)
      assert.equal(meeting?.chair, policy.manager)
      assert.deepEqual(meeting?.guests, [person.id])
      assert.equal(meeting?.work, 'W-1')
    } else assert(!restored.meetings?.length)
  }
})

test('Reporting survives resizing, removing a manager and changing a display name', () => {
  const [chief, head, analyst] = [templates[0].people[0], templates[0].people[1], templates[0].people[2]]
  const team = [
    { ...chief, station: 'O14' },
    { ...head, station: 'O08', reportsTo: 'O14' },
    { ...analyst, station: 'C29', reportsTo: 'O08' },
  ]
  const placed = planTemplatePeople(team, 16)
  assert.deepEqual(
    placed.map((e) => e.reportsTo),
    [undefined, 'O01', 'O02'],
  )
  const changed = planTemplatePeople(removeStarter(team, 1), 16)
  changed[0].name = 'Philip'
  const c = create({ ...setup(templates[0]), people: changed, positions: 16 })
  assert.equal(supervisor(c, 'E-102'), 'E-101')
  assert.equal(removeStarter(changed, 0)[0].reportsTo, undefined)
  assert.equal(team[2].reportsTo, 'O08')
})

test('Only the owner can grant staffing during setup. A company template cannot carry the grant.', () => {
  const x = setup(templates[0])
  const staff = x.people
  assert(staff)
  const company = validateSnapshot(
    create({ ...x, people: [{ ...staff[0], staffing: true }, ...staff.slice(1)] }),
  )
  assert.deepEqual(company.staffing, [company.employees[1].id])
  const plain = JSON.parse(exportCompanyTemplate(company))
  assert(!Object.hasOwn(plain.people[0], 'staffing'))
  plain.people[0].staffing = true
  assert.throws(() => importCompanyTemplate(JSON.stringify(plain)))
})

test('Incomplete or circular reporting, hidden files and paths fail before setup', () => {
  const t = templates[0]
  const x = setup(t)
  const staff = x.people
  assert(staff)
  const plain = JSON.parse(exportCompanyTemplate(create(x)))
  for (const patch of [
    { reportsTo: 'O12' },
    { reportsTo: 'O02' },
    { reportsTo: 'O04' },
    { objective: ' ' },
  ]) {
    const data = structuredClone(plain)
    Object.assign(data.people[0], patch)
    assert.throws(() => importCompanyTemplate(JSON.stringify(data)))
    assert.throws(() => create({ ...x, people: [{ ...staff[0], ...patch }, ...staff.slice(1)] }))
  }
  assert.throws(() => create({ ...x, manageTeams: true }), /connected model/)
  for (const handbook of [
    { '../job.md': 'hi' },
    { 'PRL.csv': 'hi' },
    { 'CON.md': 'hi' },
    { 'a.md': 'x', 'A.md': 'y' },
    { 'a.md': 'a'.repeat(4001) },
    { 'ok.md': 'api_key=example' },
    Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`${i}.md`, 'x'])),
  ]) {
    assert.throws(() => importCompanyTemplate(JSON.stringify({ ...plain, handbook })))
    assert.throws(() => create({ ...x, handbook }))
  }
  assert.throws(() => importCompanyTemplate(JSON.stringify({ ...plain, manageTeams: true })))
  assert.throws(() => importCompanyTemplate(JSON.stringify({ ...plain, allowMeetings: true })))
  assert.throws(() =>
    importCompanyTemplate(JSON.stringify({ ...plain, handbook: { 'bad.md': 'file:///home/work' } })),
  )
})

test('Editable sheets stay local, references resolve once, originals travel with templates and ZIP retains edits', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'handbook-'))
  let s = new Store(home)
  t.after(() => {
    s.close()
    rmSync(home, { recursive: true, force: true })
  })
  const company = randomUUID()
  const input = { company, expected: 0, command: setup(templates[0], true), request: randomUUID() }
  const c = s.apply(input).snapshot
  const files = join(home, 'company-001', 'library', 'templates')
  const sample = c.handbook?.['stock-and-service.md'].match(/sku,location[^\n]+\n(?:DEMO[^\n]+\n){2}/)?.[0]
  assert(sample)
  assert.equal(inventory(sample, 12).shortage, 2)
  const path = join(files, 'afternoon.md')
  writeFileSync(path, 'Latest evidence 871.')
  rmSync(join(files, 'comics-edition.md'))
  assert(s.apply(input).replay)
  s.close()
  s = new Store(home)
  assert(!existsSync(join(files, 'comics-edition.md')))
  assert.equal(readFileSync(path, 'utf8'), 'Latest evidence 871.')
  const { snapshot: work } = s.apply({
    company,
    expected: 1,
    request: randomUUID(),
    command: {
      type: 'write',
      owner: 'E-107',
      reviewer: 'E-122',
      title: 'Test a handoff',
      brief: 'Use @library/templates/afternoon.md for a short decision note.',
    },
  })
  assert(work.files.some((f) => f.body.includes('Latest evidence 871.')))
  const text = exportCompanyTemplate(work)
  assert(!text.includes('Latest evidence 871.'))
  assert.deepEqual(JSON.parse(text).handbook, c.handbook)
  const copy = s.apply({
    company: randomUUID(),
    request: randomUUID(),
    expected: 0,
    command: {
      type: 'importCompany',
      snapshot: work,
      files: s.portable(company, work.revision),
    },
  }).snapshot
  assert(copy.paused && !copy.models.length)
  const clone = join(home, 'company-002', 'library', 'templates')
  assert.equal(readFileSync(join(clone, 'afternoon.md'), 'utf8'), 'Latest evidence 871.')
  assert(!existsSync(join(clone, 'comics-edition.md')))
  assert.equal(supervisor(copy, 'E-107'), 'E-101')
})
