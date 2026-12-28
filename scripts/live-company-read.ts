// Opt-in local trial. No production company, external communications or purchases.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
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
const nativeTrial = process.env.AO_TRIAL_NATIVE === '1'
const handoffTrial = process.env.AO_TRIAL_HANDOFF === '1'
const step = async () => {
  const count = store.get(company).turns.length
  assert(count < (nativeTrial ? 1 : handoffTrial ? 7 : 17), 'Company read trial reached its turn limit')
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
      { ...employee('Ben', 'Service manager'), rank: nativeTrial ? 'executive' : 'manager', staffing: true },
      { ...employee('Sam', 'Customer communications writer'), rank: 'specialist' },
      { ...employee('Eric', 'Process analyst'), rank: 'specialist' },
    ],
  })
  for (const id of ['E-102', 'E-103']) await send({ type: 'supervision', id, manager: lead, staffing: false })
  await send({ type: 'play' })
  if (nativeTrial) await checkNative()
  else if (handoffTrial) await checkHandoff()
  else await checkCompany()
} finally {
  if (store.list().length) console.log('Usage', usageSummary(store.get(company)))
  store.close()
  rmSync(home, { force: true, recursive: true })
}

async function checkHandoff() {
  const code = randomUUID().slice(0, 12)
  const source = join(home, 'company-001', 'library', 'Intake.md')
  writeFileSync(
    source,
    `Incoming service request. Confirmation reference ${code}. The customer wants a receipt by Friday.`,
  )
  const manager = await ask(
    'Please delegate the intake verification to Eric, our process analyst. He should read library/Intake.md and file a short internal verification note as verification.md including the exact confirmation reference and deadline. Ask him to confirm filing without repeating the reference in chat. Please leave the verification itself to Eric.',
  )
  let c = store.get(company)
  assert.equal(c.jobs.length, 1, manager.body)
  assert.equal(c.jobs[0].owner, 'E-103')
  assert.equal(c.jobs[0].origin?.by, lead)
  while (c.jobs[0].stage === 'prepare') c = await step()
  const j = c.jobs[0]
  assert.equal(j.stage, 'complete', j.reason)
  const proof = c.files.find(
    (f) => f.taskFile === 'verification.md' && f.work === j.id && f.author === j.owner,
  )
  assert(proof && proof.body.includes(code), 'Missing verification note')
  assert(
    c.turns.some(
      (t) =>
        t.employee === j.owner && (t.workspaceActivity === 'library' || (t.response?.startsWith('@tools/files ') && t.observation?.includes(code))),
    ),
  )
  writeFileSync(source, 'Replaced since the verification.')
  writeFileSync(
    join(home, 'company-001', 'desks', j.owner, 'files', proof.id + '-' + proof.name),
    'Desk copy modified.',
  )
  const review = await ask(
    `What confirmation reference did Eric file in verification.md on ${j.id}? Check the original work record, including the filed attachment, before answering. The Library and desk copies have since changed. Include the filing ID and deadline. No new assignment.`,
  )
  assert(
    review.turns.some(
      (t) =>
        t.response?.startsWith('@tools/work ') &&
        t.observation?.includes(code) &&
        t.observation?.includes(proof.id) &&
        t.readReceipt,
    ),
    'No original delivery receipt',
  )
  assert(review.body.includes(code) && /Friday/i.test(review.body), review.body)
  c = validateSnapshot(store.get(company))
  assert.equal(c.jobs.length, 1)
  assert.equal(usageSummary(c).missing, 0)
  console.log(
    'PASS · A manager delegated in chat and verified a filed attachment across restarts after both working copies changed.',
  )
}

async function checkCompany() {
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
      desk.turns.some((t) => (t.workspaceActivity === 'library' || (t.response?.startsWith('@tools/files ') && t.observation?.includes(marker)))) &&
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
      (t) => t.work === parent.id && (t.workspaceActivity === 'library' || (t.response?.startsWith('@tools/files ') && t.observation?.includes(code))),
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
}

// Only the private file contains the random reference. The question gives
// neither that reference nor its path. A correct answer must survive reopen.
async function checkNative() {
  const root = join(home,'company-001')
  const folder = 'library/References/Company-notes-' + randomUUID().slice(0,6)
  const ref = randomUUID().slice(0,12)
  mkdirSync(join(root, folder), {recursive:true})
  writeFileSync(join(root,folder,'intro.md'), 'We restore marine clocks. Intake reference '+ref+'.')
  await send({type:'mail', recipient:lead, cc:[], subject:'Our business', body:'The current background is in '+folder+'/intro.md. Use it for our planning.',reply:false})
  const reply = await ask('I sent you an email. What business are we in? Check the actual file it points to, use the shell to save the intake reference to your desk files as intake.txt and include the reference in your reply. Keep it short.')
  console.log('Reply',reply.body.slice(0,300))
  const turn = reply.turns[0]
  assert(turn.nativeSteps && turn.nativeSteps > 0)
  assert.equal(turn.workspaceActivity,'library')
  assert(reply.body.includes(ref) && /clock/i.test(reply.body))
  assert(readFileSync(join(root,'desks',lead,'files','intake.txt'),'utf8').includes(ref))
  assert.equal(usageSummary(store.get(company)).missing,0)
  console.log('PASS · Executive used mail, opened the file and wrote a draft in one native turn.',turn.nativeSteps)
}
