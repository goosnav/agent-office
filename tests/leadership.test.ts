import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { rankOf } from '../src/core/ranks'
import { analysts, ceo, directory, human, person, roster } from '../src/core/team'
import { type Command, EnvelopeSchema } from '../src/core/types'
import { Store } from '../src/runner/store'

test('T25/T26 · a full office transfers CEO by ID and the owner can recover after restart', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ao-leadership-'))
  const company = randomUUID()
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  const request = (expected: number, command: Command) =>
    EnvelopeSchema.parse({ company, expected, command, request: randomUUID() })
  store.apply(request(0, { type: 'create', name: 'Depot', owner: 'Adam', positions: 16, zone: 'UTC' }))
  const profile = (name: string, ...roles: string[]) => ({ ...analysts[0], name, roles })
  store.apply(request(1, { type: 'edit', id: 'E-01', ...profile('Adam', 'CEO', 'Designer') }))
  const roles = ['Dispatch manager', ...Array.from({ length: 11 }, (_, i) => `Route ${i + 1} lead`)]
  const people = [
    profile('Robert', ...roles),
    profile('Robert', 'Sales manager'),
    ...Array.from({ length: 12 }, (_, i) => profile(`James ${i + 1}`, 'Clerk')),
    profile('Paul', 'Reception'),
    profile('Owen', 'Office manager'),
  ]
  const hire = request(2, { type: 'hire', people })
  const full = store.apply(hire).snapshot
  assert.equal(
    new Set(
      roster(full)
        .filter((e) => e.kind === 'ai')
        .map((e) => e.station),
    ).size,
    16,
  )
  assert.deepEqual(
    directory(full, 'Robert').map((e) => e.id),
    ['E-101', 'E-102'],
  )
  assert.deepEqual(directory(full, 'Sales manager'), [person(full, 'E-102')])
  assert.deepEqual(directory(full, 'E-101'), [person(full, 'E-101')])

  const handoff = request(3, { type: 'transfer', id: 'E-102', swap: true })
  const rival = request(3, { type: 'transfer', id: 'E-101', swap: true })
  const led = store.apply(handoff).snapshot
  assert.throws(() => store.apply(rival), /Another view/)
  assert.throws(() => store.apply(hire), /cannot be replayed/)
  assert.equal(store.get(company).revision, 4)
  assert.equal(ceo(led).id, 'E-102')
  assert.equal(rankOf(led, 'E-102'), 'executive')
  assert.deepEqual(ceo(led).roles, ['CEO', 'Sales manager'])
  assert.deepEqual(human(led).roles, ['Designer'])
  assert.equal(human(led).station, 'visitor')
  assert.equal(ceo(led).station, person(full, 'E-102').station)
  assert.deepEqual(person(led, 'E-101'), person(full, 'E-101'))

  store.apply(request(4, { type: 'pause', id: 'E-102', value: true }))
  store.close()
  store = new Store(root)
  const retry = store.apply(handoff)
  assert(retry.replay)
  assert.equal(retry.receipt.revision, 4)
  assert.equal(retry.snapshot.revision, 5)
  assert.equal(rankOf(retry.snapshot, 'E-102'), 'executive')
  assert.deepEqual(
    directory(retry.snapshot, 'Robert').map((e) => e.paused),
    [false, true],
  )
  const recovered = store.apply(request(5, { type: 'transfer', id: 'E-01', swap: true })).snapshot
  assert.equal(ceo(recovered), human(recovered))
  assert.deepEqual(human(recovered).roles, ['CEO', 'Designer'])
  assert.deepEqual(person(recovered, 'E-102').roles, ['Sales manager'])
  assert.equal(rankOf(recovered, 'E-102'), 'specialist')
  assert.equal(recovered.events.at(-1)?.actor, 'E-01')
  assert.deepEqual(
    roster(recovered).map((e) => e.station),
    roster(full).map((e) => e.station),
  )

  await t.test('CEO can be added to twelve ordinary roles without losing them on restart or return', () => {
    store.apply(request(6, { type: 'transfer', id: 'E-101', swap: false }))
    store.close()
    store = new Store(root)
    const reopened = store.get(company)
    assert.equal(rankOf(reopened, 'E-102'), 'specialist')
    assert.equal(ceo(reopened).id, 'E-101')
    assert.deepEqual(ceo(reopened).roles, ['CEO', ...roles])
    assert.equal(ceo(reopened).station, person(full, 'E-101').station)
    const returned = store.apply(request(7, { type: 'transfer', id: 'E-01', swap: false })).snapshot
    assert.deepEqual(person(returned, 'E-101').roles, roles)
    assert.equal(ceo(returned), human(returned))
    assert.deepEqual(human(returned).roles, ['CEO', 'Designer'])
  })
})
