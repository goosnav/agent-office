// Explicit live test after building the desktop app. Requires the installed
// local llama3:latest or another model chosen via AO_MEETING_MODEL.
// Cap dialogue at three and five. Separately allow one private assessment
// per participant and up to one short task per person (7 + 11 calls total).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const tag = process.env.AO_MEETING_MODEL ?? 'llama3:latest'
const origin = 'http://127.0.0.1:43997'
const miles = 'E-101',
  julian = 'E-102',
  chair = 'E-103',
  noah = 'E-104'
const names = { [miles]: 'Miles', [julian]: 'Julian', [chair]: 'Robert', [noah]: 'Noah' }
const coaching =
  'Private feedback for Miles. His Alder-72 report was returned because the quantity received was missing. What check could prevent a repeat? Agree on one change before submission.'
const ownerRemark = 'Please include a check that each box carries the right collection label.'
const planning =
  'We have one packing table. The school collects its books at 9 am and the library at noon. Which order goes first? Miles suggest a sequence, Julian flag a risk. Agree on a handoff.'

// This module also runs as a test-only preload in the disposable runner.
// Observe the exact synthetic prompts and cap requests at the network boundary.
// Forward unmodified to Ollama. Never provide, rewrite or retry a response.
function guard(remaining) {
  assert(process.send && (remaining === 3 || remaining === 5))
  const group = remaining === 5
  let followups = group ? 6 : 4
  const send = globalThis.fetch.bind(globalThis)
  globalThis.fetch = async (address, options) => {
    const local = 'http://127.0.0.1:11434/api/'
    if (address === local + 'tags') return send(address, options)
    assert.equal(address, local + 'generate')
    const { model, prompt, format } = JSON.parse(options.body)
    const speech = !!format?.properties.next
    if (speech) {
      assert(remaining-- > 0, 'Unexpected extra speech')
      assert.deepEqual(format.required, ['body', 'next'])
      assert(format.properties.next.enum.length)
    } else {
      assert(remaining <= (group ? 2 : 0), 'Follow-up before the discussion')
      assert(followups-- > 0, 'Unexpected extra generation')
      if (format) assert.deepEqual(format.required, ['action', 'brief'])
    }
    assert.equal(model, tag)
    if (group) assert.doesNotMatch(prompt, /Alder-72/i)
    // Keep the first group turn in flight until the authenticated owner
    // has spoken. The current prompt stays unchanged, the next must include it.
    const paused = speech && group && remaining === 4
    const release = paused && once(process, 'message', { signal: AbortSignal.timeout(20000) })
    if (speech) process.send({ prompt })
    if (release) assert.equal((await release)[0], 'continue')
    const result = await send(address, options)
    // Keep rejected results out of the production transcript. In this
    // disposable fixture, inspect only the synthetic response and meter.
    const raw = await result
      .clone()
      .json()
      .catch(() => ({}))
    process.send({
      observation: {
        response: raw.response?.slice(0, 6000),
        next: format?.properties.next?.enum,
        input: raw.prompt_eval_count,
        output: raw.eval_count,
        reason: raw.done_reason,
      },
    })
    return result
  }
}

function people(model) {
  return [
    [
      miles,
      'Inventory clerk',
      'Check incoming quantities and prepare packed orders.',
      'Practical and methodical.',
      '#b75132',
    ],
    [
      julian,
      'Operations reviewer',
      'Challenge weak assumptions and suggest a workable remedy.',
      'Skeptical and succinct.',
      '#438465',
    ],
    [
      chair,
      'Operations manager',
      'Invite ideas, listen and summarize the next step.',
      'Direct, fair and specific.',
      '#785491',
    ],
    [noah, 'Returns clerk', 'Collect returned goods.', 'Calm and orderly.', '#31878d'],
  ].map(([id, role, charter, personality, color]) => ({
    name: names[id],
    roles: [role],
    charter,
    personality,
    color,
    model,
  }))
}

