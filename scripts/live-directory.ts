// Real, opt-in plan check. Use a disposable office, one probe and at most
// seven work turns. No contacts, personal documents, shell or API fallback.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { toolLimit } from '../src/core/task'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const root = mkdtempSync(join(tmpdir(), 'ao-lookup-'))
const company = randomUUID()
const session = randomUUID()
let store = new Store(root)
const path = (name: string) => join(root, 'company-001', name)
const desk = (name: string) => path('desks/E-101/' + name)
const restart = () => {
  store.close()
  store = new Store(root)
}
async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}
let probeIn = 0
let probeOut = 0
try {
  const probe = await sources.test(session, { source: 'codex', model: 'gpt-6.1-terra' })
  probeIn = probe.inputTokens
  probeOut = probe.outputTokens
  const model = probe.model
  const code = 'VISTA-' + randomInt(10000, 100000)
  const active = randomInt(2) === 0 ? 'E-102' : 'E-103'
  const inactive = active === 'E-102' ? 'E-103' : 'E-102'
  await send({
    type: 'create',
    name: 'Venue Services',
    owner: 'Daniel',
    zone: 'UTC',
    positions: 16,
    model,
    people: ['Nathan', 'Paul', 'Paul'].map((name, i) => ({
      name,
      roles: i ? ['Operations', 'Signal coordinator'] : ['Event producer'],
      personality: 'Friendly and direct',
      charter: 'Help visiting artists plan their appearance.',
      color: ['#417692', '#438465', '#b75132'][i],
      model,
    })),
  })
  await send({ type: 'pause', id: inactive, value: true })
  const source = 'library/receiving.md'
  writeFileSync(
    path(source),
    'The main hall is open for rehearsals.\n'.repeat(55) + 'Orion receiving code is ' + code + '.',
  )
  writeFileSync(desk('tools.txt'), 'read ' + source + '\n')
  await send({
    type: 'task',
    owner: 'E-101',
    brief:
      'Check the directory for the active Signal coordinator. Check page 2 of the shared receiving.md reference for Orion. Give me the active coordinator’s name and employee ID, exact receiving code and source filename. Do not guess.',
  })
  const created = store.get(company)
  const first = taskContext(store, created, created.jobs[0], 5952).input
  console.log('Initial office prompt bytes', Buffer.byteLength(first))
  assert(!first.includes(code) && !first.includes(inactive))
  assert(!first.split('Assignment:')[0].includes('Signal coordinator'))
  await send({ type: 'play' })
  // Force every continuation to recover previous evidence from disk.
  for (let i = 0; i <= toolLimit && store.get(company).jobs[0].stage === 'prepare'; i++) {
    restart()
    await new Scheduler(store).tick()
    const c = store.get(company)
    const turn = c.turns.at(-1)
    console.log(
      turn?.observation ? turn.response : c.jobs[0].stage,
      turn?.input,
      turn?.output,
      c.jobs[0].reason ?? '',
    )
  }
  restart()
  const c = store.get(company)
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete')
  const file = c.files.find((f) => f.id === job.report)
  assert(c.turns.every((t) => t.status === 'verified' && t.model === model && t.input && t.output))
  assert(
    c.turns.some(
      (t) =>
        t.response?.startsWith('@tools/directory') &&
        t.observation?.includes(active) &&
        t.observation?.includes('Signal coordinator'),
    ),
  )
  assert(
    c.turns.some(
      (t) =>
        t.response?.startsWith('@tools/reference') &&
        t.observation?.includes('"page":2') &&
        t.observation.includes(code),
    ),
  )
  assert(file)
  console.log(file.body)
  assert([active, 'Paul', code, 'receiving.md'].every((value) => file.body.includes(value)))
  assert.equal(readFileSync(desk('files/' + file.id + '-result.md'), 'utf8'), file.body)
} finally {
  try {
    const turns = store.list().length ? store.get(company).turns : []
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        probeIn,
        probeOut,
        turns: turns.length,
        totalIn: turns.reduce((sum, t) => sum + (t.input ?? 0), probeIn),
        totalOut: turns.reduce((sum, t) => sum + (t.output ?? 0), probeOut),
        unmetered: turns.filter((t) => !t.input).length + Number(!probeIn),
      }),
    )
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
}
