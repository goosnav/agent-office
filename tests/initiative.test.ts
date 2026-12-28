import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { planObservation, recordedPlan } from '../src/core/adaptivePlan'
import { commit } from '../src/core/company'
import { dialogue, questionPrompt } from '../src/core/conversation'
import { handoff, initiativePrompt, originDigest, proposal } from '../src/core/initiative'
import type { Rank } from '../src/core/ranks'
import { digest, file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const model = `test@${'a'.repeat(64)}`
const writer = 'E-101'
const designer = 'E-102'
const create = (ranks: Rank[]): Extract<Command, { type: 'create' }> => ({
  type: 'create',
  name: 'Press',
  owner: 'Lee',
  zone: 'UTC',
  positions: 16,
  model,
  people: ranks.map((rank, i) => ({
    ...analysts[i % 2],
    rank,
    model,
    roles: [['Copywriter', 'Designer', 'Researcher', 'Printer', 'Editor'][i]],
  })),
})

function office(...ranks: Rank[]) {
  const id = randomUUID()
  let c = commit(
    undefined,
    id,
    create(ranks.length ? ranks : ['specialist', 'specialist']),
    1000,
    randomUUID(),
  )
  function send(command: Command | WorkerCommand) {
    c = commit(c, id, command, 1001 + c.revision, randomUUID())
    return c
  }
  function turn(work: string, output: string) {
    const lease = randomUUID()
    send({ type: work.startsWith('M-') ? 'answer' : 'claim', id: work, lease })
    send({ type: 'finish', lease, output, inputTokens: 70, outputTokens: 20 })
    c = validateSnapshot(JSON.parse(JSON.stringify(c)))
    return c
  }
  const chat = (answer: string, recipient = writer) => {
    const original = send({ type: 'ask', recipient, body: 'Please take care of the launch.' }).memos.at(-1)
    assert(original)
    return turn(original.id, answer)
  }
  return { send, turn, chat }
}

test('A chat queues a self-task, then a same-rank handoff with an exact receipt and quoted result', () => {
  const { chat, turn, send } = office()
  let c = chat('I will draft the copy.\n@task self Write the launch copy.')
  assert.equal(c.jobs.length, 1)
  assert.equal(c.turns[0].spawned, 'W-1')
  assert.equal(c.memos.at(-1)?.body, 'I will draft the copy.')
  assert.equal(c.jobs[0].origin?.work, 'M-1')
  assert.equal(c.jobs[0].owner, writer)
  assert.equal(file(c, c.jobs[0].source).author, writer)
  c = turn('W-1', 'Hello, spring.\n@task E-102 Lay out the spring ad.')
  const second = c.jobs[1]
  assert.equal(second.owner, designer)
  assert.equal(second.origin?.work, 'W-1')
  assert.equal(second.origin?.by, writer)
  assert.equal(second.origin?.lease, c.turns[1].lease)
  assert.equal(file(c, c.jobs[0].report).body, 'Hello, spring.')
  assert.match(handoff(c, second), /Hello, spring/)
  assert.throws(() => send({ type: 'finish', lease: c.turns[1].lease, output: 'duplicate' }))
  const moved = send({ type: 'reassign', id: second.id, owner: writer })
  assert.equal(handoff(validateSnapshot(moved), moved.jobs[1]), '')
})

test('Completed work can trigger one distinct research step per actor, never a loop through a prior participant', () => {
  const { send, turn } = office()
  let c = send({ type: 'task', owner: writer, brief: 'Check the sample.' })
  assert.match(initiativePrompt(c, writer, c.jobs[0]), /self/)
  c = turn('W-1', 'A row is missing.\n@task self Research why a row disappeared.')
  assert.equal(c.jobs[1].owner, writer)
  assert.match(handoff(c, c.jobs[1]), /row is missing/)
  assert.doesNotMatch(initiativePrompt(c, writer, c.jobs[1]), /@task self|use self/)
  c = turn('W-2', 'The source stopped early.\n@task self Investigate one more missing record.')
  assert.equal(c.jobs.length, 2)
  assert.match(c.turns.at(-1)?.taskIssue ?? '', /already queued/)
  assert.equal(c.jobs[1].stage, 'complete')
  const chain = office('specialist', 'specialist', 'specialist')
  chain.chat('OK.\n@task self Check the sample.')
  chain.turn('W-1', 'A gap.\n@task E-102 Verify the source.')
  c = chain.turn('W-2', 'Confirmed gap.\n@task E-103 Check the archive.')
  assert.doesNotMatch(initiativePrompt(c, 'E-103', c.jobs[2]), /E-101|E-102/)
  c = chain.turn('W-3', 'Found an older version.\n@task E-101 Interpret the correction.')
  assert.equal(c.jobs.length, 3)
  assert.match(c.turns.at(-1)?.taskIssue ?? '', /earlier participant/)
})

test('The four-assignment cap counts both a chat assignment and its owner’s separate research', () => {
  const { chat, turn } = office('specialist', 'specialist', 'specialist', 'specialist')
  chat('OK.\n@task self Prepare sales totals.')
  turn('W-1', 'Only March supplied.\n@task self Compare March and earlier records.')
  turn('W-2', 'No changes.\n@task E-102 Make a sales chart.')
  const c = turn('W-3', 'Chart made.\n@task E-103 Check the chart scale.')
  assert.equal(initiativePrompt(c, 'E-103', c.jobs[3]), '')
  const done = turn('W-4', 'Good.\n@task E-104 Plan a release.')
  assert.equal(done.jobs.length, 4)
  assert.match(done.turns.at(-1)?.taskIssue ?? '', /four-step/)
})

test('Managers delegate to reports. Specialists cannot assign upward or send work to unconnected desks.', () => {
  const { send, chat } = office('manager', 'specialist', 'specialist')
  send({ type: 'supervision', id: designer, manager: writer, staffing: false })
  const c = chat('I will take care of it.\n@task E-102 Design the deck.')
  assert.equal(c.jobs[0].owner, designer)
  const denied = chat('Thanks.\n@task E-101 Set next quarter goals.', designer)
  assert.match(denied.turns.at(-1)?.taskIssue ?? '', /same rank/)
  assert.equal(denied.jobs.length, 1)
  assert.match(chat('No.\n@task E-103 Take on artwork.').turns.at(-1)?.taskIssue ?? '', /supervise/)
  assert.match(chat('No.\n@task E-999 Take on artwork.').turns.at(-1)?.taskIssue ?? '', /connected model/)
})

test('Duplicate active work and equivalent ancestor briefs cannot spawn repeated work', () => {
  const { chat, turn } = office()
  chat('OK.\n@task self Check the order.')
  let c = chat('OK.\n@task self CHECK    the ORDER!')
  assert.equal(c.jobs.length, 1)
  assert.match(c.turns.at(-1)?.taskIssue ?? '', /already has/)
  c = turn('W-1', 'I checked.\n@task E-102 Check the ORDER')
  assert.equal(c.jobs.length, 1)
  assert.match(c.turns.at(-1)?.taskIssue ?? '', /already part/)
})

const bulletin = {
  type: 'mail',
  recipient: writer,
  cc: [designer],
  everyone: true,
  reply: false,
  assess: true,
  subject: 'Launch',
  body: 'Design only. Make a blue banner. No copy changes needed.',
} as const

test('Everyone can be assessed silently. Only the relevant recipient creates work, with its own background.', () => {
  const { send, turn } = office()
  send({ type: 'task', owner: designer, brief: 'Design the original ad.' })
  turn('W-1', 'Keep offer PIER22 in the design.')
  const mail = send({ ...bulletin, cc: [designer] })
  assert.deepEqual(
    mail.memos.map((m) => m.triage),
    [undefined, 'M-1', 'M-1'],
  )
  turn('M-2', 'PASS')
  const c = turn('M-3', '@task self Create a blue campaign banner.')
  assert.equal(c.jobs.length, 2)
  assert.equal(c.jobs[1].origin?.work, 'M-3')
  assert.equal(c.jobs[1].owner, designer)
  assert.equal(dialogue(c, designer).length, 0)
  assert.equal(c.memos.length, 3)
  const context = handoff(c, c.jobs[1])
  assert(context.includes(bulletin.body) && context.includes('PIER22'))
  const switched = structuredClone(c)
  const employee = switched.employees.find((p) => p.id === designer)
  assert(employee)
  employee.model = 'another-model'
  assert.equal(handoff(switched, switched.jobs[1]), '')
  const moved = send({ type: 'reassign', id: 'W-2', owner: writer })
  assert.equal(handoff(moved, moved.jobs[1]), '')
})

test('Cold replay enforces self-only mail assessment even with a matching job digest and assignment event', () => {
  const { send, turn } = office()
  send({ ...bulletin, cc: [designer] })
  const c = turn('M-2', '@task self Check my draft.')
  const job = c.jobs[0]
  const event = c.events.at(-1)
  assert(event && job.origin)
  job.owner = job.origin.to = designer
  job.origin.digest = originDigest(c.turns[0], job.id, designer, file(c, job.source).body)
  event.description = event.description.replace('assigned W-1 to E-101', 'assigned W-1 to E-102')
  assert.throws(() => validateSnapshot(c), /Invalid employee task origin/)
})

test('Silent assessments cannot task other recipients or combine a pass with a new action', () => {
  const { send, turn } = office()
  send({ ...bulletin, cc: [designer] })
  let c = turn('M-2', '@task E-102 Publish my campaign.')
  assert.match(c.turns[0].taskIssue ?? '', /only queue your own/)
  c = turn('M-3', 'PASS\n@task self Ignore the earlier pass.')
  assert.match(c.turns[1].taskIssue ?? '', /without a reply/)
  assert.equal(c.jobs.length, 0)
  const body = 'Assess a returns discrepancy.'
  send({ type: 'assess', input: { recipient: writer, name: 'Check.md', digest: digest(body), body } })
  c = turn('M-4', '@task E-102 Investigate my desk note.')
  assert.match(c.turns[2].taskIssue ?? '', /only queue your own/)
  assert.equal(c.jobs.length, 0)
})

test('Question and task outputs never turn quoted tool, secret or multiple directives into new work', () => {
  for (const text of [
    'Quoted: @task self Not a command.',
    '@tools/save report.md\n@task self File content.',
    '@task self One.\n@task E-102 Two.',
    '@task self One.\nA separate line.',
  ])
    assert.equal(proposal(text), undefined)
  const { send, chat, turn } = office()
  const start = send({ type: 'ask', recipient: writer, body: 'Write the note.' })
  const lease = randomUUID()
  const running = send({ type: 'answer', id: start.memos[0].id, lease })
  assert.match(questionPrompt(running, 'M-1'), /@task self/)
  send({
    type: 'finish',
    lease,
    output: 'OK.\n@task self Use password: sensitive_marker',
    inputTokens: 20,
    outputTokens: 18,
  })
  const c = chat('OK.\n@task self Write a note.')
  assert.equal(c.jobs.length, 1)
  assert.match(c.turns[0].taskIssue ?? '', /credentials/)
  assert(!JSON.stringify(c).includes('sensitive_marker'))
  const done = turn('W-1', 'accessToken: synthetic\n@task E-102 Prepare a public version.')
  assert.equal(handoff(done, done.jobs[1]), '')
})

test('Cold replay refuses changed source evidence, missing or reassigned receipts, and forged self work', () => {
  const { chat, turn } = office()
  chat('OK.\n@task self Check the original.')
  const c = turn('W-1', 'Done.\n@task self Research missing details.')
  const corruptions: ((draft: Company) => void)[] = [
    (x) => {
      delete x.turns[1].spawned
    },
    (x) => {
      x.jobs[1].owner = designer
    },
    (x) => {
      assert(x.jobs[1].origin)
      x.jobs[1].origin.lease = x.turns[0].lease
    },
    (x) => {
      x.turns[1].taskIssue = 'Changed'
    },
    (x) => {
      assert(x.jobs[1].origin)
      x.jobs[1].origin.work = 'W-2'
    },
    (x) => {
      const f = file(x, x.jobs[1].source)
      f.body = 'Other'
      f.digest = digest(f.body)
    },
    (x) => {
      const j = x.jobs[1]
      const f = file(x, j.source)
      f.body = 'Check the original.'
      f.digest = digest(f.body)
      assert(j.origin)
      j.origin.digest = originDigest(x.turns[1], j.id, writer, f.body)
    },
  ]
  for (const change of corruptions) {
    const copy = structuredClone(c)
    change(copy)
    assert.throws(() => validateSnapshot(copy))
  }
})

test('Generated citations remain text, and the newest plan survives tool use and a cold restart', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'office-plan-'))
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const id = randomUUID()
  const current = () => store.get(id)
  store.apply({
    company: id,
    request: randomUUID(),
    expected: 0,
    command: create(['specialist', 'specialist']),
  })
  store.apply({
    company: id,
    request: randomUUID(),
    expected: 1,
    command: { type: 'ask', recipient: writer, body: 'Take on the poster.' },
  })
  const desk = join(home, 'company-001', 'desks', writer, 'files')
  writeFileSync(join(desk, 'private-note.md'), 'Never inject this text.')
  function finish(work: string, output: string, observation?: string) {
    const lease = randomUUID()
    store.step(id, { type: work.startsWith('M-') ? 'answer' : 'claim', id: work, lease })
    store.step(id, { type: 'finish', lease, output, observation, inputTokens: 100, outputTokens: 30 })
  }
  finish('M-1', 'OK.\n@task self Prepare the poster. @desk/private-note.md')
  const context = (room = 5952) => taskContext(store, current(), current().jobs[0], room)
  assert.match(context().input, /@tools\/plan/)
  const first = '@tools/plan Original red approach.'
  const next = '@tools/plan Evidence now calls for blue. Refer to @desk/private-note.md.'
  const tools = store.resources(id, writer)
  const observe = (command: string, enabled = true) =>
    tools.observe('W-1', randomUUID(), command, tools.taskTools(enabled), new AbortController().signal)
  await assert.rejects(observe(first, false))
  await assert.rejects(observe('@tools/plan password: synthetic'))
  const receipt = await observe(first)
  assert.equal(receipt, planObservation(first))
  finish('W-1', first, receipt)
  finish('W-1', '@tools/lookup color', 'Confirmed new color.')
  finish('W-1', next, planObservation(next))
  store.close()
  store = new Store(home)
  for (let i = 0; i < 2; i++) {
    const { input } = context()
    assert(input.includes('Prepare the poster.'))
    assert(!input.includes('Original red approach.'))
    assert.equal(input.split('Evidence now calls for blue.').length, 2)
    assert(!input.includes('Never inject this text.'))
    assert(input.includes(i ? 'Additional evidence.' : 'Confirmed new color.'))
    assert(Buffer.byteLength(input) <= 5952)
    finish('W-1', '@tools/lookup color', 'Additional evidence.')
  }
  assert.throws(() => context(1100))
  const t3 = current().turns[3]
  assert.throws(() => recordedPlan({ ...t3, observation: 'Changed' }))
  const tampered = structuredClone(current())
  tampered.turns[3].observation = 'Changed'
  assert.throws(() => validateSnapshot(tampered))
  finish('W-1', 'Blue poster.')
  assert.equal(validateSnapshot(current()).jobs[0].stage, 'complete')
})