function verify(c, meeting, guests, agenda, model, prompts) {
  const invited = [chair, ...guests]
  const speakers = meeting.lines.map((l) => l.employee)
  assert.equal(meeting.limit, guests.length === 1 ? 3 : 5)
  assert(speakers.length >= 3 && speakers.length <= meeting.limit)
  assert.equal(speakers[0], chair)
  assert.equal(speakers.at(-1), chair)
  assert.equal(meeting.lines.at(-1).next, '')
  assert.equal(meeting.notes?.length ?? 0, guests.length === 1 ? 0 : 1)
  assert.deepEqual(meeting.guests, guests)
  assert.equal(meeting.chair, chair)
  assert.equal(meeting.agenda, agenda)
  const turns = c.turns.filter((t) => t.work === meeting.id)
  assert.deepEqual(
    turns.map((t) => t.employee),
    speakers,
  )
  assert.equal(prompts.length, speakers.length)
  const utterances = new Set()
  const openings = new Map()
  for (const [i, line] of meeting.lines.entries()) {
    const t = turns[i]
    assert.equal(t.status, 'verified')
    assert.equal(t.model, model)
    assert.equal(t.hold?.tokens, 8704)
    assert(t.input > 0 && t.input <= 8192 && t.output > 0 && t.output <= 512)
    assert.equal(t.ended, line.at)
    assert(invited.includes(line.employee))
    assert.notEqual(line.employee, line.next)
    assert.equal(line.next, speakers[i + 1] ?? '')
    const response = JSON.parse(t.response)
    assert.equal(response.body.trim(), line.body)
    assert.equal(response.next, line.next)
    assert(line.body.split(/\s+/).length >= 3, 'Missing substantive response')
    assert.match(
      line.body,
      guests.length === 1
        ? /quantit|report|receiv|check|missing|submit|submission|count|review/i
        : /book|school|library|pack|order|table|collect|pickup|hand.?off|box|label/i,
    )
    const record = JSON.parse(prompts[i].split('\n').find((part) => part.startsWith('{"speaker":')))
    assert.equal(record.speaker.id, line.employee)
    assert.equal(record.speaker.name, names[line.employee])
    assert.equal(record.agenda, agenda)
    assert.deepEqual(
      record.invited.map((p) => (typeof p === 'string' ? p : p[0])),
      invited,
    )
    const prior = meeting.lines.slice(0, i).map((l) => [l.employee, l.body])
    if (guests.length > 1 && i > 0) prior.splice(1, 0, ['owner', ownerRemark])
    assert.deepEqual(record.priorRemarks, prior)
    assert.equal(record.turnsLeftIncludingThisOne, meeting.limit - i)
    if (guests.includes(line.employee)) {
      const lead = line.body.toLowerCase().split(/\s+/).slice(0, 8).join(' ')
      if (openings.has(lead))
        console.warn(meeting.id, names[line.employee], 'repeated the opening from', openings.get(lead))
      openings.set(lead, names[line.employee])
    }
    utterances.add(line.body.toLowerCase())
  }
  assert.equal(utterances.size, speakers.length, 'Repeated speech')
  console.log(
    meeting.id,
    'tokens in/out',
    turns.map((t) => [t.input, t.output]),
  )
}

