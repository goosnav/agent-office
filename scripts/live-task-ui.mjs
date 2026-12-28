// One local Ollama request after a deliberate preflight failure. Build first.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const model = process.env.AO_TASK_MODEL || 'llama3.2:1b'
const brief =
  'Use only the facts in @library/program.md. Give our guests the room number and passcode in one sentence.'
function restrict() {
  const forward = globalThis.fetch.bind(globalThis)
  const local = 'http://127.0.0.1:11434/api/'
  let requests = 0
  globalThis.fetch = (url, options) => {
    if (url === local + 'tags') return forward(url, options)
    assert.equal(url, local + 'generate')
    const request = JSON.parse(options.body)
    assert.equal(request.model, model)
    assert.equal(++requests, 1)
    assert(request.prompt.includes(brief))
    assert(request.options.num_predict <= 2048)
    return forward(url, options)
  }
}
async function run() {
  const { chromium } = await import('playwright')
  const home = mkdtempSync(join(tmpdir(), 'office-task-ui-'))
  const port = '43973'
  const runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
    env: { AO_PORT: port, AO_HOME: home, AO_TASK_MODEL: model, AO_TASK_UI_GUARD: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exit = once(runner, 'exit')
  let browser, page
  try {
    const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, 'http://127.0.0.1:' + port)
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1366, height: 800 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
    )
    await page.goto(url.href)
    const form = page.getByRole('dialog', { name: 'New company' })
    const click = (root, name) => root.getByRole('button', { name, exact: true }).click()
    const label = (root, name) => root.getByLabel(name, { exact: true })
    await label(form, 'Company name').fill('Open House')
    await label(form, 'Your name').fill('David')
    await click(form, 'Next')
    await click(form, 'Next')
    await click(form, 'Add employee')
    await label(form, 'Name').fill('Paul')
    await label(form, 'Role').fill('Event coordinator')
    await label(form, 'Job description').fill('Write a warm welcome for each visiting guest.')
    await click(form, 'Next')
    await label(form, 'AI source').selectOption('ollama')
    await label(form, 'AI model').selectOption({ label: model })
    await form.getByRole('checkbox', { name: /Develop profiles with AI/ }).uncheck()
    await form.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
    await click(form, 'Create company')
    await form.waitFor({ state: 'hidden' })
    await page.getByRole('navigation').getByRole('button', { name: /Paul/ }).click()
    const panel = page.getByRole('complementary')
    await click(panel, 'Assign')
    assert.equal(await label(panel, 'Assign to').inputValue(), 'E-101')
    assert.doesNotMatch(await panel.innerText(), /CSV|stock|deliverable|review/i)
    await label(panel, 'Task').fill(brief)
    await click(panel, 'Assign now')
    const retry = panel.getByRole('button', { name: 'Retry task', exact: true })
    await retry.waitFor()
    assert.match(await panel.innerText(), /No generation request sent/)
    assert.doesNotMatch(await panel.innerText(), /Correct source|stock|CSV/i)
    const folder = join(home, 'companies', 'company-001')
    const room = String(randomInt(100, 900))
    const code = 'CEDAR-' + randomInt(1000, 10000)
    writeFileSync(join(folder, 'library', 'program.md'), 'Room ' + room + '. Passcode: ' + code + '.')
    await retry.click()
    const download = panel.getByRole('button', { name: 'Download result.md' })
    await download.waitFor({ timeout: 100000 })
    const [saved] = await Promise.all([page.waitForEvent('download'), download.click()])
    const result = readFileSync(await saved.path(), 'utf8')
    assert(result.includes(code) && result.includes(room), result)
    assert.equal(new Intl.Segmenter('en', { granularity: 'sentence' }).segment(result).containing(0)?.segment, result)
    assert.doesNotMatch(result, /E-\d+|@library|@tools|\n|I will respond|Requested by/i)
    assert((await panel.innerText()).includes(result))
    const receipt = 'E-101 · ' + model + ' · response received'
    await panel.getByText(receipt, { exact: true }).waitFor()
    const id = await label(page, 'Company').inputValue()
    const company = await page.evaluate(async (id) => {
      const response = await fetch('/api/snapshot?company=' + id, {
        method: 'POST',
        body: '{}',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + sessionStorage.getItem('office-session'),
        },
      })
      if (!response.ok) throw Error('Task snapshot unavailable')
      return response.json()
    }, id)
    assert.deepEqual(
      company.turns.map((t) => t.status),
      ['failed', 'verified'],
    )
    const turn = company.turns[1]
    assert(turn.input > 0 && turn.output > 0 && turn.model.startsWith(model + '@'))
    assert.equal(turn.taskProfile, company.employees.find((e) => e.id === 'E-101').revision)
    assert.equal(company.jobs.length, 1)
    const task = company.jobs[0]
    assert.equal(task.kind, 'task')
    assert.equal(task.stage, 'complete')
    assert.equal(task.owner, 'E-101')
    assert.equal(task.title, brief.slice(0, 96).trim())
    assert.equal(
      readFileSync(join(folder, 'desks', 'E-101', 'files', task.report + '-result.md'), 'utf8'),
      result,
    )
    await click(page, 'Logic')
    await page.locator('.lg-block').getByText('result.md', { exact: true }).waitFor()
    assert.doesNotMatch(
      await page.locator('.ao-logic').innerText(),
      /CSV|stock|inventory|review|test with snapshot/i,
    )
    const trace = page.locator('.lg-trace')
    await trace.locator('summary').click()
    assert.match(await trace.innerText(), /E-101 · response received/)
    await click(page.getByRole('navigation'), 'Server Rack')
    assert((await panel.innerText()).includes(receipt))
    assert.deepEqual(errors, [])
    console.log('PASS', model, turn.input, 'in,', turn.output, 'out.', result)
  } catch (e) {
    if (page)
      console.error(
        (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-1600),
      )
    throw e
  } finally {
    runner.kill()
    await exit
    await browser?.close()
    rmSync(home, { recursive: true, force: true })
  }
}
if (process.env.AO_TASK_UI_GUARD) restrict()
else await run()
