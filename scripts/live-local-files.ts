// Opt-in Ollama regression. No external provider or fallback. At most four turns.
import { randomUUID, randomInt } from 'node:crypto'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { Store } from '../src/runner/store'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { taskBundle } from '../src/browser/taskBundle'
import type { Command } from '../src/core/types'
import { unzipSync } from 'fflate'
const root = mkdtempSync(join(tmpdir(), 'agent-office-save-local-'))
const store = new Store(root)
const scheduler = new Scheduler(store)
const company = randomUUID()
const model = (await models()).find((m) =>
  m.model.startsWith((process.argv[2] || 'llama3.2:1b') + '@'),
)?.model
const send = (command: Command) =>
  store.apply({ company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 })
const hallway = 'Hall ' + randomInt(100, 900)
try {
  assert(model)
  send({
    type: 'create',
    name: 'Box Office',
    owner: 'Ben',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      {
        name: 'Luc',
        roles: ['Coordinator'],
        color: '#326856',
        personality: 'Brief and warm.',
        charter: 'Help guests with event details.',
        model,
      },
    ],
  })
  send({
    type: 'task',
    owner: 'E-101',
    brief: 'Save a file named arrival.txt with a one-sentence welcome for Dylan at ' + hallway + '.',
  })
  send({ type: 'play' })
  for (let i = 0; i < 4 && store.get(company).jobs[0].stage === 'prepare'; i++) {
    await scheduler.tick()
    const c = store.get(company),
      t = c.turns.at(-1)
    console.log(
      JSON.stringify({
        in: t?.input,
        out: t?.output,
        status: t?.status,
        text: t?.response?.slice(0, 170),
        reason: c.jobs[0].reason,
      }),
    )
  }
  const c = store.get(company)
  assert.equal(c.jobs[0].stage, 'complete')
  const b = unzipSync(new Uint8Array(await taskBundle(c, c.jobs[0]).arrayBuffer()))
  assert.deepEqual(Object.keys(b), ['arrival.txt'])
  const note = new TextDecoder().decode(b['arrival.txt'])
  assert(note.includes(hallway) && note.includes('Dylan'))
  assert(c.turns.every((t) => t.status === 'verified' && t.model === model && t.input && t.output))
  console.log('PASS named Ollama file from direct assignment.')
} finally {
  scheduler.shutdown()
  store.close()
  rmSync(root, { recursive: true, force: true })
}
