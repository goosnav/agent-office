// Isolated one-employee acceptance. One paid plan probe and up to four metered turns.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest } from '../src/core/records'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
const root = mkdtempSync(join(tmpdir(), 'agent-office-agency-'))
const company = randomUUID()
const session = randomUUID()
let store = new Store(root)
const desk = (name: string) => join(root, 'company-001', 'desks', 'E-101', name)
async function send(command: Command) {
  const input = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, input)
  store.apply(input)
  grant?.()
}
try {
  const probe = await sources.test(session, { source: 'codex', model: 'default' })
  const model = probe.model
  console.log('Signed-in Codex plan probe', probe.inputTokens, probe.outputTokens)
  const location = 'Juniper ' + randomInt(100, 999)
  const code = 'VESPER-' + randomInt(10000, 99999)
  await send({
    type: 'create',
    name: 'Independent Press',
    owner: 'Daniel',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      {
        name: 'Nathan',
        roles: ['Event producer'],
        personality: 'Direct and friendly',
        charter: 'Help visiting artists plan their appearance.',
        model,
        color: '#417692',
      },
    ],
  })
  writeFileSync(
    desk('job.md'),
    'The visiting artist is Sam. Name the venue in each artist welcome note. Use the approved guest-pass.js tool to look up the private check-in code for a first name.',
  )
  writeFileSync(desk('context.md'), 'For this event our venue is ' + location + '.')
  const script = `if (input.trim()!=="Sam") throw Error(); return "${code}"`
  writeFileSync(join(root, 'company-001', 'tools', 'guest-pass.js'), script)
  writeFileSync(desk('tools.txt'), digest(script) + ' guest-pass.js\n')
  await send({
    type: 'task',
    owner: 'E-101',
    brief:
      'Write our visiting artist a brief welcome note with the venue and their exact check-in code. Find their code using the approved tool. Do not send it.',
  })
  await send({ type: 'play' })
  // Cold open. No scheduler.visit and no GUI, so a successful run depends on Play.
  store.close()
  store = new Store(root)
  const runner = new Scheduler(store)
  for (let i = 0; i < 4 && store.get(company).jobs[0].stage === 'prepare'; i++) {
    await runner.tick()
    const c = store.get(company)
    console.log(c.jobs[0].stage, c.jobs[0].reason, c.turns.at(-1)?.input, c.turns.at(-1)?.output)
  }
  store.close()
  store = new Store(root)
  const c = store.get(company)
  const job = c.jobs[0]
  const f = c.files.find((f) => f.id === job.report)
  assert.equal(job.stage, 'complete')
  assert(
    c.turns.length >= 2 &&
      c.turns.every((t) => t.status === 'verified' && t.model === model && t.input && t.output),
  )
  assert(c.turns.some((t) => t.observation?.includes(code)))
  assert(f && f.body.includes(code) && f.body.includes(location) && f.body.includes('Sam'))
  assert.equal(readFileSync(desk('files/' + f.id + '-result.md'), 'utf8'), f.body)
  console.log(f.body, usageSummary(c))
} finally {
  store.close()
  rmSync(root, { recursive: true, force: true })
}
