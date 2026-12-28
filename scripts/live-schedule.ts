// Opt-in signed-in Codex Terra trial, one probe and one employee turn.
// Real clock, no client when due. No external effect or changes to other companies.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import { taskTokens } from '../src/core/budget'
import { validateSnapshot } from '../src/core/restore'
import { scheduledTime, schedules } from '../src/core/schedule'
import type { Command } from '../src/core/types'
import { Scheduler } from '../src/runner/scheduler'
import { sources } from '../src/runner/sources'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'ao-calendar-'))
const root = join(home, 'companies')
const folder = join(root, 'company-001')
const source = join(folder, 'library', 'reference', 'loadout.md')
const result = join(folder, 'desks', 'E-101', 'files', 'F-2-result.md')
const company = randomUUID()
const session = randomUUID()
const port = '43979'
const origin = `http://127.0.0.1:${port}`
let probeIn = 0,
  probeOut = 0
let store = new Store(root)
async function send(command: Command) {
  const input = { company, expected: store.list()[0]?.revision ?? 0, request: randomUUID(), command }
  const grant = await sources.prepare(session, input)
  store.apply(input)
  grant?.()
}

async function desktop() {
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
    let due = 0
    try {
      const page = await browser.newPage({
        viewport: { width: 1366, height: 850 },
        timezoneId: 'Asia/Tokyo',
        serviceWorkers: 'block',
      })
      page.setDefaultTimeout(10000)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      )
      await page.goto(url.href)
      await page
        .getByRole('navigation', { name: 'Directory' })
        .getByRole('button', { name: /Nathan/ })
        .click()
      const panel = page.getByRole('complementary', { name: 'Inspector' })
      const button = (name: string) => panel.getByRole('button', { name, exact: true })
      const field = (name: string) => panel.getByLabel(name, { exact: true })
      await button('Assign').click()
      await field('Task').fill(
        'Read @library/reference/loadout.md and write a one-sentence handoff with the current van number and crate tag. Draft only.',
      )
      await field('Repeat').check()
      await panel.getByRole('combobox', { name: 'Frequency' }).selectOption('daily')
      due = Math.ceil((Date.now() + 22000) / 60000) * 60000
      await field('Run at').fill(new Date(due).toISOString().slice(11, 16))
      const [response] = await Promise.all([
        page.waitForResponse(`${origin}/api/command`),
        button('Schedule task').click(),
      ])
      const body = await response.json()
      assert(response.ok(), body.error)
      const before = validateSnapshot(body.snapshot)
      assert(before.background && !before.jobs.length && !before.turns.length)
      assert.equal(schedules(before)[0].next, due)
      await button('Pause schedule').waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
    assert(Date.now() < due - 8000)
    const tag = `AMBER-${randomInt(100000, 1000000)}`
    const van = randomInt(301, 999)
    writeFileSync(source, `Van ${van} is taking crate ${tag} to the packing shed.`)
    console.log('Browser closed, source replaced. Due UTC', new Date(due).toISOString())
    await wait(due - Date.now() - 1000)
    assert(!existsSync(result))
    while (!existsSync(result) && Date.now() < due + 100000 && runner.exitCode === null) await wait(300)
    assert(existsSync(result), 'No result at the employee desk by the deadline.')
    const text = readFileSync(result, 'utf8')
    console.log('Desk result', text)
    assert(text.includes(tag) && text.includes(String(van)) && !text.includes('OLD-000'))
    return { due, text }
  } finally {
    runner.kill()
    await exit
  }
}

try {
  assert(Date.now() % 86400000 < 86400000 - 240000, 'Run away from the UTC daily reset.')
  const probe = await sources.test(session, { source: 'codex', model: 'gpt-6.1-terra' })
  probeIn = probe.inputTokens
  probeOut = probe.outputTokens
  const model = probe.model
  await send({
    type: 'create',
    name: 'Parcel Works',
    owner: 'Daniel',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      {
        name: 'Nathan',
        roles: ['Shift coordinator'],
        charter: 'Leave the crew clear handoff instructions.',
        personality: 'Brief and accurate.',
        color: '#834b15',
        model,
      },
    ],
  })
  await send({ type: 'budget', daily: taskTokens, burst: taskTokens, reserve: 0, hours: 24, apiOnly: false })
  await send({ type: 'play' })
  writeFileSync(source, 'Van 001 has crate OLD-000.')
  store.close()
  let proof: Awaited<ReturnType<typeof desktop>>
  try {
    proof = await desktop()
  } finally {
    store = new Store(root)
  }
  const c = validateSnapshot(store.get(company))
  const [job] = c.jobs
  assert.equal(c.jobs.length, 1)
  assert.equal(job.stage, 'complete')
  assert(job.created >= proof.due && job.created < proof.due + 12000)
  assert.equal(scheduledTime(c, job.id)?.latest, proof.due)
  const [t] = c.turns
  assert(c.turns.length === 1 && t.status === 'verified' && t.input && t.output && t.model === model)
  assert.equal(t.response?.trim(), proof.text)
  assert.equal(schedules(c)[0].next, proof.due + 86400000)
  await new Scheduler(store).tick()
  assert.equal(store.get(company).revision, c.revision)
  console.log(
    'PASS · Restarted with one receipt, one file and no duplicate. Enqueued ms after due',
    job.created - proof.due,
  )
} finally {
  try {
    const turns = store.list().length ? store.get(company).turns : []
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        probeIn,
        probeOut,
        turns: turns.length,
        totalIn: turns.reduce((n, t) => n + (t.input ?? 0), probeIn),
        totalOut: turns.reduce((n, t) => n + (t.output ?? 0), probeOut),
        unmetered: turns.filter((t) => !t.input || !t.output).length + Number(!probeIn || !probeOut),
      }),
    )
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
}
