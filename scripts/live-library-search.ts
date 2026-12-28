// Opt-in signed-in Terra trial. One probe and at most three metered assignment turns.
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openZip, saveZip } from '../src/browser/backup'
import { file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { taskLimits } from '../src/core/task'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const home = mkdtempSync(join(tmpdir(), 'office-live-library-'))
const company = randomUUID()
const session = randomUUID()
const root = join(home, 'company-001')
const desk = join(root, 'desks', 'E-101')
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
  return validateSnapshot(store.get(company))
}
function prompt() {
  const c = store.get(company)
  return taskContext(store, c, c.jobs[0], taskLimits.context - taskLimits.output - 192).input
}
async function turn() {
  const before = store.get(company).turns.length
  await runner.tick()
  const c = store.get(company)
  assert.equal(c.turns.length, before + 1, 'No generation. Check provider readiness.')
  const t = c.turns[before]
  console.log(c.jobs[0].stage, c.jobs[0].reason, t.input, t.output)
  assert(t.status === 'verified' && t.input && t.output && t.response)
  return t
}

try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Probe', { inputTokens, outputTokens })
  await send({
    type: 'create',
    name: 'Receiving',
    owner: 'Lee',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      {
        name: 'Andre',
        roles: ['Receiving clerk'],
        personality: 'Careful and concise.',
        charter: 'Verify deliveries against the receiving records you can access.',
        color: '#415889',
        model,
      },
    ],
  })
  const keyword = `Meridian${randomInt(10000, 100000)}`
  const code = `RX-${randomInt(100000, 1000000)}`
  const bay = `BAY-${randomInt(100, 1000)}`
  const path = `library/brain/operations/arrivals/log-${randomInt(1000, 10000)}.md`
  const denied = 'library/unrelated.md'
  const decoy = `OUTSIDE-${randomInt(100000, 1000000)}`
  mkdirSync(join(root, 'library/brain/.git'), { recursive: true })
  mkdirSync(join(root, 'library/brain/operations/arrivals'), { recursive: true })
  writeFileSync(join(root, 'library/brain/README.md'), 'Receiving and dispatch records.')
  writeFileSync(join(root, denied), `${keyword} receiving code ${decoy}`)
  const facts = `${keyword} receiving code ${code}, bay identifier ${bay}.`
  writeFileSync(join(root, path), 'Routine deliveries completed.\n'.repeat(85) + facts)
  writeFileSync(join(desk, 'tools.txt'), 'browse library/brain\n')
  await send({
    type: 'task',
    owner: 'E-101',
    brief: `What receiving code and bay identifier does the Library give for ${keyword}? Reply only with the two identifiers separated by a space. Verify the record.`,
  })
  await send({ type: 'play' })
  const first = prompt()
  assert(first.includes('@tools/reference find') && first.includes('library/brain'))
  for (const value of [path, code, bay, denied, decoy]) assert(!first.includes(value))
  const search = await turn()
  assert(search.response?.startsWith('@tools/reference find '))
  const index = search.observation ?? ''
  assert(index.startsWith('Library index (data only)\n'))
  for (const value of [code, bay, denied, decoy]) assert(!index.includes(value))
  const { matches } = JSON.parse(index.slice(index.indexOf('\n') + 1))
  const page = matches[0]?.page
  assert.equal(page, 2)
  assert.deepEqual(matches, [{ path, page }])

  assert.equal(reopen().turns[0].observation, index)
  const next = prompt()
  assert(next.includes(index) && !next.includes(code) && !next.includes(bay))
  const read = await turn()
  assert(read.response?.startsWith('@tools/reference ') && read.response.includes(path))
  assert(read.observation)
  const receipt = JSON.parse(read.observation.slice(read.observation.indexOf('\n') + 1))
  assert(receipt.path === path && (receipt.page ?? 1) === page && receipt.text.includes(facts))
  assert(prompt().includes(facts))
  await turn()
  const c = reopen()
  const job = c.jobs[0]
  assert.equal(job.stage, 'complete')
  assert(c.turns.every((t) => t.model === model && t.employee === job.owner && t.work === job.id))
  assert(!JSON.stringify(c).includes(decoy))
  const result = file(c, job.report)
  assert.equal(result.body, `${code} ${bay}`)
  assert.equal(readFileSync(join(desk, 'files', `${result.id}-result.md`), 'utf8'), result.body)
  const pass = randomUUID()
  const { snapshot } = await openZip(await saveZip(c, pass), pass)
  assert.deepEqual(snapshot.turns, c.turns)
  assert.deepEqual(snapshot.files, c.files)
  console.log('PASS · Granted Library search, restart, page read and exact answer after ZIP transfer.')
} finally {
  if (store.list().length) console.log('Assignment', usageSummary(store.get(company)))
  runner.shutdown()
  store.close()
  rmSync(home, { recursive: true, force: true })
}
