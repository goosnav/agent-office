import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { initialSteps, maximumSteps, planObservation, taskWindow } from '../src/core/adaptivePlan'
import { dispatchFields, dispatchPrompt } from '../src/core/management'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Store } from '../src/runner/store'

test('A long task with management enabled keeps all deliveries readable across restart and restore', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ao-long-review-'))
  const company = randomUUID()
  const model = `local@${'a'.repeat(64)}`
  let store = new Store(root)
  t.after(() => {
    store.close()
    rmSync(root, { recursive: true, force: true })
  })
  let at = Date.UTC(2026, 11, 28)
  const send = (command: Command) =>
    store.apply({ company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID() }, ++at)
  function turn(id: string, output: string, observation?: string) {
    const lease = randomUUID()
    store.step(company, { type: id === 'W-1' ? 'claim' : 'dispatch', id, lease }, ++at)
    return store.step(
      company,
      { type: 'finish', lease, inputTokens: 160, outputTokens: 30, output, observation },
      ++at,
    )
  }
  function reopen() {
    store.close()
    store = new Store(root)
    return validateSnapshot(store.get(company))
  }
  send({
    type: 'create',
    name: 'Field Services',
    owner: 'Adam',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((p) => ({ ...p, model })),
  })
  send({ type: 'management', manager: 'E-102', objective: 'Check the last site report.', enabled: true })
  send({ type: 'task', owner: 'E-101', brief: 'Write one report per site.' })
  const outputs: string[] = []
  for (let step = 1; step <= maximumSteps; step++) {
    if (step % initialSteps === 0 && step < maximumSteps) {
      const plan = `@tools/plan Completed ${outputs.length} sites. Continue with the next group.`
      turn('W-1', plan, planObservation(plan))
      continue
    }
    const name = `site-${step}-equipment-inspection-and-maintenance-notes.md`
    const result = turn('W-1', `@tools/save ${name}\n${'Row checked.\n'.repeat(90)}Bay ${step} clear.`)
    const saved = result.files.at(-1)
    assert.equal(saved?.taskFile, name)
    assert(saved)
    outputs.push(saved.id)
  }
  assert(outputs.length > initialSteps)
  const completed = turn('W-1', 'Site reports delivered.')
  assert.equal(taskWindow(completed.turns, 'W-1').remaining, 0)
  const [job] = completed.jobs
  assert.equal(job.stage, 'complete')
  const expected = [job.source, job.report, ...outputs]
  const pending = reopen()
  assert.deepEqual(pending.dispatches?.[0].evidence, expected)
  const fields = dispatchFields(pending, 'D-1')
  assert(fields && 'action' in fields && fields.action.enum.includes('inspect'))
  // Leave room in the worker's window for a full desk brief.
  const room = 5900
  const prompt = dispatchPrompt(pending, 'D-1', room)
  assert(Buffer.byteLength(prompt) <= room)
  assert.match(prompt, /Check the last site report\./)
  assert.match(prompt, /Site reports delivered\./)
  for (const id of outputs) {
    assert(fields.recipient.enum.includes(id))
    assert(prompt.includes(`"${id}"`))
    const output = pending.files.find((f) => f.id === id)
    assert(output?.taskFile && prompt.includes(output.taskFile))
  }
  turn('D-1', JSON.stringify({ action: 'inspect', recipient: outputs.at(-1), body: 'last' }))
  const opened = reopen()
  const reviewed = dispatchPrompt(opened, 'D-1', room)
  assert(reviewed.includes(`Bay ${maximumSteps} clear.`))
  assert(Buffer.byteLength(reviewed) <= room)
  const compact = dispatchPrompt(opened, 'D-1', 4050)
  assert(Buffer.byteLength(compact) <= 4050)
  assert.match(compact, /Check the last site report\./)
  assert(compact.includes(`Bay ${maximumSteps} clear.`))
  for (const id of outputs) assert(compact.includes(`"${id}"`))
  turn('D-1', JSON.stringify({ action: 'hold', recipient: '', body: 'Verified final site.' }))
  const snapshot = reopen()
  const copy = store.apply(
    { company: randomUUID(), command: { type: 'restore', snapshot }, request: randomUUID(), expected: 0 },
    ++at,
  ).snapshot
  assert.equal(copy.dispatches?.[0].state, 'complete')
  assert.deepEqual(validateSnapshot(copy).dispatches?.[0].evidence, expected)
})
