import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { commit } from '../src/core/company'
import { file, sample } from '../src/core/inventory'
import { analysts } from '../src/core/team'
import { ready } from '../src/core/work'
import { savedTarget } from '../src/core/targets'
import { trialFor } from '../src/core/graph'
import { CompanySchema, type Company, type Command, type WorkerCommand } from '../src/core/types'

const at = Date.parse('2026-12-28T09:00:00Z')
const task = { owner: 'E-101', reviewer: 'E-102', title: 'Restock', csv: sample }
const job = { type: 'assign', ...task } as const
function send(c: Company | undefined, x: Command | WorkerCommand, time = at) {
  return commit(c, 'c', x, time, randomUUID())
}
function setup() {
  return send(send(undefined, { type: 'create', name: 'Depot', positions: 16, owner: 'June', zone: 'UTC' }), {
    type: 'hire',
    people: analysts,
  })
}
function step(c: Company) {
  const lease = randomUUID()
  const j = ready(c, at)
  assert(j)
  return send(send(c, { type: 'claim', id: j.id, lease }), { type: 'finish', lease })
}
function learned() {
  const c = send(setup(), job)
  return step(step(send(c, { type: 'reply', id: 'W-1', target: 12, remember: true })))
}
test('a saved answer is scoped to company, SKU and location, named in evidence and reused after reopen', () => {
  const c = CompanySchema.parse(JSON.parse(JSON.stringify(learned())))
  assert.equal(savedTarget(setup(), sample), undefined)
  assert.equal(savedTarget(c, sample)?.units, 12)
  const stock = send(c, { ...job, csv: sample.replace(',,0', ',PO-2,4') })
  assert.equal(stock.jobs[1].targetVersion, 1)
  const complete = step(step(stock))
  assert.match(file(complete, complete.jobs[1].result).body, /Target v1 · 12 units · E-01 · W-1 · F-1/)
  assert.equal(complete.jobs[1].reason, '0 units short. No order placed.')
  for (const csv of [
    sample.replace('West', 'East'),
    sample.replace('CARTON-1', 'BOX-2'),
    sample.replace(',8,', ',,'),
  ])
    assert.equal(send(c, { ...job, csv }).jobs[1].target, undefined)
  const once = send(setup(), job)
  assert.equal(send(once, { type: 'reply', id: 'W-1', target: 17 }).targets, undefined)
  assert.equal(send(c, { ...job, target: 18 }).jobs[1].targetVersion, undefined)
})
test('corrections fence a late review and rerun only jobs using the replaced default', () => {
  const c = learned()
  const p = step(send(c, job))
  const active = send(p, { type: 'claim', id: 'W-2', lease: 'old' })
  const edited = send(active, { type: 'reviseTarget', version: 1, units: 21 })
  assert.equal(edited.jobs[0].target, 12)
  assert.equal(edited.jobs[1].target, 21)
  assert.equal(edited.jobs[1].report, undefined)
  assert.throws(() => send(edited, { type: 'finish', lease: 'old' }))
  assert.throws(() => send(edited, { type: 'reviseTarget', version: 1, units: 20 }))
  const checked = step(step(edited))
  assert.match(file(checked, checked.jobs[1].result).body, /13 units short/)
  assert.equal(checked.targets?.[0].units, 12)
  const removed = send(send(checked, job), { type: 'reviseTarget', version: 2 })
  assert.equal(removed.jobs[2].stage, 'target')
  assert.equal(savedTarget(removed, sample), undefined)
  const explicit = send(send(c, { ...job, target: 13 }), { type: 'reviseTarget', version: 1, units: 15 })
  assert.equal(explicit.jobs[1].target, 13)
})
test('published workflow resolves its blank target on each new occurrence, dry run agrees', () => {
  const c = send(learned(), { type: 'publish', ...task, time: '09:00', weekdays: true })
  const updated = send(c, { type: 'reviseTarget', version: 1, units: 0 })
  assert.equal(trialFor(updated, updated.workflows[0]).target, '0')
  const started = send(updated, { type: 'due', date: '2026-12-28' })
  assert.equal(started.jobs[1].target, 0)
  assert.equal(started.jobs[1].targetVersion, 2)
  assert.equal(ready(started)?.id, 'W-2')
  assert.throws(() => send(started, { type: 'due', date: '2026-12-28' }))
})
test('expired evidence needs a confirmed observation and cannot silently move to another warehouse', () => {
  const c = send(learned(), job)
  const tomorrow = at + 86400001
  const stale = send(c, { type: 'claim', id: 'W-2', lease: 'old' }, tomorrow)
  const repair = { type: 'repair', id: 'W-2', csv: sample } as const
  assert.equal(stale.jobs[1].stage, 'blocked')
  assert.throws(() => send(stale, repair, tomorrow), /Confirm/)
  assert.throws(
    () => send(stale, { ...repair, observed: true, csv: sample.replace('West', 'East') }, tomorrow),
    /different/,
  )
  const fresh = send(stale, { ...repair, observed: true }, tomorrow)
  assert.notEqual(fresh.jobs[1].source, stale.jobs[1].source)
  assert.equal(file(fresh, fresh.jobs[1].source).at, tomorrow)
})
