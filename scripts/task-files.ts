// Run with node --import tsx scripts/task-files.ts after building the desktop app.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { chromium, type Page } from 'playwright'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import { Store } from '../src/runner/store'

const port = '43972'
const origin = `http://127.0.0.1:${port}`
const fixture = { name: 'task-files:1b', digest: 'a'.repeat(64), size: 15_000_000 }
const model = `${fixture.name}@${fixture.digest}`
const brief = 'Save a greeting in project.txt and a sample record in data.json.'
const result = 'The greeting and sample record are ready.'
const responses = [
  '@tools/save project.txt\nHello',
  '@tools/append project.txt\n world',
  '@tools/save data.json\n{"sample":true}',
  result,
]

// Preload the fixture before the runner starts. No fetch reaches a real provider.
if (process.env.AO_TASK_FILES_FIXTURE) {
  let calls = 0
  const finish = once(process, 'message')
  globalThis.fetch = async (url, options) => {
    try {
      if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [fixture] })
      assert.equal(url, 'http://127.0.0.1:11434/api/generate')
      const input = JSON.parse(String(options?.body))
      assert.equal(input.model, fixture.name)
      assert(input.prompt.includes(brief))
      if (!calls) {
        assert(input.system.includes('@tools/save'))
        assert(input.system.includes('@tools/append'))
      }
      const response = responses[calls++]
      assert(response, 'Unexpected extra generation')
      process.send?.(response)
      if (response === result) await finish
      return Response.json({ done: true, response, prompt_eval_count: 180, eval_count: 12 })
    } catch (error) {
      process.send?.(String(error))
      throw error
    }
  }
} else await run()

function verifyArchive(bytes: Buffer) {
  // Count entries before unzipSync collapses duplicate names into one object key.
  const names: string[] = []
  const files = unzipSync(bytes, {
    filter(entry) {
      names.push(entry.name)
      return true
    },
  })
  assert.deepEqual(names.sort(), ['data.json', 'project.txt'])
  assert.deepEqual(Buffer.from(files['project.txt']), Buffer.from('Hello world'))
  assert.deepEqual(Buffer.from(files['data.json']), Buffer.from('{"sample":true}'))
}

async function exercise(page: Page, finish: () => void) {
  const panel = page.getByRole('complementary', { name: 'Inspector' })
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  const bundle = button('Download files (.zip)')
  const report = button('Download result.md')
  const directory = page.getByRole('navigation', { name: 'Directory' })
  await directory.getByRole('button', { name: analysts[0].name }).click()
  await button('Assign').click()
  await panel.getByLabel('Task', { exact: true }).fill(brief)
  await button('Assign now').click()
  const receipt = panel.getByText(`E-101 · ${fixture.name} · response received`, { exact: true })
  const retry = button('Retry task')
  await receipt.nth(2).or(retry).first().waitFor()
  assert(!(await retry.isVisible()), await panel.innerText())
  assert.equal(await bundle.count(), 0)
  assert.equal(await report.count(), 0)
  finish()
  await report.waitFor()
  await bundle.waitFor()
  await page.reload()
  await receipt.nth(3).waitFor()
  const summaries = panel.locator('summary')
  await summaries.filter({ hasText: 'project.txt · v1', hasNotText: 'in ZIP' }).waitFor()
  await summaries.filter({ hasText: 'project.txt · v2 · in ZIP' }).waitFor()
  await summaries.filter({ hasText: 'data.json · v1 · in ZIP' }).waitFor()
  async function downloadBundle() {
    const [zip] = await Promise.all([page.waitForEvent('download'), bundle.click()])
    assert.match(zip.suggestedFilename(), /\.zip$/)
    verifyArchive(readFileSync(await zip.path()))
  }
  await downloadBundle()
  const [summary] = await Promise.all([page.waitForEvent('download'), report.click()])
  assert.equal(summary.suggestedFilename(), 'result.md')
  assert.equal(readFileSync(await summary.path(), 'utf8'), result)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('html[data-layout="mobile"]').waitFor()
  await page.getByRole('button', { name: 'My work (1)', exact: true }).click()
  await button(`W-1 · ${brief}`).click()
  const details = panel.getByRole('article', { name: 'Work details' })
  await details.getByText(result, { exact: true }).filter({ visible: true }).waitFor()
  const fits = await details.locator('.checkContent').evaluate((el) => {
    const box = el.getBoundingClientRect()
    return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth
  })
  assert(fits, 'Work details overflow on mobile')
  await downloadBundle()
}

function verifyDesk(root: string, company: string) {
  // Reopening the store can recreate missing copies, so inspect the desk first.
  const desk = join(root, 'company-001', 'desks', 'E-101', 'files')
  const copies = new Map(readdirSync(desk).map((name) => [name, readFileSync(join(desk, name))]))
  const store = new Store(root)
  try {
    const c = validateSnapshot(store.get(company))
    assert.equal(c.jobs.length, 1)
    const [job] = c.jobs
    assert.equal(job.kind, 'task')
    assert.equal(job.stage, 'complete', job.reason)
    assert.deepEqual(
      c.turns.map((turn) => turn.response),
      responses,
    )
    assert(c.turns.every((turn) => turn.status === 'verified' && turn.model === model))
    const files = c.files.filter((f) => f.author === 'E-101')
    assert.deepEqual(
      files.map((f) => [f.taskFile, f.name, f.body]),
      [
        ['project.txt', 'output-project.txt', 'Hello'],
        ['project.txt', 'output-project.txt', 'Hello world'],
        ['data.json', 'output-data.json.txt', '{"sample":true}'],
        [undefined, 'result.md', result],
      ],
    )
    assert.equal(job.report, files.at(-1)?.id)
    assert(files.every((f) => f.work === job.id))
    assert.deepEqual(copies, new Map(files.map((f) => [`${f.id}-${f.name}`, Buffer.from(f.body)])))
  } finally {
    store.close()
  }
}

async function run() {
  const home = mkdtempSync(join(tmpdir(), 'ao-task-files-'))
  const root = join(home, 'companies')
  const company = randomUUID()
  const calls: string[] = []
  const errors: string[] = []
  try {
    const store = new Store(root)
    try {
      store.apply({
        company,
        request: randomUUID(),
        expected: 0,
        command: {
          type: 'create',
          name: 'Harbor Studio',
          owner: 'Alex',
          positions: 16,
          zone: 'UTC',
          model,
          people: [{ ...analysts[0], model }],
        },
      })
    } finally {
      store.close()
    }
    const args = ['--import', 'tsx', '--import', import.meta.url, 'build/runner.cjs']
    const runner = spawn(process.execPath, args, {
      env: {
        AO_PORT: port,
        AO_HOME: home,
        AO_WEB: process.env.AO_CLIENT_DIST ?? 'dist',
        AO_TASK_FILES_FIXTURE: '1',
        HOME: home,
        PATH: home,
      },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    const exited = once(runner, 'exit')
    runner.on('message', (call: string) => calls.push(call))
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
    try {
      assert(runner.stdout)
      const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(10000) })
      const url = new URL(String(line).trim().split(' ').at(-1) ?? '')
      assert.equal(url.origin, origin)
      assert(url.hash.startsWith('#ticket='))
      browser = await chromium.launch()
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' })
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      )
      await page.goto(url.href)
      await exercise(page, () => runner.send('finish'))
    } catch (error) {
      console.error({ calls, errors })
      throw error
    } finally {
      runner.kill()
      await exited
      await browser?.close()
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(calls, responses)
    verifyDesk(root, company)
    console.log('PASS · Task files, desk copies and ZIP downloads from Progress and mobile My work.')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
