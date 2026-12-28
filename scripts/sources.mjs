// Run node scripts/sources.mjs against the built desktop app. Only the disposable
// runner's provider transport is replaced. Never forward a request to a provider.
import assert from 'node:assert/strict'
import cp, { spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os, { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'

const port = '43992'
const origin = 'http://127.0.0.1:' + port
const trials = [
  {
    cli: 'Codex CLI', api: 'OpenAI', source: 'openai', mode: 'env',
    key: 'sk-fixture-' + 'a'.repeat(42), model: 'gpt-5.3-codex',
    models: 'https://api.openai.com/v1/models', test: 'https://api.openai.com/v1/responses',
  },
  {
    cli: 'Claude Code', api: 'Anthropic', source: 'anthropic', mode: 'session',
    key: 'sk-ant-fixture-' + 'b'.repeat(42), model: 'claude-sonnet-4-5',
    models: 'https://api.anthropic.com/v1/models?limit=1000', test: 'https://api.anthropic.com/v1/messages',
  },
]

const plans = [
  { source: 'codex', mode: 'plan', model: 'default' },
  { source: 'claude', mode: 'plan', model: 'sonnet' },
]
const question = 'Suggest a two-word title for our newsletter.'
const answer = 'Cedar Lane'

function preflight(child, readLimits) {
  const replies = {
    initialize: {},
    'account/read': {
      account: { type: 'chatgpt', email: 'fixture@example.invalid', planType: 'plus', workspaceName: null },
    },
    get 'account/rateLimits/read'() { return readLimits() },
  }
  const lines = createInterface({ input: child.stdin, crlfDelay: Infinity })
  lines.on('line', (line) => {
    const { id, method } = JSON.parse(line)
    if (id === undefined) return
    assert(Object.hasOwn(replies, method), 'Unexpected Codex preflight method')
    child.stdout.write(JSON.stringify({ id, result: replies[method] }) + '\n')
  })
  child.stdin.on('end', () => {
    child.stdout.end()
    child.stderr.end()
    child.emit('close', 0)
  })
  return child
}

// Run the normal CLI discovery and plan parsers, with disposable installation
// paths and in-memory process streams. No actual child programs can be launched.
function nativeFixture() {
  const home = process.env.AO_HOME
  const identity = os.userInfo()
  os.userInfo = () => ({ ...identity, homedir: home })
  const bin = join(home, '.local/bin')
  mkdirSync(bin, { recursive: true })
  const executables = plans.map(({ source }) => join(bin, source + (process.platform === 'win32' ? '.exe' : '')))
  for (const path of executables) writeFileSync(path, '', { mode: 0o755 })
  let resetsAt, rechecked = false
  function readLimits() {
    // Start the clock on the first metadata read after the chat is sent.
    if (!resetsAt && existsSync(join(home, 'codex-limit'))) {
      resetsAt = Math.ceil(Date.now() / 1000) + 3
      process.send('codex:limited')
    }
    const full = !!resetsAt && Date.now() < resetsAt * 1000
    if (resetsAt && !full && !rechecked) {
      rechecked = true
      process.send('codex:restored')
    }
    return {
      ordinaryUsageAllowed: !full,
      rateLimits: {
        primary: {
          usedPercent: full ? 100 : 27, windowDurationMins: 300,
          resetsAt: full ? resetsAt : Math.ceil(Date.now() / 1000) + 18000,
        },
        secondary: null, spendControlReached: false,
      },
    }
  }
  cp.execFile = (file, args, options, done) => {
    const index = executables.findIndex(path => file === path || (file === '/usr/bin/bwrap' && args.includes(path)))
    assert(index >= 0 && !options.shell)
    const codex = index === 0
    const plans = readFileSync(join(home, 'accounts'), 'utf8')
    if (args.at(-1) === '--version') done(null, codex ? 'codex-cli 0.172.0' : '2.1.321 (Claude Code)', '')
    else if (codex && args.at(-1) === '--bundled') {
      done(null, JSON.stringify({ models: [
        { slug: 'next-one', visibility: 'list', description: 'Most capable' },
        { slug: 'next-two', visibility: 'list', description: 'Everyday tasks' },
        { slug: 'next-three', visibility: 'list', description: 'Affordable' },
        { slug: 'private', visibility: 'hide' },
      ] }), '')
    } else if (!codex && args.includes('--input-format')) {
      const stdin = new PassThrough()
      let input = ''
      stdin.on('data', chunk => { input += chunk })
      stdin.on('end', () => {
        assert.deepEqual(JSON.parse(input), { type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })
        done(null, JSON.stringify({ type: 'control_response', response: {
          request_id: 'models', subtype: 'success', response: {
            models: [{ value: 'opus' }, { value: 'sonnet' }, { value: 'haiku' }],
          },
        } }), '')
      })
      return { stdin }
    } else if (codex) {
      assert.deepEqual(args.slice(-2), ['login', 'status'])
      if (plans === 'codex') done(null, '', 'Logged in using ChatGPT')
      else if (plans === 'claude') done(null, '', 'Logged in using an API key')
      else done({ code: 1 }, '', 'Not logged in')
    } else {
      assert.deepEqual(args.slice(-3), ['auth', 'status', '--json'])
      if (plans === 'none') done({ code: 1 }, '{"loggedIn":false}', '')
      else done(null, JSON.stringify({
        loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max',
        email: 'fixture@example.invalid', orgId: 'org-fixture',
      }), '')
    }
    return { stdin: null }
  }
  cp.spawn = (file, args, options) => {
    const trial = plans[executables.indexOf(file)]
    assert(trial && !options.shell)
    assert(!options.env.OPENAI_API_KEY && !options.env.ANTHROPIC_API_KEY)
    const codex = trial.source === 'codex'
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    })
    queueMicrotask(() => child.emit('spawn'))
    if (codex && args.includes('app-server')) return preflight(child, readLimits)
    const chat = codex && !args.includes('--output-schema')
    if (codex) {
      assert(args.includes('--ephemeral') && !args.includes('--model'))
      if (chat) {
        process.send('codex:chat')
        assert(rechecked && Date.now() >= resetsAt * 1000, 'Generation before a post-reset allowance check')
      } else assert.deepEqual(JSON.parse(readFileSync(join(options.cwd, 'output.json'), 'utf8')).properties, {
        status: { type: 'string', enum: ['ready'] },
      })
    } else {
      assert(args.includes('--model') && args[args.indexOf('--model') + 1] === 'sonnet')
      assert(args.includes('--no-session-persistence'))
    }
    let input = ''
    child.stdin.on('data', chunk => { input += chunk })
    child.stdin.on('end', () => {
      if (chat) assert(input.includes(question))
      else {
        assert(input.includes('status') && input.includes('ready') && !input.includes('Marco'))
        process.send(trial.source + ':test')
      }
      const text = chat ? answer : JSON.stringify({ status: 'ready' })
      const usage = { input_tokens: 18, output_tokens: 7 }
      const output = codex ? [
        { type: 'thread.started' }, { type: 'turn.started' },
        { type: 'item.completed', item: { type: 'agent_message', text } },
        { type: 'turn.completed', usage },
      ].map(event => JSON.stringify(event)).join('\n') : JSON.stringify({
        type: 'result', subtype: 'success', is_error: false, num_turns: 1, stop_reason: 'end_turn',
        result: text, permission_denials: [], authMethod: 'claude.ai', apiProvider: 'firstParty',
        usage: { ...usage, cache_read_input_tokens: 0, cache_creation_input_tokens: 0,
          server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 } },
        modelUsage: { 'claude-sonnet-4-6': { inputTokens: 18, cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0, outputTokens: 7, webSearchRequests: 0 } },
      })
      child.stdout.end(output + '\n')
      child.stderr.end()
      child.emit('close', 0)
    })
    return child
  }
  syncBuiltinESMExports()
}

