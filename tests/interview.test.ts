import assert from 'node:assert/strict'
import test from 'node:test'
import { interviewBrief, interviewRequest, readInterview } from '../src/core/interview'

const body = 'The work was difficult, but I got a useful handoff.'
const report =
  'Task — I can handle the count alone.\nPeople — Julian and I disagreed on the process and found a duplicate.'
test('A personal account can change format without changing the employee harness', () => {
  for (const value of [
    report,
    'I am confident.',
    '• I need an example first.',
    'I would rather not discuss this.',
  ]) {
    const raw = JSON.stringify({ body, report: value, action: 'delegate', recipient: 'E-101' })
    assert.deepEqual(readInterview(raw), { body, report: value })
    assert(interviewBrief(raw).includes(value))
  }
  const prompt = interviewRequest('What made the shipment hard to check?')
  assert.match(prompt, /shipment/)
  assert.match(prompt, /task feelings and working relationships/)
  assert.match(prompt, /active or passive/)
  assert.match(prompt, /constructive or destructive/)
})
test('A reply survives missing or unfamiliar report formats, including historic records', () => {
  for (const value of [
    { body },
    { body, task: 'negative', ability: 'able' },
    { body, report: '' },
    { body, report: { extra: true } },
    { body, report: 'a'.repeat(2001) },
  ]) {
    const raw = JSON.stringify(value)
    assert.deepEqual(readInterview(raw), { body })
    assert.equal(interviewBrief(raw), body)
  }
  for (const invalid of [
    'null',
    '{}',
    '{"body":"  "}',
    'invalid',
    JSON.stringify({ body: '\u0000bad' }),
    JSON.stringify({ body: 'a'.repeat(2001) }),
  ])
    assert.throws(() => readInterview(invalid))
})
