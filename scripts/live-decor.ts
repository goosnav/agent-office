// A single real Ollama reply, followed by a cold reopen and a no-cost reset.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultDecor, officeDecor } from '../src/core/decor'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'
import { plan } from '../src/views/spatialPlan'

const home = mkdtempSync(join(tmpdir(), 'office-decor-'))
const company = randomUUID()
const tag = process.env.AO_DECOR_MODEL || 'llama3:latest'
let store = new Store(home)
const send = (command: Command) => store.apply({
  company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID(),
})
try {
  const model = (await models()).find((m) => m.model.startsWith(tag + '@'))?.model
  assert(model, 'Install the chosen local Ollama model first.')
  send({
    type: 'create', owner: 'Alex', name: 'Flight engineering', positions: 16, zone: 'UTC', model,
    people: [{ ...analysts[0], model, roles: ['Office manager'], personality: 'Loves plants and tidy desks.' }],
  })
  send({
    type: 'ask', recipient: 'E-101',
    body: '@decor Give everyone walled cubicles for privacy and take down the prints. Choose the plants yourself.',
  })
  const runner = new Scheduler(store)
  runner.visit(company)
  await runner.tick()
  const c = store.get(company)
  const turn = c.turns[0]
  assert.equal(c.turns.length, 1)
  assert.equal(turn.status, 'verified', c.memos[0].failure)
  assert(turn.input && turn.output)
  const reply = c.memos.find((m) => m.replyTo === 'M-1')
  console.log(tag, turn.input, 'in', turn.output, 'out', reply?.body)
  assert(reply)
  const choice = officeDecor(c)
  assert.equal(choice.cubicles, 'walled')
  assert.equal(choice.prints, 'off')
  store.close()
  store = new Store(home)
  const saved = officeDecor(store.get(company))
  assert.deepEqual(saved, choice)
  const layout = plan(16, saved)
  assert.equal(layout.stations.filter((s) => s.partition === 'walled').length, 12)
  send({ type: 'memo', kind: 'board', body: '@decor default' })
  assert.deepEqual(officeDecor(store.get(company)), defaultDecor)
  assert.equal(store.get(company).turns.length, 1)
  console.log('PASS one live choice, all 12 cubicles, cold restart and Corkboard reset')
} finally {
  store.close()
  rmSync(home, { recursive: true, force: true })
}
