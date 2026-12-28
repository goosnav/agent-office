import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { choices } from '../src/core/businessTemplates'
import { commit } from '../src/core/company'
import { exportCompanyTemplate, importCompanyTemplate } from '../src/core/companyTemplate'
import { policyFor, supervisor } from '../src/core/organization'
import { validateSnapshot } from '../src/core/restore'
import { human, offline } from '../src/core/team'

test('Independent Venture imports a four-person team with an optional review objective and no grants', () => {
  const path = new URL('../templates/independent-venture.office-template.json', import.meta.url)
  const draft = importCompanyTemplate(readFileSync(path, 'utf8'))
  const { name, purpose, zone, positions, handbook, people } = draft
  assert(!choices.some((t) => t.name === name))
  assert.equal(draft.modelHint, undefined)
  assert.equal(positions, 16)
  assert(handbook?.['START.md'] && handbook['viability.md'])
  assert(people.every((p) => p.model === offline && p.charter.length <= 250))

  const setup = { type: 'create', name, purpose, zone, positions, handbook, people, owner: 'Lee' } as const
  const create = (input: typeof setup) =>
    validateSnapshot(commit(undefined, randomUUID(), input, Date.now(), randomUUID()))
  const c = create(setup)
  const [lead, ...team] = c.employees.filter((e) => e.kind === 'ai')
  assert.equal(lead.name, 'Ben')
  assert.equal(lead.rank, 'manager')
  assert.equal(supervisor(c, lead.id), human(c).id)
  assert.deepEqual(
    team.map((e) => e.name),
    ['Eli', 'Marcus', 'Isaac'],
  )
  assert(team.every((e) => e.rank === 'specialist' && supervisor(c, e.id) === lead.id))
  assert(!c.management && !c.staffing && !c.background && !c.approvals?.length)
  for (const records of [c.jobs, c.models, c.files, c.memos, c.turns]) assert.equal(records.length, 0)
  assert.deepEqual(importCompanyTemplate(exportCompanyTemplate(c)), draft)

  const model = `fixture@${'a'.repeat(64)}`
  const reviewed = { ...setup, model, manageTeams: true, people: people.map((p) => ({ ...p, model })) }
  const enabled = create(reviewed)
  assert.equal(enabled.management?.length, 1)
  for (const e of team) assert.equal(policyFor(enabled, e.id)?.manager, lead.id)
  assert.equal(enabled.management?.[0].objective, c.teamBriefs?.[lead.id])
})
