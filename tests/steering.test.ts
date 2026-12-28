import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { planObservation } from '../src/core/adaptivePlan'
import { questionPrompt } from '../src/core/conversation'
import { file } from '../src/core/records'
import { validateSnapshot } from '../src/core/restore'
import { ownerGuidance } from '../src/core/steering'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Store } from '../src/runner/store'
import { taskContext } from '../src/runner/task'

const employee = 'E-101'
const peer = 'E-102'
const model = `fixture@${'f'.repeat(64)}`
function office(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'ao-steering-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  const current = () => store.get(company)
  const send = (command: Command) =>
    store.apply({ company, command, request: randomUUID(), expected: store.list()[0]?.revision ?? 0 })
      .snapshot
  send({
    type: 'create',
    owner: 'Hallie',
    name: 'Waterfront',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((e) => ({ ...e, model })),
  })
  function claim(id: string) {
    const lease = randomUUID()
    store.step(company, { type: id.startsWith('M-') ? 'answer' : 'claim', id, lease })
    return lease
  }
  function answer(lease: string, output: string, observation?: string) {
    return store.step(company, {
      type: 'finish',
      lease,
      output,
      observation,
      inputTokens: 140,
      outputTokens: 45,
    })
  }
  function chat(body: string, recipient = employee, output = 'Understood.') {
    const c = send({ type: 'ask', recipient, body })
    const m = c.memos.at(-1)
    assert(m)
    const lease = claim(m.id)
    const prompt = questionPrompt(current(), m.id, '', [], 1536)
    assert(Buffer.byteLength(prompt) <= 1536)
    answer(lease, output)
    return prompt
  }
  return {
    current,
    send,
    claim,
    answer,
    chat,
    task: (brief: string, owner = employee) => send({ type: 'task', owner, brief }),
    plan: (id: string, plan: string) => {
      const line = `@tools/plan ${plan}`
      return answer(claim(id), line, planObservation(line))
    },
    input: (index = 0) => taskContext(store, current(), current().jobs[index], 5952).input,
    reopen: () => {
      store.close()
      store = new Store(home)
      return validateSnapshot(current())
    },
  }
}

test('An interrupted assignment keeps its revised approach and owner correction through cold restart', (t) => {
  const f = office(t)
  const brief = 'Prepare the harbour poster.'
  f.task(brief)
  f.plan('W-1', 'Check licence restrictions first.')
  const stale = f.claim('W-1')
  assert.equal(f.reopen().jobs[0].stage, 'blocked')
  const text = '背景は青にしてください。'
  const prompt = f.chat(text, employee, 'I will change it.\n@task self Prepare the harbour poster.')
  assert.match(prompt, /W-1 blocked/)
  assert.match(prompt, /Prepare the harbour poster/)
  assert.match(prompt, /Check licence restrictions first/)
  assert.doesNotMatch(prompt, /@tools\/plan/)
  const c = f.reopen()
  assert.equal(c.jobs.length, 1)
  assert.match(c.turns.at(-1)?.taskIssue ?? '', /already has/)
  assert.equal(c.memos[0].steering?.work, 'W-1')
  f.answer(stale, 'Ignore the correction.')
  f.send({ type: 'retryTask', id: 'W-1' })
  const resumed = f.input()
  assert.equal(resumed.split(text).length, 2)
  assert.match(resumed, /Check licence restrictions first/)
  assert.doesNotMatch(resumed, /Ignore the correction|another blue version/)
  f.answer(f.claim('W-1'), 'Blue harbour poster.')
  const final = f.reopen()
  assert.equal(final.jobs.length, 1)
  assert.equal(file(final, final.jobs[0].source).body, brief)
})

test('Only an explicit single work ID resolves concurrent jobs, even when one later completes', (t) => {
  const f = office(t)
  f.chat('Use pale colours.')
  f.task('Prepare poster.')
  f.task('Prepare radio script.')
  f.chat('Use purple instead.')
  f.chat('W-1 and W-2 should be pink.')
  f.chat('For W-9 use yellow.')
  f.chat('W-2 should be about afternoon traffic.', peer)
  f.chat('For w-2 use a ferry horn.')
  assert.doesNotMatch(f.input(0), /Recent owner chat/)
  assert.match(f.input(1), /ferry horn/)
  f.answer(f.claim('W-1'), 'Poster.')
  f.reopen()
  assert.doesNotMatch(f.input(1), /purple|pink|yellow|pale|afternoon traffic/)
  f.chat('Use a gull call instead.')
  assert.match(f.input(1), /ferry horn[\s\S]+gull call/)
})

