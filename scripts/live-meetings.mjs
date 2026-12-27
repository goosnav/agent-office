// Explicit live test after building the desktop app. Requires the installed
// local llama3.2:1b. The two sessions allow three and four generations total.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const tag = 'llama3.2:1b'
const origin = 'http://127.0.0.1:43997'
const miles = 'E-101',
  julian = 'E-102',
  chair = 'E-103',
  noah = 'E-104'
const names = { [miles]: 'Miles', [julian]: 'Julian', [chair]: 'Robert', [noah]: 'Noah' }
const coaching =
  'Private feedback for Miles. His Alder-72 report was returned because the quantity received was missing. What check could prevent a repeat? Agree on one change before submission.'
const planning =
  'We have one packing table. The school collects its books at 9 am and the library at noon. Which order goes first? Miles suggest a sequence, Julian flag a risk. Agree on a handoff.'

// This module also runs as a test-only preload in the disposable runner.
// Observe the exact synthetic prompts and cap requests at the network boundary.
// Forward unmodified to Ollama. Never provide, rewrite or retry a response.
function guard(remaining) {
  assert(process.send && (remaining === 3 || remaining === 4))
  const group = remaining === 4
  const send = globalThis.fetch.bind(globalThis)
  globalThis.fetch = (address, options) => {
    const local = 'http://127.0.0.1:11434/api/'
    if (address === local + 'tags') return send(address, options)
    assert.equal(address, local + 'generate')
    assert(remaining-- > 0, 'Unexpected extra generation')
    const { model, prompt } = JSON.parse(options.body)
    assert.equal(model, tag)
    if (group) assert.doesNotMatch(prompt, /Alder-72/i)
    process.send({ prompt })
    return send(address, options)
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
  const speakers = [chair, ...guests, chair]
  assert.deepEqual(meeting.guests, guests)
  assert.equal(meeting.chair, chair)
  assert.equal(meeting.agenda, agenda)
  assert.deepEqual(
    meeting.lines.map((l) => l.employee),
    speakers,
  )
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
    assert.equal(t.response.trim(), line.body)
    assert(line.body.split(/\s+/).length >= 5, 'Missing substantive response')
    assert.match(
      line.body,
      guests.length === 1
        ? /quantit|report|receiv|check|missing|submit|submission|count|review/i
        : /book|school|library|pack|order|table|collect|pickup|hand.?off/i,
    )
    const record = JSON.parse(prompts[i].split('\n').find((part) => part.startsWith('{"speaker":')))
    assert.equal(record.speaker.id, line.employee)
    assert.equal(record.speaker.name, names[line.employee])
    assert.equal(record.agenda, agenda)
    assert.deepEqual(
      record.attendees.map(([employee]) => employee),
      [chair, ...guests],
    )
    assert.deepEqual(
      record.priorRemarks,
      meeting.lines.slice(0, i).map((l) => [l.employee, l.body]),
    )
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
    prompts = []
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
      env: { AO_HOME: home, AO_PORT: '43997', AO_MEETING_QUOTA: String(limit) },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    runner.on('message', ({ prompt }) => prompts.push(prompt))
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
  async function discuss(panel, room, guests, agenda) {
    const offset = prompts.length
    await panel.getByRole('combobox', { name: 'Chair', exact: true }).selectOption(chair)
    for (const guest of guests)
      await panel.getByLabel(`Invite ${names[guest]} · ${guest}`, { exact: true }).check()
    await panel.getByRole('textbox', { name: 'Agenda', exact: true }).fill(agenda)
    await panel.getByRole('button', { name: 'Start meeting', exact: true }).click()
    await panel.getByText('Meeting in progress', { exact: true }).waitFor()
    const deadline = Date.now() + (2 + guests.length) * 95000
    let shown = 0
    while (Date.now() < deadline) {
      const c = await snapshot()
      const meeting = c.meetings?.find((m) => m.id === room)
      assert(meeting, 'Meeting missing')
      assert(c.turns.length <= offset + guests.length + 2, 'Extra turn')
      for (const line of meeting.lines.slice(shown)) {
        console.log(`${room} · ${names[line.employee]} · ${line.body}`)
        shown++
      }
      if (meeting.state === 'complete') {
        assert.equal(prompts.length - offset, guests.length + 2)
        await panel.getByText('Draft minutes · AI', { exact: true }).first().waitFor()
        for (const line of meeting.lines) await panel.getByText(line.body, { exact: true }).first().waitFor()
        return c
      }
      assert(['waiting', 'running'].includes(meeting.state), meeting.failure ?? meeting.state)
      await delay(450)
    }
    throw Error('Meeting timeout ' + room)
  }
  try {
    browser = await chromium.launch()
    await launch(3)
    const model = (await call('models')).find((m) => m.model.startsWith(tag + '@'))?.model
    assert(model, 'Install llama3.2:1b in local Ollama first.')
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
    await launch(4)
    const reopened = await snapshot()
    assert.deepEqual(reopened.meetings, first.meetings)
    assert.deepEqual(reopened.turns, first.turns)
    const result = await discuss(await open(), 'R-2', [miles, julian], planning)
    assert.equal(prompts.length, 7)
    assert.equal(result.turns.length, 7)
    assert.equal(new Set(result.turns.map((t) => t.lease)).size, 7)
    assert.equal(result.meetings.length, 2)
    assert.deepEqual(result.meetings[0], first.meetings[0])
    assert.equal(result.spent, 0)
    assert.equal(result.jobs.length, 0)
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
        if (m.id === 'R-2') publicText.push(text)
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
      'PASS · Seven metered turns, two meetings, cold restart and audience checks. Review the transcript for independent contributions and accurate attributions.',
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