async function run() {
  const { chromium } = await import('playwright')
  const home = mkdtempSync(join(tmpdir(), 'Agent Office meetings — '))
  const id = randomUUID(),
    errors = [],
    prompts = [],
    observations = []
  let browser, runner, exited, session, page
  async function stop() {
    try {
      await page?.close()
    } finally {
      if (runner) {
        runner.kill()
        await exited
        runner = undefined
      }
    }
  }
  async function call(endpoint, body = {}) {
    const r = await fetch(origin + '/api/' + endpoint, {
      method: 'POST',
      headers: { Origin: origin, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    })
    const result = await r.json()
    assert(r.ok, result.error)
    return result
  }
  const snapshot = () => call('snapshot?company=' + id)
  async function launch(limit) {
    await stop()
    runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
      env: { AO_HOME: home, AO_PORT: '43997', AO_MEETING_QUOTA: String(limit), AO_MEETING_MODEL: tag },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    runner.on('message', ({ prompt, observation }) => {
      if (observation) observations.push(observation)
      if (prompt) prompts.push(prompt)
    })
    exited = once(runner, 'exit')
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
      exited.then(() => {
        throw Error('Meeting runner failed to start.')
      }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    session = ''
    session = (await call('session', { ticket: new URLSearchParams(url.hash.slice(1)).get('ticket') }))
      .session
  }
  async function open() {
    page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.addInitScript((token) => sessionStorage.setItem('office-session', token), session)
    await page.goto(origin)
    await page.getByRole('navigation').getByRole('button', { name: 'Meetings', exact: true }).click()
    return page.getByRole('complementary')
  }
  // Meetings enqueue one assessment per participant. Wait for these to
  // settle before killing the process, or the restart test interrupts a real call.
  async function followThrough(room, participants) {
    const deadline = Date.now() + participants.length * 280000
    while (Date.now() < deadline) {
      const c = await snapshot()
      const decisions = c.memos.filter((m) => m.context?.kind === 'meeting' && m.context.source === room)
      if (
        c.attention?.length ||
        decisions.some((m) => ['waiting', 'running'].includes(m.state)) ||
        c.turns.some((t) => t.status === 'running') ||
        c.jobs.some((j) => j.stage === 'prepare')
      ) {
        await delay(350)
        continue
      }
      assert.deepEqual(decisions.map((m) => m.recipient).sort(), [...participants].sort())
      for (const m of decisions) {
        assert.equal(m.state, 'answered', m.failure)
        const turns = c.turns.filter((t) => t.work === m.id)
        assert.equal(turns.length, 1)
        const [turn] = turns
        assert.equal(turn.employee, m.recipient)
        assert.equal(turn.status, 'verified')
        assert.equal(turn.taskIssue, undefined)
        // A usage receipt alone doesn't prove the model's choice took effect.
        const raw = JSON.parse(observations[c.turns.indexOf(turn)].response)
        const jobs = c.jobs.filter((j) => j.origin?.work === m.id)
        if (raw.action === 'pass') {
          assert.equal(turn.response, 'PASS')
          assert.equal(turn.spawned, undefined)
          assert.equal(jobs.length, 0)
        } else {
          assert.equal(raw.action, 'task')
          assert.equal(jobs.length, 1)
          assert.equal(turn.spawned, jobs[0].id)
          assert.equal(jobs[0].origin.lease, turn.lease)
          assert.equal(c.files.find((f) => f.id === jobs[0].source)?.body, raw.brief.trim())
        }
        console.log(room, m.recipient, 'decision', raw.action, 'ms', turn.ended - turn.started)
      }
      for (const j of c.jobs) {
        const source = c.memos.find((m) => m.id === j.origin?.work)
        assert.equal(source?.context?.kind, 'meeting')
        assert.equal(source.recipient, j.owner)
        assert.equal(j.stage, 'complete', j.reason)
      }
      console.log(
        room,
        'verified private assessments',
        decisions.length,
        'total self-assignments',
        c.jobs.length,
      )
      return c
    }
    throw Error('Meeting follow-up timeout ' + room)
  }
  async function discuss(panel, room, guests, agenda) {
    const offset = prompts.length
    const group = guests.length > 1
    const limit = group ? 5 : 3
    let interjected = false
    await panel.getByRole('combobox', { name: 'Chair', exact: true }).selectOption(chair)
    for (const guest of guests)
      await panel.getByLabel(`Invite ${names[guest]} · ${guest}`, { exact: true }).check()
    await panel.getByRole('textbox', { name: 'Agenda', exact: true }).fill(agenda)
    await panel.getByLabel('Turn limit', { exact: true }).fill(String(limit))
    await panel.getByRole('button', { name: 'Start meeting', exact: true }).click()
    await panel.getByText('Meeting in progress', { exact: true }).waitFor()
    const deadline = Date.now() + limit * 95000
    let shown = 0
    while (Date.now() < deadline) {
      const c = await snapshot()
      const meeting = c.meetings?.find((m) => m.id === room)
      assert(meeting, 'Meeting missing')
      assert.equal(meeting.limit, limit)
      assert(c.turns.filter((t) => t.work.startsWith('R-')).length <= offset + limit, 'Extra speech')
      if (group && !interjected && meeting.state === 'running' && prompts.length === offset + 1) {
        await panel.getByText('Speaking · Robert', { exact: true }).waitFor()
        await panel.getByRole('textbox', { name: 'Meeting message', exact: true }).fill(ownerRemark)
        await panel.getByRole('button', { name: 'Send', exact: true }).click()
        await panel.locator('pre').filter({ hasText: ownerRemark }).waitFor()
        const note = (await snapshot()).meetings.at(-1).notes[0]
        assert.equal(note.after, 1)
        assert.equal(note.body, ownerRemark)
        console.log(room, '· owner ·', note.body)
        interjected = true
        runner.send('continue')
      }
      for (const line of meeting.lines.slice(shown)) {
        console.log(`${room} · ${names[line.employee]} · ${line.body}`)
        shown++
      }
      if (meeting.state === 'complete') {
        assert.equal(prompts.length - offset, meeting.lines.length)
        assert.equal(interjected, group)
        await panel.getByText('Draft minutes · AI', { exact: true }).first().waitFor()
        for (const line of meeting.lines) await panel.getByText(line.body, { exact: true }).first().waitFor()
        return await followThrough(room, [chair, ...guests])
      }
      if (meeting.state === 'failed') console.error('Rejected synthetic turn', observations[offset + shown])
      assert(['waiting', 'running'].includes(meeting.state), meeting.failure ?? meeting.state)
      await delay(450)
    }
    throw Error('Meeting timeout ' + room)
  }
  try {
    browser = await chromium.launch()
    await launch(3)
    const model = (await call('models')).find((m) => m.model.startsWith(tag + '@'))?.model
    assert(model, `Install ${tag} in local Ollama first.`)
    console.log('Live local meeting trial', model, browser.version())
    await call('command', {
      company: id,
      request: randomUUID(),
      expected: 0,
      command: {
        type: 'create',
        positions: 16,
        zone: 'UTC',
        owner: 'John',
        name: 'Books at Dawn',
        people: people(model),
        model,
      },
    })
    const first = await discuss(await open(), 'R-1', [miles], coaching)
    assert.equal(prompts.length, 3)
    assert(prompts.every((text) => text.includes('Alder-72')))
    await launch(5)
    const reopened = await snapshot()
    assert.deepEqual(reopened.meetings, first.meetings)
    assert.deepEqual(reopened.turns, first.turns)
    const result = await discuss(await open(), 'R-2', [miles, julian], planning)
    assert(prompts.length >= 6 && prompts.length <= 8)
    assert.equal(result.turns.filter((t) => t.work.startsWith('R-')).length, prompts.length)
    assert.equal(result.turns.length, observations.length)
    assert.equal(result.turns.filter((t) => t.work.startsWith('M-')).length, 5)
    assert(result.turns.every((t) => t.status === 'verified' && t.input > 0 && t.output > 0))
    assert.deepEqual(
      result.turns.map((t) => [t.input, t.output]),
      observations.map((t) => [t.input, t.output]),
    )
    assert.deepEqual(
      result.turns
        .filter((t) => t.work.startsWith('R-'))
        .map(({ response, input, output }) => [response, input, output]),
      observations.filter((o) => o.next).map(({ response, input, output }) => [response, input, output]),
    )
    assert.equal(new Set(result.turns.map((t) => t.lease)).size, observations.length)
    assert.equal(result.meetings.length, 2)
    assert.deepEqual(result.meetings[0], first.meetings[0])
    assert.equal(result.spent, 0)
    assert(result.jobs.length <= 5)
    const publicText = [...prompts.slice(3), ...result.meetings[1].lines.map((l) => l.body)]
    const { path } = await call('workspace?company=' + id)
    for (const employee of Object.keys(names)) {
      const messages = join(path, 'desks', employee, 'messages')
      const rooms = result.meetings.filter((m) => m.chair === employee || m.guests.includes(employee))
      assert.deepEqual(
        readdirSync(messages).sort(),
        rooms.map((m) => m.id + '.txt'),
      )
      for (const m of rooms) {
        const text = readFileSync(join(messages, m.id + '.txt'), 'utf8')
        assert(text.includes(m.agenda))
        for (const line of m.lines) assert(text.includes(line.body))
        if (m.id === 'R-2') {
          assert(text.includes(ownerRemark))
          publicText.push(text)
        }
      }
    }
    for (const text of publicText) {
      assert.doesNotMatch(text, /Alder-72/i)
      for (const line of first.meetings[0].lines)
        assert(!text.includes(line.body), 'Private feedback escaped the room')
    }
    await delay(1200)
    assert.equal((await snapshot()).revision, result.revision, 'Unexpected continuation after the meeting')
    verify(result, result.meetings[0], [miles], coaching, model, prompts.slice(0, 3))
    verify(result, result.meetings[1], [miles, julian], planning, model, prompts.slice(3))
    assert.deepEqual(errors, [])
    console.log(
      `PASS · ${observations.length} metered turns, two meetings, owner comment, cold restart and audience checks. Review the transcript for independent contributions and accurate attributions.`,
    )
  } catch (err) {
    if (page && !page.isClosed())
      console.error(
        (
          await page
            .locator('body')
            .innerText({ timeout: 1200 })
            .catch(() => '')
        ).slice(-1300),
      )
    throw err
  } finally {
    await stop()
    await browser?.close()
    rmSync(home, { recursive: true, force: true })
  }
}

const limit = process.env.AO_MEETING_QUOTA
if (limit === undefined) await run()
else guard(Number(limit))
