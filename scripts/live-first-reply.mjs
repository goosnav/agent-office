// Run after the desktop build with local llama3.2:1b. Browser submits every
// command. Two bounded real calls, with a deliberate preflight failure between.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const model = 'llama3.2:1b'
const greeting = 'Hi Victor. What do you do here? Give me one short sentence.'
const question = 'Read @library/bulletin.md and reply with the bulletin code only.'

// The runner preload restricts destinations, models, prompts and call count.
// It does not create, alter, delay or replay a provider response.
function guard() {
  assert(process.send)
  const local = 'http://127.0.0.1:11434/api/'
  const forward = globalThis.fetch.bind(globalThis)
  const expected = [greeting, question]
  globalThis.fetch = async (url, options) => {
    if (url === local + 'tags') return forward(url, options)
    assert.equal(url, local + 'generate')
    const request = JSON.parse(options.body)
    assert.equal(request.model, model)
    const current = expected.shift()
    assert(current && request.prompt.includes(current), 'Unexpected generation')
    assert.equal(request.stream, current === greeting)
    assert.equal(request.options.num_predict, 320)
    assert.equal(request.options.num_ctx, current === greeting ? 2048 : 4096)
    process.send(current)
    return forward(url, options)
  }
}

async function run() {
  const { chromium } = await import('playwright')
  const home = mkdtempSync(join(tmpdir(), 'first-reply-'))
  const port = '43986'
  const origin = 'http://127.0.0.1:' + port
  const runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
    env: { AO_PORT: port, AO_HOME: home, AO_FIRST_REPLY_GUARD: '1' },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  })
  const exited = once(runner, 'exit')
  const calls = [],
    errors = []
  runner.on('message', (command) => calls.push(command))
  const label = (scope, name) => scope.getByLabel(name, { exact: true })
  const click = (scope, name) => scope.getByRole('button', { name, exact: true }).click()
  let browser, page
  try {
    const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    assert(url.hash.startsWith('#ticket='))
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.goto(url.href)
    const form = page.getByRole('dialog', { name: 'New company' })
    await label(form, 'Company template').selectOption({ label: 'GOOSNAV LLC' })
    await label(form, 'Your name').fill('Adam')
    for (let i = 0; i < 3; i++) await click(form, 'Next')
    await label(form, 'AI source').selectOption('ollama')
    await label(form, 'AI model').selectOption({ label: model })
    assert(await form.getByRole('checkbox', { name: /Develop profiles with AI/ }).isChecked())
    await form.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
    await click(form, 'Create company')
    await form.waitFor({ state: 'hidden' })
    const id = await label(page, 'Company').inputValue()
    const snapshot = () =>
      page.evaluate(async (company) => {
        const res = await fetch('/api/snapshot?company=' + encodeURIComponent(company), {
          method: 'POST',
          body: '{}',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + sessionStorage.getItem('office-session'),
          },
        })
        if (!res.ok) throw Error('No company snapshot')
        return res.json()
      }, id)
    await page
      .getByRole('navigation', { name: 'Directory' })
      .getByRole('button', { name: /Victor/ })
      .click()
    const panel = page.getByRole('complementary')
    await click(panel, 'Talk')
    const log = panel.getByRole('log', { name: 'Conversation with Victor' })
    const input = label(panel, 'Message')
    await input.fill(greeting)
    const start = performance.now()
    await click(panel, 'Send')
    const first = log.locator('.chatLine:not([data-own]) p')
    await first.first().waitFor({ timeout: 95000 })
    const visible = Math.round(performance.now() - start)
    const answers = log.locator('.chatLine:not([data-own]):not([aria-live]) p')
    await answers.first().waitFor({ timeout: 95000 })
    const saved = Math.round(performance.now() - start)
    const c = await snapshot()
    assert.equal(c.memos.filter((m) => m.profile).length, 24)
    assert.equal(c.turns.length, 1)
    assert.equal(c.turns[0].status, 'verified')
    assert(c.turns[0].input > 0 && c.turns[0].output > 0)
    const answer = c.memos.find((m) => m.replyTo === c.turns[0].work)
    assert(answer?.body.trim() && answer.author === 'E-102')
    assert.equal(await answers.first().textContent(), answer.body)
    console.log(
      model,
      visible,
      'ms to first text,',
      saved,
      'ms to saved reply,',
      c.turns[0].input,
      'in,',
      c.turns[0].output,
      'out.',
      answer.body,
    )
    await input.fill(question)
    await input.press('Enter')
    const failure = log.getByRole('alert')
    await failure.waitFor()
    assert.match(await failure.innerText(), /No generation request sent/)
    assert.deepEqual(calls, [greeting])
    const code = 'CEDAR-' + randomInt(1000, 10000)
    writeFileSync(join(home, 'companies', 'company-001', 'library', 'bulletin.md'), 'Bulletin code: ' + code)
    await click(log, 'Retry')
    await answers.nth(1).waitFor({ timeout: 95000 })
    const final = await snapshot()
    assert.deepEqual(calls, [greeting, question])
    assert.deepEqual(
      final.turns.map((t) => t.status),
      ['verified', 'failed', 'verified'],
    )
    assert.equal(final.turns[1].input + final.turns[1].output, 0)
    assert(final.turns[2].input > 0 && final.turns[2].output > 0)
    const retry = final.memos.find((m) => m.replyTo === final.turns[2].work)
    assert.equal(await answers.nth(1).textContent(), retry.body)
    assert(retry.body.includes(code), 'Answer did not cite the newly available code')
    assert.equal(await log.getByRole('button', { name: 'Retry' }).count(), 0)
    assert.deepEqual(errors, [])
    console.log(
      'PASS · First reply before 24 pending profiles, visible missing-file error and one metered retry.',
      retry.body,
    )
  } catch (error) {
    if (page && !page.isClosed())
      console.error(
        (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-1900),
      )
    throw error
  } finally {
    runner.kill()
    await exited
    await browser?.close()
    rmSync(home, { recursive: true, force: true })
  }
}
if (process.env.AO_FIRST_REPLY_GUARD) guard()
else await run()