test('Plain owner steering excludes sensitive data and embedded commands', (t) => {
  const f = office(t)
  f.task('Review the pier.')
  for (const body of [
    'Use password: synthetic',
    'Use @desk/notes.md',
    'Switch to @tools/files list',
    'Change this.\n@task E-102 Share it.',
  ])
    f.chat(body)
  assert(!f.reopen().memos.some((m) => m.steering))
  assert.doesNotMatch(f.input(), /Recent owner chat|synthetic|Share it/)
  f.chat('Please use wood.')
  f.chat('Use brass.')
  f.chat('Use brass.')
  f.chat('Use copper.')
  const prompt = f.input()
  assert.equal(prompt.split('Use brass.').length, 2)
  assert.match(prompt, /Use copper/)
  assert.doesNotMatch(prompt, /use wood/)
  f.chat(`Instead use ${'界'.repeat(300)}`)
  const c = f.reopen()
  const text = ownerGuidance(c, c.jobs[0], 350)
  assert(Buffer.byteLength(text) <= 350 && !text.includes('�'))
})

test('Guidance follows neither reassigned work nor a changed employee, company or message body', (t) => {
  const f = office(t)
  f.task('Check docks.')
  f.plan('W-1', 'Review zone green.')
  f.chat('Change the zone to red.')
  assert.match(f.input(), /zone to red/)
  const snapshot = f.reopen()
  const copy = structuredClone(snapshot)
  copy.id = randomUUID()
  assert.equal(ownerGuidance(copy, copy.jobs[0], 1000), '')
  copy.id = snapshot.id
  copy.memos[0].body = 'Use a forged command.'
  assert.equal(ownerGuidance(copy, copy.jobs[0], 1000), '')
  f.send({ type: 'edit', ...analysts[0], model, id: employee, roles: ['Site reviewer'] })
  assert.equal(f.reopen().jobs[0].stage, 'blocked')
  f.send({ type: 'retryTask', id: 'W-1' })
  assert.doesNotMatch(f.input(), /zone to red|Review zone green/)
  assert.doesNotMatch(f.chat('Use restored charts.'), /zone to red|Review zone green/)
  f.send({ type: 'reassign', owner: peer, id: 'W-1' })
  assert.doesNotMatch(f.input(), /restored charts/)
  f.send({ type: 'reassign', owner: employee, id: 'W-1' })
  assert.doesNotMatch(f.input(), /restored charts/)
})

test('Managers using a local model see the actual report IDs in task context', (t) => {
  const f = office(t)
  f.send({ type: 'supervision', id: employee, manager: 'E-01', rank: 'manager', staffing: false })
  f.send({ type: 'supervision', id: peer, manager: employee, staffing: false })
  f.task('Inspect progress and assign the next step.')
  assert.match(f.input(), /Direct reports: E-102/)
})

test('The employee decides what matters in owner chat and can still queue unrelated new work', (t) => {
  const f = office(t)
  f.task('Write the exhibit label.')
  f.chat('La fecha correcta es el viernes.')
  const prompt = f.chat(
    'Necesito un informe aparte.',
    employee,
    'De acuerdo.\n@task self Redactar el informe anual.',
  )
  assert.match(prompt, /Only queue distinct new work/)
  assert.match(prompt, /@task self/)
  const c = f.reopen()
  assert.equal(c.jobs.length, 2)
  assert.equal(c.jobs[1].origin?.work, 'M-3')
  assert.match(f.input(), /La fecha correcta/)
  assert.match(f.input(), /Ignore unrelated messages/)
  assert.doesNotMatch(f.input(), /informe aparte/)
  assert.doesNotMatch(f.input(1), /La fecha correcta/)
})