function fixture() {
  assert(process.send)
  nativeFixture()
  globalThis.fetch = async (url, init) => {
    try {
      if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [] })
      const trial = trials.find((p) => url === p.models || url === p.test)
      assert(trial, 'Unexpected request')
      const openai = trial.source === 'openai'
      assert.equal(init.redirect, 'error')
      assert.equal(init.credentials, 'omit')
      assert.equal(init.headers.get('authorization'), openai ? 'Bearer ' + trial.key : null)
      assert.equal(init.headers.get('x-api-key'), openai ? null : trial.key)
      if (url === trial.models) {
        assert.equal(init.method, 'GET')
        assert(!init.body)
        process.send(trial.source + ':list')
        return Response.json({ data: [{ id: trial.model }, { id: 'unsupported-audio' }] })
      }
      const prompt = 'Return only a JSON object with the single string field status set to "ready".'
      const schema = {
        type: 'object',
        properties: { status: { type: 'string', enum: ['ready'] } },
        required: ['status'], additionalProperties: false,
      }
      assert.equal(init.method, 'POST')
      assert.deepEqual(JSON.parse(init.body), openai ? {
        model: trial.model, input: prompt, store: false, max_output_tokens: 256,
        reasoning: { effort: 'low' },
        text: { format: { type: 'json_schema', name: 'office', strict: true, schema } },
      } : {
        model: trial.model, messages: [{ role: 'user', content: prompt }], max_tokens: 256,
        output_config: { format: { type: 'json_schema', schema } },
      })
      process.send(trial.source + ':test')
      const usage = { input_tokens: 18, output_tokens: 7 }
      const text = JSON.stringify({ status: 'ready' })
      const message = { type: 'message', role: 'assistant' }
      return Response.json(openai ? {
        status: 'completed', usage,
        output: [{ ...message, status: 'completed', content: [{ type: 'output_text', text }] }],
      } : {
        ...message, stop_reason: 'end_turn', usage, content: [{ type: 'text', text }],
      })
    } catch (error) {
      process.send('unexpected provider request')
      throw error
    }
  }
}

