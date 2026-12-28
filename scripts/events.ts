// Run with node --import tsx scripts/events.ts after building the desktop app.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { EventSource } from '../src/core/events'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { Store } from '../src/runner/store'

const port = '43971'
const origin = `http://127.0.0.1:${port}`
const fixture = { name: 'event-fixture:1b', size: 15000000, digest: 'b'.repeat(64) }
const model = `${fixture.name}@${fixture.digest}`
const source = 'dispatch'
const topic = 'shipment'
const event = { id: 'shipment-42', topic, text: 'Crate 42 reached the café.\nTwo labels were missing.' }
const duties = [
  { id: 'arrivals', owner: 'E-101', topic, profile: 1, brief: 'Record the arrival.' },
  { id: 'exceptions', owner: 'E-102', topic, profile: 1, brief: 'Report missing items.' },
]
const answers = ['The café received crate 42.', 'The shipment was short two labels.']

// Imported into both runner processes before their scheduler can start.
if (process.env.AO_EVENT_FIXTURE) {
  globalThis.fetch = async (url, options) => {
    try {
      if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [fixture] })
      assert.equal(url, 'http://127.0.0.1:11434/api/generate')
      const input = JSON.parse(String(options?.body))
      assert.equal(input.model, fixture.name)
      const index = duties.findIndex((d) => input.prompt.includes(d.brief))
      assert(index >= 0 && input.system.split('\n')[0].includes(duties[index].owner))
      assert(input.prompt.includes(JSON.stringify({ source, ...event })))
      process.send?.(duties[index].id)
      return Response.json({ done: true, prompt_eval_count: 120, eval_count: 12, response: answers[index] })
    } catch (error) {
      process.send?.('Unexpected fixture request')
      throw error
    }
  }
} else await run()

