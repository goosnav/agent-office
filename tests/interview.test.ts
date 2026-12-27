import assert from 'node:assert/strict'
import test from 'node:test'
import { changeGuide, interviewBrief, leadership, readInterview, teamGuide } from '../src/core/interview'

const body = 'The handoff was clear. I need practice with the new scanner.'
const raw = (fields: Record<string, unknown>) => JSON.stringify({ body, ...fields })
test('Direction and support depend on readiness for this task only', () => {
  for (const [ability, willingness, name, direction, support] of [
    ['learning', 'unwilling', 'Telling', 'High', 'Low'],
    ['learning', 'unsure', 'Telling', 'High', 'Low'],
    ['learning', 'willing', 'Selling', 'High', 'High'],
    ['able', 'unsure', 'Participating', 'Low', 'High'],
    ['able', 'unwilling', 'Participating', 'Low', 'High'],
    ['able', 'willing', 'Delegating', 'Low', 'Low'],
  ]) {
    const a = readInterview(raw({ ability, willingness, task: 'negative', relationships: 'positive' }))
    const option = leadership(a)
    assert.deepEqual([option?.name, option?.structure, option?.support], [name, direction, support])
    assert.equal(a.task, 'negative')
    assert.equal(a.relationships, 'positive')
    assert.equal(a.body, body)
  }
})
test('An incomplete or unfamiliar category does not force a label or lose the account', () => {
  for (const fields of [
    {},
    { ability: 'able' },
    { willingness: 'willing' },
    { ability: 'new category', willingness: 'unsure' },
  ]) {
    const answer = readInterview(raw({ ...fields, task: 'mixed', relationships: 38, action: 'escalate' }))
    assert.equal(answer.body, body)
    assert.equal(answer.task, 'mixed')
    assert.equal(answer.relationships, 'unknown')
    assert.equal(leadership(answer), undefined)
    assert(!('action' in answer))
    assert(!interviewBrief(raw(fields)).includes('approach'))
  }
  for (const invalid of [
    'null',
    '{}',
    '{"body":"  "}',
    'this is not JSON',
    raw({ body: '\u0000bad' }),
    raw({ body: 'a'.repeat(2001) }),
  ]) {
    assert.throws(() => readInterview(invalid))
  }
})
test('Separate the subject, behavior, expression and impact of disagreement', () => {
  for (const conflict of ['task', 'process', 'relationship', 'none', 'unknown', 'outdated value']) {
    const source = raw({
      conflict,
      approach: 'constructive',
      expression: 'passive',
      impact: 'negative',
      team: 'forming',
      change: 'knowledge',
    })
    const a = readInterview(source)
    const hasConflict = ['task', 'process', 'relationship'].includes(conflict)
    assert.deepEqual(
      [a.approach, a.expression, a.impact],
      hasConflict ? ['constructive', 'passive', 'negative'] : ['unknown', 'unknown', 'unknown'],
    )
    assert.equal(interviewBrief(source).includes('conflict'), hasConflict)
    assert.match(interviewBrief(source), /forming.*knowledge/)
    assert(teamGuide[a.team] && changeGuide[a.change])
  }
  const a = readInterview(
    raw({ conflict: 'process', approach: 'destructive', expression: 'active', impact: 'mixed' }),
  )
  assert.deepEqual([a.approach, a.expression, a.impact], ['destructive', 'active', 'mixed'])
  assert.equal(teamGuide[a.team], '')
  assert.equal(changeGuide[a.change], '')
})