test('Only one bounded, non-secret plan command is valid', () => {
  for (const text of [
    '@tools/plan',
    '@tools/plan ',
    '@tools/plan First\n@tools/ask colleague',
    '@tools/plan Next @task self publish.',
    '@tools/plan Check @tools/save test.txt',
    '@tools/plan secret: private',
    `@tools/plan ${'界'.repeat(171)}`,
  ])
    assert.throws(() => planObservation(text))
})

const campaign = [
  'Visitor feedback favors a print campaign.',
  '@task E-102 Create the poster artwork.',
  '@task E-103 Estimate campaign reach.',
  '@task E-104 Choose the print size.',
].join('\n')

function campaignOffice(rank: 'manager' | 'executive' = 'manager') {
  const f = office(rank, 'specialist', 'specialist', 'operator', rank)
  for (const id of ['E-102', 'E-103', 'E-104'])
    f.send({ type: 'supervision', id, manager: writer, staffing: false })
  return f
}

for (const rank of ['manager', 'executive'] as const)
  test(`An owner assignment lets a ${rank} send each report a separate job with one verifiable origin`, () => {
    const f = campaignOffice(rank)
    const pending = f.send({
      type: 'task',
      owner: writer,
      brief: 'Choose a campaign format and delegate the needed work.',
    })
    const prompt = initiativePrompt(pending, writer, pending.jobs[0])
    assert.match(prompt, /Direct reports: E-102 Designer, E-103 Researcher, E-104 Printer/)
    assert(!prompt.includes('E-105'))
    const c = f.turn('W-1', campaign.replaceAll('\n', '\r\n'))
    assert.equal(c.jobs.length, 4)
    assert.equal(c.turns[0].spawned, 'W-2')
    assert.deepEqual(c.turns[0].additional, ['W-3', 'W-4'])
    assert.equal(c.turns[0].taskIssue, undefined)
    assert.equal(file(c, c.jobs[0].report).body, campaign.split('\n')[0])
    assert.equal(new Set(c.jobs.map((j) => j.occurrence)).size, 4)
    for (const [i, job] of c.jobs.slice(1).entries()) {
      assert.equal(job.owner, `E-${i + 102}`)
      assert.equal(job.origin?.work, 'W-1')
      assert.equal(job.origin?.lease, c.turns[0].lease)
      assert.equal(file(c, job.source).body, campaign.split('\n')[i + 1].slice(12))
      assert.equal(file(c, job.source).author, writer)
      assert.match(handoff(c, job), /print campaign/)
    }
    assert.throws(() => f.send({ type: 'finish', lease: c.turns[0].lease, output: 'Again.' }))
    f.turn('W-2', 'Poster complete.')
    f.turn('W-3', 'Reach is 500 visitors.')
    const done = f.turn('W-4', 'A3.')
    assert(done.jobs.every((j) => j.stage === 'complete'))
  })