async function desktop(url: URL) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const errors: string[] = []
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.goto(url.href)
    const directory = page.getByRole('navigation', { name: 'Directory' })
    await directory.getByRole('button', { name: 'Assignments', exact: true }).click()
    const panel = page.getByRole('complementary', { name: 'Inspector' })
    const label = `Event · ${source} · ${topic}`
    await panel.getByText(label, { exact: true }).first().waitFor()
    assert.equal(await panel.getByText(label, { exact: true }).count(), duties.length)
    for (const [index, duty] of duties.entries()) {
      const detail = panel.locator('details').filter({ hasText: `${event.id} · ${duty.id}` })
      const payload = detail.locator('pre')
      assert(!(await payload.isVisible()))
      await detail.getByText(label, { exact: true }).click()
      await payload.waitFor()
      assert.equal(await payload.innerText(), event.text)
      await detail
        .locator('..')
        .getByText(answers[index], { exact: true })
        .filter({ visible: true })
        .waitFor()
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

async function run() {
  const home = mkdtempSync(join(tmpdir(), 'ao-events-'))
  const env = { HOME: home, PATH: home, AO_HOME: home, AO_PORT: port }
  const company = randomUUID()
  const root = join(home, 'companies')
  const folder = join(root, 'company-001')
  const args = ['--company', company, '--source', source, '--topic', topic, '--key', join(home, 'key.pem')]
  const calls: string[] = []
  const sender = promisify(execFile)
  async function cli(command: 'init' | 'send') {
    const options = command === 'send' ? ['--id', event.id, '--port', port] : []
    const task = sender(process.execPath, ['scripts/office-event.mjs', command, ...args, ...options], {
      env,
      timeout: 10000,
    })
    task.child.stdin?.end(command === 'send' ? event.text : '')
    const { stdout, stderr } = await task
    assert.equal(stderr, '')
    return JSON.parse(stdout)
  }
  function persisted(check: (store: Store) => void) {
    const store = new Store(root)
    try {
      check(store)
    } finally {
      store.close()
    }
  }
  async function withRunner(exercise: (url: URL) => Promise<void>) {
    const runner = spawn(
      process.execPath,
      ['--import', 'tsx', '--import', import.meta.url, 'build/runner.cjs'],
      {
        env: { ...env, AO_EVENT_FIXTURE: '1' },
        stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
      },
    )
    const exited = once(runner, 'exit')
    runner.on('message', (id: string) => calls.push(id))
    try {
      assert(runner.stdout)
      const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(10000) })
      const url = new URL(String(line).trim().split(' ').at(-1) ?? '')
      assert.equal(url.origin, origin)
      assert(url.hash.startsWith('#ticket='))
      await exercise(url)
      assert.equal(runner.exitCode, null)
    } finally {
      runner.kill()
      await exited
    }
  }
  try {
    persisted((store) => {
      store.apply({
        company,
        request: randomUUID(),
        expected: 0,
        command: {
          type: 'create',
          name: 'Harbor Dispatch',
          owner: 'Alex',
          positions: 16,
          zone: 'UTC',
          model,
          people: analysts.map((p) => ({ ...p, model })),
        },
      })
      assert.equal(store.workspace(company).path, folder)
    })
    const config = EventSource.parse(await cli('init'))
    const permissions = join(folder, 'permissions', 'events')
    mkdirSync(permissions, { recursive: true })
    writeFileSync(join(permissions, `${source}.json`), JSON.stringify({ ...config, duties }))
    const replay = { replay: true, deliveries: 2 }
    await withRunner(async () => {
      const receipts = await Promise.all([cli('send'), cli('send')])
      assert.deepEqual(
        receipts.sort((a, b) => Number(a.replay) - Number(b.replay)),
        [{ replay: false, deliveries: 2 }, replay],
      )
    })

    // With background work off, the durable queue must survive a complete process exit.
    assert.deepEqual(calls, [])
    persisted((store) => {
      const c = validateSnapshot(store.get(company))
      assert.deepEqual(
        c.jobs.map((j) => [j.kind, j.owner, j.stage]),
        duties.map((d) => ['task', d.owner, 'prepare']),
      )
      assert.equal(c.turns.length, 0)
      assert.equal(c.events.filter((e) => e.incoming).length, 1)
      store.apply({ company, expected: c.revision, request: randomUUID(), command: { type: 'play' } })
    })

    const desks = duties.map((d) => join(folder, 'desks', d.owner, 'files'))
    const results = (desk: string) => readdirSync(desk).filter((file) => file.endsWith('-result.md'))
    await withRunner(async (url) => {
      assert.deepEqual(await cli('send'), replay)
      const deadline = Date.now() + 10000
      while (desks.some((desk) => !results(desk).length) && Date.now() < deadline) await wait(100)
      for (const [index, desk] of desks.entries()) {
        const files = results(desk)
        assert.equal(files.length, 1)
        assert.equal(readFileSync(join(desk, files[0]), 'utf8'), answers[index])
      }
      // Watch several idle ticks with the company still active and no browser connected.
      await wait(1500)
      assert.deepEqual(calls.toSorted(), duties.map((d) => d.id).sort())
      await desktop(url)
    })
    assert.equal(calls.length, 2)
    persisted((store) => {
      const c = validateSnapshot(store.get(company))
      assert.equal(c.events.filter((e) => e.incoming).length, 1)
      assert.equal(c.jobs.length, 2)
      assert.equal(c.turns.length, 2)
      for (const [index, duty] of duties.entries()) {
        const job = c.jobs.find((j) => j.owner === duty.owner)
        assert(job && job.stage === 'complete')
        const turn = c.turns.find((t) => t.work === job.id)
        assert(turn && turn.status === 'verified' && turn.employee === duty.owner && turn.model === model)
        assert.equal(turn.response, answers[index])
        assert.deepEqual(results(desks[index]), [`${job.report}-result.md`])
      }
    })
    console.log(
      'PASS · One signed event, concurrent replay, cold restart, two desk results and two event disclosures.',
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
