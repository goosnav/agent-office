// Optional Codex CLI test. One connection probe and two employee calls.
// No API keys, real company data, external tools or unattended runner.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { taskTokens } from '../src/core/budget'
import { checklist } from '../src/core/checklist'
import { validateSnapshot } from '../src/core/restore'
import { human } from '../src/core/team'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'ao-role-'))
const root = join(home, 'companies')
const company = randomUUID()
const session = randomUUID()
const port = '43981'
const origin = `http://127.0.0.1:${port}`
const answer = `INDIGO-${randomInt(10000000, 100000000)}`
let probeIn = 0,
  probeOut = 0
let store = new Store(root)
async function send(command: Command) {
  const envelope = { company, expected: store.list()[0]?.revision ?? 0, request: randomUUID(), command }
  const grant = await sources.prepare(session, envelope)
  const { snapshot } = store.apply(envelope)
  grant?.()
  return snapshot
}

async function respond() {
  const runner = spawn(process.execPath, ['build/runner.cjs'], {
    env: { AO_HOME: home, AO_PORT: port },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exit = once(runner, 'exit')
  try {
    const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
    const url = new URL(String(line).trim().split(' ').at(-1) ?? '')
    assert.equal(url.origin, origin)
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
      page.setDefaultTimeout(12000)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      )
      const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
      await page.goto(url.href)
      await button('My work (1)').click()
      await button(/^Q-1 ·/).click()
      await button('Respond').click()
      await page.getByLabel('Your response', { exact: true }).fill(`Use cover ${answer} for this edition.`)
      await button('Send response').click()
      await button(/^Q-1 ·/).waitFor({ state: 'detached' })
      await button(/^W-1 ·/).waitFor({ timeout: 100000 })
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  } finally {
    runner.kill()
    await exit
  }
}
try {
  const probe = await sources.test(session, { source: 'codex', model: 'gpt-6.1-terra' })
  probeIn = probe.inputTokens
  probeOut = probe.outputTokens
  const model = probe.model
  const created = await send({
    type: 'create',
    name: 'Lighthouse Press',
    owner: 'Daniel',
    zone: 'UTC',
    positions: 16,
    model,
    people: [
      {
        name: 'Nathan',
        roles: ['Production editor'],
        charter: 'Confirm print instructions with the right colleague.',
        personality: 'Clear and concise',
        color: '#417692',
        model,
      },
    ],
  })
  const { id, name, personality, color, charter, model: ownerModel } = human(created)
  await send({
    type: 'edit',
    id,
    name,
    personality,
    color,
    charter,
    model: ownerModel,
    roles: ['CEO', 'Designer'],
  })
  await send({
    type: 'task',
    owner: 'E-101',
    brief:
      'Only the human Designer can decide which cover code to print. Ask using @tools/ask "Designer" with one question. Once answered, draft one short print instruction including the exact code. Do not guess or send anything.',
  })
  const scheduler = new Scheduler(store)
  scheduler.visit(company)
  await scheduler.tick()
  const waiting = store.get(company)
  const [asked] = waiting.turns
  assert(asked?.input && asked.output && asked.status === 'verified', waiting.jobs[0].reason)
  assert.equal(asked.contact?.route, 'human')
  assert(!asked.response?.includes(answer))
  assert.equal(checklist(waiting)[0]?.kind, 'question')
  console.log('Before restart', asked.response)
  const daily = taskTokens + asked.input + asked.output
  assert(Date.now() % 86400000 < 86400000 - 180000, 'Run away from the UTC daily reset.')
  await send({ type: 'budget', daily, burst: daily, reserve: 0, hours: 24, apiOnly: false })
  store.close()
  try {
    await respond()
  } finally {
    store = new Store(root)
  }
  const done = validateSnapshot(store.get(company))
  const job = done.jobs[0]
  assert.equal(job.stage, 'complete', job.reason)
  assert.equal(done.turns.length, 2)
  assert(
    done.turns.every(
      (t) => t.status === 'verified' && t.employee === 'E-101' && t.model === model && t.input && t.output,
    ),
  )
  assert.equal(done.memos.at(-1)?.author, 'E-01')
  const result = readFileSync(join(root, 'company-001/desks/E-101/files', `${job.report}-result.md`), 'utf8')
  assert.equal(result, done.turns[1].response?.trim())
  assert(result.includes(answer), result)
  console.log('After browser reply and second restart', result)
} finally {
  try {
    const turns = store.list().length ? store.get(company).turns : []
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        probeIn,
        probeOut,
        turns: turns.length,
        totalIn: turns.reduce((s, t) => s + (t.input ?? 0), probeIn),
        totalOut: turns.reduce((s, t) => s + (t.output ?? 0), probeOut),
        unmetered: turns.filter((t) => !t.input || !t.output).length + Number(!probeIn || !probeOut),
      }),
    )
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
}
