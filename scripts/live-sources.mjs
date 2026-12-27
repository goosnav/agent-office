// Interactive provider checks with one real local model call, no cloud access.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
const port = '43990'
const home = mkdtempSync(join(tmpdir(), 'ao-sources-'))
const browser = await chromium.launch()
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_PORT: port, AO_HOME: home },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exit = once(runner, 'exit')
try {
  const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, 'http://127.0.0.1:' + port)
  const page = await browser.newPage({
    viewport: { width: 1024, height: 720 },
    timezoneId: 'America/Los_Angeles',
  })
  const errors = []
  const tests = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const request = route.request()
    const target = new URL(request.url())
    if (target.origin !== url.origin) return route.abort()
    if (target.pathname === '/api/source-test') {
      tests.push(request.postDataJSON().source)
      if (tests.length > 1 || tests[0] !== 'ollama') return route.abort()
    }
    return route.continue()
  })
  await page.goto(url.href)
  const dialog = page.getByRole('dialog')
  const label = (name) => dialog.getByLabel(name, { exact: true })
  const button = (name) => dialog.getByRole('button', { name, exact: true })
  await label('Company template').selectOption({ label: 'Small distributor' })
  await label('Company name').fill('Cedar Supply')
  await label('Your name').fill('John')
  for (let i = 0; i < 3; i++) await button('Next').click()
  const picker = label('AI source')
  await page.waitForFunction(() => document.querySelector('select[aria-label="AI source"]')?.value)
  const detected = await picker.inputValue()
  const eligible = []
  mkdirSync('.work', { recursive: true })
  await page.screenshot({ path: '.work/source-default.png' })
  for (const source of ['codex', 'claude']) {
    const result = page.waitForResponse(url.origin + '/api/source-status')
    if ((await picker.inputValue()) === source) await button('Check again').click()
    else await picker.selectOption(source)
    const value = await (await result).json()
    assert.equal(typeof value.installed, 'boolean')
    if (value.plan && value.installed && value.signedIn) {
      eligible.push(source)
      const line = dialog.getByTitle(value.detail)
      await line.waitFor()
      assert.match(await line.innerText(), /Signed in with/)
    } else await dialog.getByText(value.detail, { exact: false }).waitFor()
    assert(await button('Create company').isDisabled())
    console.log(source, value.installed, value.signedIn, value.version)
    await page.screenshot({ path: '.work/source-' + source + '.png' })
  }
  assert.equal(detected, eligible[0] ?? 'ollama')
  assert.deepEqual(tests, [], 'Discovery must not consume any plan usage.')
  for (const source of ['openai', 'anthropic']) {
    await label('AI source').selectOption(source)
    const result = page.waitForResponse(url.origin + '/api/source-models')
    await button('List models').click()
    const response = await result
    assert.equal(response.status(), 400)
    assert.match((await response.json()).error, /is unavailable/)
    assert(await button('Create company').isDisabled())
  }
  await label('AI source').selectOption('ollama')
  await label('AI model').selectOption({ label: 'llama3.2:1b' })
  const result = page.waitForResponse(url.origin + '/api/source-test', { timeout: 70000 })
  await button('Test').click()
  const receipt = await (await result).json()
  assert(receipt.inputTokens > 0 && receipt.outputTokens > 0 && receipt.outputTokens <= 512)
  assert.equal(receipt.model, await label('AI model').inputValue())
  await page.getByText(/Test passed/).waitFor()
  assert(await button('Create company').isEnabled())
  assert.deepEqual(tests, ['ollama'])
  await page.screenshot({ path: '.work/source-tested.png' })
  assert.deepEqual(errors, [])
  console.log(
    'PASS real wizard probes, absent keys, one local test',
    receipt.inputTokens,
    'in',
    receipt.outputTokens,
    'out',
  )
} finally {
  await browser.close()
  runner.kill()
  await exit
  rmSync(home, { recursive: true, force: true })
}