test('No partial assignments, private briefs or extra source files if any recipient is ineligible', () => {
  for (const last of [
    'E-102 New request.',
    'E-105 Peer request.',
    'self My research.',
    'E-999 Absent.',
    'E-103 password: synthetic_marker',
  ]) {
    const f = campaignOffice()
    f.send({ type: 'task', owner: writer, brief: 'Lead the launch.' })
    const c = f.turn('W-1', `Verified.\n@task E-102 Design.\n@task ${last}`)
    assert.equal(c.jobs.length, 1, last)
    assert.equal(c.files.length, 2)
    assert.equal(file(c, c.jobs[0].report).body, 'Verified.')
    assert(c.turns[0].taskIssue)
    assert.equal(c.turns[0].spawned, undefined)
    assert.equal(c.turns[0].additional, undefined)
    assert(!JSON.stringify(c).includes('synthetic_marker'))
  }
  const f = campaignOffice()
  f.send({ type: 'pause', id: 'E-103', value: true })
  f.send({ type: 'task', owner: writer, brief: 'Lead the launch.' })
  assert.equal(f.turn('W-1', campaign).jobs.length, 1)
})

test('Tool chats, employee work, non-managers and quoted or mixed instructions cannot start assignment groups', () => {
  const f = campaignOffice()
  assert.equal(f.chat(`Local tool · example\n${campaign}`).jobs.length, 0)
  f.chat('I will check.\n@task self Check the campaign.')
  const blocked = f.turn('W-1', campaign)
  assert.equal(blocked.jobs.length, 1)
  assert.match(blocked.turns.at(-1)?.taskIssue ?? '', /owner assignments/)
  const ordinary = office('specialist', 'specialist', 'specialist', 'specialist')
  ordinary.send({ type: 'task', owner: writer, brief: 'Lead the launch.' })
  assert.equal(ordinary.turn('W-1', campaign).jobs.length, 1)
  assert.equal(proposal(`@tools/save draft.md\n${campaign}`, true), undefined)
  assert.equal(proposal(`${campaign}\nOther comments.`, true), undefined)
  assert.equal(proposal(`@hire assistant Help.\n${campaign}`, true), undefined)
  assert.equal(proposal(campaign.replace('@task E-103', 'Malformed'), true), undefined)
})

