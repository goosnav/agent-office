import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { commit } from '../src/core/company'
import { seats } from '../src/core/seats'
import { analysts, directory } from '../src/core/team'
import { directoryPage } from '../src/runner/directory'

test('Directory pages include each colleague once even for a full office with identical multilingual names', () => {
  const c = commit(
    undefined,
    randomUUID(),
    {
      type: 'create',
      positions: 64,
      name: 'Studio',
      owner: 'John',
      zone: 'UTC',
      people: seats(64).map(({ id }) => ({
        ...analysts[0],
        station: id,
        name: '文'.repeat(90),
        roles: ['Event coordinator', 'Event manager'],
        charter: 'No personal data in results.',
      })),
    },
    Date.now(),
    randomUUID(),
  )
  const ids: string[] = []
  let pages = 1
  for (let i = 1; i <= pages; i++) {
    const answer = directoryPage(c, 'E-101', `#${i} manager`)
    assert(answer.isWellFormed() && Buffer.byteLength(answer) <= 1900)
    const result = JSON.parse(answer)
    assert.equal(result.page, i)
    assert.equal(result.matches, 64)
    assert(result.rows.length > 0)
    pages = result.pages
    for (const row of result.rows) {
      assert(!row.name.includes('�'))
      assert.equal(row.status, row.id === 'E-101' ? 'self' : 'no connected model')
      assert.equal(row.role, 'Event manager')
      ids.push(row.id)
    }
  }
  assert(pages > 1)
  assert.deepEqual(
    ids,
    directory(c, 'manager').map((p) => p.id),
  )
  assert.equal(JSON.parse(directoryPage(c, 'E-101', '#99 manager')).reason, 'No such page.')
  c.employees[1].archived = true
  c.employees[2].id = 'E-1010'
  assert.equal(directory(c, 'E-101').length, 0)
})