const label = (scope, name) => scope.getByLabel(name, { exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const hasKey = (text) => trials.some((trial) => text.includes(trial.key))

async function fileMenu(page, action) {
  const menu = page.locator('header.menus')
  await click(menu, 'File')
  await click(menu, action)
}

async function checkStorage(page) {
  assert(!hasKey(JSON.stringify(await page.context().storageState({ indexedDB: true }))))
  assert(!hasKey(await page.evaluate(() => JSON.stringify([sessionStorage, location.href]))))
}

async function backup(page, unlock, model) {
  await fileMenu(page, 'Back up company…')
  const pass = 'Disposable source test backup'
  await label(page, 'Passphrase · at least 12 characters').fill(pass)
  await label(page, 'Confirm passphrase').fill(pass)
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, 'Save backup')])
  const c = await unlock(new Blob([readFileSync(await file.path())]), pass)
  assert(!hasKey(JSON.stringify(c)))
  assert.equal(c.id, await label(page, 'Company').inputValue())
  assert.deepEqual(c.models, [model])
  const employees = c.employees.filter((e) => e.kind === 'ai')
  assert.equal(employees.length, 2)
  assert(employees.every((e) => e.model === model))
  assert.equal(c.turns.length, 0, 'Synthetic connection checks must not trigger employee work.')
}

async function checkPlanReset(page, home, calls) {
  await page.getByRole('navigation').getByRole('button', { name: /Marco/ }).click()
  const panel = page.getByRole('complementary')
  await click(panel, 'Talk')
  await label(panel, 'Message').fill(question)
  writeFileSync(join(home, 'codex-limit'), '')
  await click(panel, 'Send')
  const waiting = panel.getByRole('status').filter({ hasText: /Codex plan/ })
  const replies = panel.getByRole('log').locator('.chatLine:not([data-own]) p')
  await waiting.waitFor()
  assert.deepEqual(calls, ['codex:test', 'codex:limited'])
  assert.equal(await replies.count(), 0)
  await replies.first().waitFor()
  assert.deepEqual(await replies.allTextContents(), [answer])
  assert.deepEqual(calls, ['codex:test', 'codex:limited', 'codex:restored', 'codex:chat'])
  await waiting.waitFor({ state: 'hidden' })
}

async function selectAPI(page, form, trial) {
  const source = label(form, 'AI source')
  const model = label(form, 'AI model')
  assert.equal(await model.inputValue(), 'Local rules')
  await click(form, 'Refresh models')
  const [probe] = await Promise.all([
    page.waitForResponse(origin + '/api/source-status'),
    source.selectOption({ label: trial.cli }),
  ])
  assert(probe.ok())
  const status = await probe.json()
  assert.equal(status.signedIn, false)
  await form.getByText(status.detail, { exact: false }).waitFor()
  assert((await form.getByRole('status').innerText()).includes(status.version))
  assert(await button(form, 'Create company').isDisabled())
  await click(form, 'Use ' + trial.api + ' API')
  assert.equal(await source.inputValue(), trial.source)
  const credentials = label(form, 'Credentials')
  assert.equal(await credentials.inputValue(), 'env')
  if (trial.mode === 'session') {
    await credentials.selectOption({ label: 'Session key' })
    const key = label(form, 'API key')
    assert(await key.evaluate((el) => el.type === 'password' && !el.form && !el.name))
    await key.fill(trial.key)
    await checkStorage(page)
  }
  await click(form, 'List models')
  await model.selectOption(trial.model)
  assert.equal(await model.locator('option').count(), 2)
  if (trial.mode === 'session') assert.equal(await label(form, 'API key').inputValue(), '')
  await form.getByText(/one billed cloud request/).waitFor()
}