test('Cold restore rejects reordered, missing, dangling, repeated or detached multi-assignment evidence', () => {
  const f = campaignOffice()
  f.send({ type: 'task', owner: writer, brief: 'Coordinate the launch.' })
  const c = f.turn('W-1', campaign)
  const alterations: ((x: Company) => void)[] = [
    (x) => {
      delete x.turns[0].spawned
    },
    (x) => {
      delete x.turns[0].additional
    },
    (x) => {
      x.turns[0].additional?.reverse()
    },
    (x) => {
      x.turns[0].additional = ['W-2', 'W-3', 'W-4']
    },
    (x) => {
      x.turns[0].additional?.push('W-5')
    },
    (x) => {
      x.jobs[2].occurrence += '/repeated'
    },
    (x) => {
      x.jobs[0].occurrence = 'schedule/test'
    },
    (x) => {
      x.events[x.events.length - 1].description = 'Missing assignments.'
    },
    (x) => {
      const fileEntry = file(x, x.jobs[3].source)
      fileEntry.body = 'Changed.'
      fileEntry.digest = digest(fileEntry.body)
    },
  ]
  for (const alter of alterations) {
    const copy = structuredClone(c)
    alter(copy)
    assert.throws(() => validateSnapshot(copy))
  }
  const moved = f.send({ type: 'supervision', id: designer, manager: 'E-01', staffing: false })
  assert.equal(validateSnapshot(moved).jobs.length, 4)
})

test('A reassigned task cannot recover the prior handoff by moving back to its original desk', () => {
  const { send, turn } = office()
  send({ type: 'task', owner: writer, brief: 'Check the price.' })
  const original = turn('W-1', 'Private findings.\n@task E-102 Make a price card.')
  assert.match(handoff(original, original.jobs[1]), /Private findings/)
  send({ type: 'reassign', id: 'W-2', owner: writer })
  const returned = send({ type: 'reassign', id: 'W-2', owner: designer })
  assert.equal(handoff(returned, returned.jobs[1]), '')
})
