// Opt-in local trial. No production company, external communications or purchases.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { usageSummary } from '../src/core/usage'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'
import { file } from '../src/core/records'

const home = mkdtempSync(join(tmpdir(), 'office-read-'))
const company = randomUUID(),
  session = randomUUID()
let store = new Store(home)
async function send(command: Command) {
  const envelope = { company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 }
  const grant = await sources.prepare(session, envelope)
  store.apply(envelope)
  grant?.()
}
async function run() {
  const scheduler = new Scheduler(store)
  try {
    await scheduler.tick()
  } finally {
    scheduler.shutdown()
  }
  store.close()
  store = new Store(home)
  return validateSnapshot(store.get(company))
}
const lead = 'E-101'
const step = async () => {
  const count = store.get(company).turns.length
  assert(count < 17, 'Company read trial reached its turn limit')
  const c = await run()
  assert.equal(c.turns.length, count + 1, 'No new turn')
  const t = c.turns.at(-1)
  assert(t)
  console.log(t.work, t.employee, t.input, t.output, t.observation ? t.response?.split(' ')[0] : t.status)
  if (t.status === 'failed') console.log(c.jobs.at(-1)?.reason)
  return c
}
const ask = async (body: string) => {
  await send({ type: 'ask', recipient: lead, body })
  const id = store.get(company).memos.at(-1)?.id
  assert(id)
  let c = await step()
  while (c.memos.find((m) => m.id === id)?.state === 'waiting') c = await step()
  const reply = c.memos.find((m) => m.replyTo === id)
  assert(reply, c.memos.find((m) => m.id === id)?.state)
  return { body: reply.body, turns: c.turns.filter((t) => t.work === id) }
}
try {
  const { model, inputTokens, outputTokens } = await sources.test(session, {
    source: 'codex',
    model: 'gpt-6.1-terra',
  })
  console.log('Plan probe', inputTokens, outputTokens)
  const employee = (name: string, job: string) => ({
    ...analysts[0],
    name,
    roles: [job],
    model,
    personality: 'Direct and concise.',
    charter: 'Improve reliability and customer experience at our service desk. Work internally.',
  })
  await send({
    type: 'create',
    positions: 16,
    owner: 'Alex',
    name: 'Support Studio',
    model,
    zone: 'UTC',
    people: [
      { ...employee('Ben', 'Service manager'), rank: 'manager', staffing: true },
      { ...employee('Sam', 'Customer communications writer'), rank: 'specialist' },
      { ...employee('Eric', 'Process analyst'), rank: 'specialist' },
    ],
  })
  for (const id of ['E-102', 'E-103']) await send({ type: 'supervision', id, manager: lead, staffing: false })
  await send({ type: 'play' })
  if (process.env.AO_TRIAL_SHOPIFY === '1') {
    await send({ type: 'shopify', id: lead, enabled: true })
    const shop = await ask(
      'What is the exact shop name on our connected Shopify store? Check the live integration. Read only the shop name. Do not retrieve any other data.',
    )
    const receipt = shop.turns.find((t) => t.response?.trim() === '@tools/shopify shop')
    assert(
      receipt?.observation?.includes('Goosnav') && /goosnav/i.test(shop.body),
      'Expected verified Shopify name in the tool result and answer.',
    )
    await send({ type: 'shopify', id: lead, enabled: false })
    console.log('PASS · Connected Shopify store name read and confirmed in chat.')
  }
  const repo = join(home, 'company-001', 'library', 'Goosnav-brain')
  mkdirSync(join(repo, '.git'), { recursive: true })
  const marker = randomUUID().slice(0, 8)
  writeFileSync(join(repo, 'README.md'), `Intake audit reference: ${marker}`)
  if (process.env.AO_TRIAL_TASK_ONLY !== '1') {
    const desk = await ask(
      'Read Goosnav-brain from our Library and tell me the exact intake audit reference.',
    )
    assert(
      desk.turns.some((t) => t.response?.startsWith('@tools/files ') && t.observation?.includes(marker)) &&
        desk.body.includes(marker),
      'Missing verified Library read or answer.',
    )
    console.log('PASS · Manager found a new private repo and read its unique reference from chat.')
  }
  const code = randomUUID().slice(0, 8)
  writeFileSync(
    join(repo, 'README.md'),
    '# Customer service audit ' +
      code +
      '\nOf 60 service requests last month, 18 were duplicates. No confirmation goes out after intake. Two priorities: establish a measurable duplicate prevention process and improve the wording of the customer acknowledgement. We need internal proposals only. No external contact.',
  )
  await send({
    type: 'task',
    owner: lead,
    brief: 'Read Goosnav-brain and give your thoughts then assign tasks to subordinates',
  })
  let c = await step()
  while (c.jobs[0].stage === 'prepare') c = await step()
  const parent = c.jobs[0]
  assert.equal(parent.stage, 'complete', parent.reason)
  const report = file(c, parent.report).body
  console.log('Manager result', report.slice(0, 650))
  assert(
    c.turns.some(
      (t) => t.work === parent.id && t.response?.startsWith('@tools/files ') && t.observation?.includes(code),
    ),
  )
  assert.match(report, /duplicate|acknowledg|confirmation/i)
  const assigned = c.jobs.filter((j) => j.origin?.work === parent.id && j.origin.by === lead)
  assert.deepEqual(assigned.map((j) => j.owner).sort(), ['E-102', 'E-103'])
  while (c.jobs.some((j) => j.stage === 'prepare')) c = await step()
  for (const j of c.jobs) {
    assert.equal(j.stage, 'complete', j.reason)
    assert(file(c, j.report).body.length > 30)
    console.log(j.id, j.owner, j.stage)
  }
  assert.equal(usageSummary(c).missing, 0)
  console.log(
    'PASS · Verified new Library evidence and two completed subordinate assignments across restarts.',
  )
} finally {
  if (store.list().length) console.log('Usage', usageSummary(store.get(company)))
  store.close()
  rmSync(home, { force: true, recursive: true })
}