async function create(page, trial, calls) {
  const form = page.getByRole('dialog', { name: 'New company', exact: true })
  const native = trial.mode === 'plan'
  const before = calls.slice()
  await label(form, 'Company template').selectOption({ label: 'Writing team' })
  await label(form, 'Company name').fill('Test ' + trial.source)
  await label(form, 'Your name').fill('Sam')
  for (let step = 0; step < 3; step++) await click(form, 'Next')
  const source = label(form, 'AI source')
  const createButton = button(form, 'Create company')
  await page.waitForFunction(() => document.querySelector('select[aria-label="AI source"]')?.value)
  assert.deepEqual(await source.locator('option').allTextContents(), [
    'Local rules & Ollama', 'Codex CLI', 'Claude Code', 'OpenAI API', 'Anthropic API (Claude)',
  ])
  assert.equal(await source.inputValue(), native ? trial.source : 'ollama')
  assert.deepEqual(calls, before, 'Sign-in discovery must not consume usage.')
  if (native) {
    const model = label(form, 'AI model')
    assert.equal(await model.inputValue(), '')
    await form.getByText(/plan limits apply/).waitFor()
    assert.equal(await model.locator('option').count(), 5)
    await click(form, trial.source === 'codex' ? 'Regular next-two' : 'Regular sonnet')
    assert.equal(await model.inputValue(), trial.source === 'codex' ? 'next-two' : 'sonnet')
    if (trial.model === 'default') await model.selectOption('')
    assert.deepEqual(calls, before)
  } else {
    await selectAPI(page, form, trial)
    assert.deepEqual(calls, [...before, trial.source + ':list'])
  }
  assert(await createButton.isDisabled())
  const [response] = await Promise.all([
    page.waitForResponse(origin + '/api/source-test'),
    click(form, 'Test and use'),
  ])
  assert(response.ok())
  const tested = await response.json()
  assert.equal(tested.inputTokens, 18)
  assert.equal(tested.outputTokens, 7)
  assert.equal(tested.model.split('@')[0], trial.source + '+' + trial.mode + '/' + trial.model)
  assert.match(tested.model, /@[0-9a-f]{64}$/)
  await form.getByText(/Test passed/).waitFor()
  assert(await createButton.isEnabled())
  const develop = form.getByRole('checkbox', { name: /Develop profiles with AI/ })
  if (!native) assert(!(await develop.isChecked()))
  await develop.uncheck()
  const independent = form.getByRole('checkbox', { name: /Start independent work/ })
  assert.equal(await independent.isChecked(), native)
  await independent.uncheck()
  await checkStorage(page)
  await createButton.click()
  await form.waitFor({ state: 'hidden' })
  await page.getByRole('navigation').getByRole('button', { name: /Marco/ }).waitFor()
  return tested.model
}

async function run() {
  const { chromium } = await import('playwright')
  const { tsImport } = await import('tsx/esm/api')
  const { unlock } = await tsImport('../src/browser/backup.ts', import.meta.url)
  const home = mkdtempSync(join(tmpdir(), 'Agent Office sources — '))
  const runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
    env: { AO_HOME: home, AO_PORT: port, AO_SOURCE_TRIAL: '1', OPENAI_API_KEY: trials[0].key },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  })
  const exit = once(runner, 'exit')
  const calls = [], errors = []
  runner.on('message', (message) => calls.push(message))
  let browser
  try {
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
      exit.then(() => { throw Error('Source runner failed to start.') }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    assert(url.hash.startsWith('#ticket='))
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      const req = route.request()
      const target = new URL(req.url())
      if (target.origin !== origin) {
        errors.push('Unexpected external browser request.')
        return route.abort()
      }
      if (hasKey(req.url()) || (target.pathname !== '/api/source-models' && hasKey(req.postData() ?? '')))
        errors.push('A key escaped the model list request.')
      return route.continue()
    })
    await page.goto(url.href)
    for (const trial of [...plans, ...trials]) {
      writeFileSync(join(home, 'accounts'), trial.mode === 'plan' ? trial.source : 'none')
      if (trial !== plans[0]) await fileMenu(page, 'New company…')
      const model = await create(page, trial, calls)
      await backup(page, unlock, model)
      if (trial.source === 'codex') await checkPlanReset(page, home, calls)
      await checkStorage(page)
      assert.deepEqual(errors, [])
      console.log('Verified', trial.source, trial.model, trial.mode, 'CLI status, model test, employees and backup')
    }
    assert.deepEqual(calls, [
      'codex:test', 'codex:limited', 'codex:restored', 'codex:chat',
      'claude:test', 'openai:list', 'openai:test', 'anthropic:list', 'anthropic:test',
    ])
    console.log('PASS', browser.version(), 'local runner with offline provider fixtures')
  } finally {
    await browser?.close()
    runner.kill()
    await exit
    rmSync(home, { recursive: true, force: true })
  }
}

if (process.env.AO_SOURCE_TRIAL === '1') fixture()
else await run()
