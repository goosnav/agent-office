// Run only on request. One signed-in plan probe and at most seven metered turns.
// Use a fresh venue and ticket number, no external contacts and no scripts from the employee.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { taskBundle } from '../src/browser/taskBundle'
import { validateSnapshot } from '../src/core/restore'
import { toolLimit } from '../src/core/task'
import { latestTaskFiles } from '../src/core/taskFiles'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'office-live-files-'))
const company = randomUUID()
const session = randomUUID()
const desk = join(home, 'company-001', 'desks', 'E-101')
let store = new Store(home)
let runner = new Scheduler(store)
async function send(command: Command) {
  const input = { company, request: randomUUID(), expected: store.list()[0]?.revision ?? 0, command }
  const grant = await sources.prepare(session, input)
  store.apply(input)
  grant?.()
}
function reopen() {
  runner.shutdown()
  store.close()
  store = new Store(home)
  runner = new Scheduler(store)
}
let probeIn = 0, probeOut = 0
try {
  const probe = await sources.test(session, { source: 'codex', model: 'gpt-6.1-terra' })
  const model = probe.model
  probeIn = probe.inputTokens
  probeOut = probe.outputTokens
  const venue = 'Harbor ' + randomInt(100, 999)
  const ticket = 'BOX-' + randomInt(10000, 99999)
  await send({
    type: 'create', name: 'Rehearsal', owner: 'John', positions: 16, zone: 'UTC', model,
    people: [{
      name: 'Andre', roles: ['Front desk coordinator'], personality: 'Concise and warm.',
      charter: 'Keep guest instructions consistent with the admissions register.',
      color: '#415889', model,
    }],
  })
  writeFileSync(join(desk, 'context.md'), `Sam Ortiz is attending at ${venue}. His ticket code is ${ticket}.`)
  await send({
    type: 'task', owner: 'E-101',
    brief: 'Please deliver two separate files for Sam Ortiz. Save a short welcome note in welcome.txt with his venue and exact ticket code, and a valid JSON object in ticket.json with string fields "venue" and "code" for the admissions system. Use the desk details. Do not contact anyone.',
  })
  await send({ type: 'play' })
  let restarted = false
  for (let i = 0; i <= toolLimit; i++) {
    const before = store.get(company)
    if (before.jobs[0].stage !== 'prepare') break
    await runner.tick()
    const c = store.get(company)
    console.log(c.jobs[0].stage, c.jobs[0].reason, c.turns.at(-1)?.input, c.turns.at(-1)?.output)
    assert.equal(c.turns.length, before.turns.length + 1, 'No new generation. Inspect provider readiness.')
    if (!restarted && c.files.some((f) => f.taskFile)) {
      // Rebuild from the recorded state without a browser or an open provider session.
      reopen()
      restarted = true
    }
  }
  reopen()
  const c = validateSnapshot(store.get(company))
  const j = c.jobs[0]
  assert(restarted && j.stage === 'complete')
  assert(c.turns.every((t) => t.status === 'verified' && t.model === model && t.input && t.output))
  const archive = unzipSync(new Uint8Array(await taskBundle(c, j).arrayBuffer()))
  assert.deepEqual(Object.keys(archive).sort(), ['ticket.json', 'welcome.txt'])
  for (const f of latestTaskFiles(c, j)) {
    assert(f.taskFile)
    const bytes = readFileSync(join(desk, 'files', f.id + '-' + f.name))
    assert.equal(bytes.toString('utf8'), f.body)
    assert(bytes.equals(archive[f.taskFile]))
  }
  const note = new TextDecoder().decode(archive['welcome.txt'])
  assert(note.includes(venue) && note.includes(ticket) && note.includes('Sam'))
  const json = JSON.parse(new TextDecoder().decode(archive['ticket.json']))
  assert(json.venue === venue && json.code === ticket)
  console.log('PASS two matching files with fresh data, restart between turns, exact desk and ZIP bytes')
} finally {
  const turns = store.list().length ? store.get(company).turns : []
  const input = turns.reduce((total,t) => total + (t.input ?? 0), probeIn)
  const output = turns.reduce((total,t) => total + (t.output ?? 0), probeOut)
  console.log({ probeIn, probeOut, input, output, unknown: turns.filter(t=>t.input===undefined).length })
  runner.shutdown()
  store.close()
  rmSync(home, { recursive: true, force: true })
}
