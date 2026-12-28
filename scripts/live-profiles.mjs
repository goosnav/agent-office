// Explicit live acceptance after building the desktop app, using local llama3.2:1b.
// Two employee briefs, then one normal question after a cold restart.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const port = '43998'
const origin = `http://127.0.0.1:${port}`
const tag = 'llama3.2:1b'
const writer = 'E-101'
const editor = 'E-102'
const employees = [writer, editor]
const question = 'What is the current bulletin code in your role brief? Answer with the code only.'

// In the disposable runner only, cap each prompt before forwarding the real
// unmodified request to Ollama. Never generate test answers or retry.
function guard(phase) {
  assert(process.send && ['profiles', 'ask'].includes(phase))
  const allowed = new Set(phase === 'profiles' ? ['Marco', 'Julian'] : ['Ask'])
  const send = globalThis.fetch.bind(globalThis)
  globalThis.fetch = async (url, options) => {
    const api = 'http://127.0.0.1:11434/api/'
    if (url === api + 'tags') return send(url, options)
    assert.equal(url, api + 'generate')
    const { prompt, model } = JSON.parse(options.body)
    assert.equal(model, tag)
    const profile = prompt.includes('Draft a role brief.')
    assert.equal(profile, phase === 'profiles')
    const name = profile ? /You are "(Marco|Julian)"/.exec(prompt)?.[1] : 'Ask'
    assert(allowed.delete(name), 'Unexpected extra generation or unknown employee')
    if (!profile) assert(prompt.includes(question) && prompt.includes(process.env.AO_PROFILE_NOTE))
    process.send({ prompt })
    return send(url, options)
  }
}

const label = (scope, name) => scope.getByLabel(name, { exact: true })
const click = (scope, name) => scope.getByRole('button', { name, exact: true }).click()
const read = (path) => readFileSync(path, 'utf8')

async function create(page) {
  const form = page.getByRole('dialog', { name: 'New company', exact: true })
  await label(form, 'Company template').selectOption({ label: 'Writing team' })
  await label(form, 'Company name').fill('Morning Edition')
  await label(form, 'Your name').fill('John')
  await click(form, 'Next')
  await click(form, 'Next')
  const team = {}
  const people = label(form, 'Employee')
  assert.equal(await people.locator('option').count(), employees.length)
  for (const [index, id] of employees.entries()) {
    await people.selectOption({ index })
    const name = await label(form, 'Name').inputValue()
    const charter = await label(form, 'Job description').inputValue()
    assert(name && charter)
    team[id] = { name, charter }
  }
  await click(form, 'Next')
  await label(form, 'AI source').selectOption('ollama')
  await label(form, 'AI model').selectOption({ label: tag })
  const develop = form.getByRole('checkbox', { name: /Develop profiles with AI/ })
  assert((await develop.isEnabled()) && (await develop.isChecked()), 'Profile drafting must default on')
  await form.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
  await click(form, 'Create company')
  await form.waitFor({ state: 'hidden' })
  return team
}

async function employee(page, name, action) {
  await page
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(name) })
    .click()
  const panel = page.getByRole('complementary')
  await click(panel, action)
  return panel
}

async function run() {
  const { chromium } = await import('playwright')
  const home = mkdtempSync(join(tmpdir(), 'Agent Office live roles — '))
  const role = (id) => join(home, 'companies', 'company-001', 'desks', id, 'role.md')
  const errors = [],
    calls = []
  const code = 'CEDAR-' + randomInt(1000, 10000)
  const note = 'Current bulletin code: ' + code
  let browser, runner, exited, page, company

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

  async function launch(phase) {
    runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
      env: { AO_HOME: home, AO_PORT: port, AO_PROFILE_TRIAL: phase, AO_PROFILE_NOTE: note },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    runner.on('message', ({ prompt }) => calls.push(prompt))
    exited = once(runner, 'exit')
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
      exited.then(() => {
        throw Error('Profile runner exited before startup.')
      }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    assert(url.hash.startsWith('#ticket='))
    page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.goto(url.href)
  }

  async function snapshot() {
    assert.equal(runner.exitCode, null)
    assert.deepEqual(errors, [])
    const c = await page.evaluate(async (id) => {
      const session = sessionStorage.getItem('office-session')
      const result = await fetch('/api/snapshot?company=' + encodeURIComponent(id), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session },
        body: '{}',
        signal: AbortSignal.timeout(12000),
      })
      if (!result.ok) throw Error('Snapshot failed: ' + result.status)
      return result.json()
    }, company)
    assert.equal(c.id, company)
    return c
  }

  async function wait(profile) {
    const expected = profile ? 2 : 3
    const deadline = Date.now() + (profile ? 200000 : 100000)
    while (Date.now() < deadline) {
      const c = await snapshot()
      assert(c.turns.length <= expected, 'Extra turn')
      for (const m of c.memos)
        if (m.state) assert(['waiting', 'running', 'answered'].includes(m.state), m.failure ?? m.state)
      if (c.turns.length === expected && c.turns.every((t) => t.status === 'verified')) {
        assert.equal(calls.length, expected)
        assert.equal(new Set(c.turns.map((t) => t.lease)).size, expected)
        for (const t of c.turns)
          assert(
            t.model.startsWith(tag + '@') &&
              t.hold.tokens === (c.memos.find(m=>m.id===t.work)?.profile ? 8704 : 2368) &&
              t.input > 0 &&
              t.input <= 8192 &&
              t.output > 0 &&
              t.output <= 512,
          )
        assert.equal(c.memos.length, 2 * expected)
        await page.getByText('Synced · Rev ' + c.revision, { exact: true }).waitFor()
        return c
      }
      await delay(250)
    }
    throw Error('Timed out waiting for the employee replies.')
  }

  try {
    browser = await chromium.launch()
    await launch('profiles')
    // Delay the first poll to reproduce a click that crosses the first
    // model reservation. Send every command, including retries, unchanged.
    const release = Promise.withResolvers()
    const submissions = []
    let syncing = false
    await page.route('**/api/snapshot?*', async (route) => {
      if (!syncing && route.request().url().endsWith('&revision=1')) {
        await release.promise
      }
      await route.continue()
    })
    page.on('request', (request) => {
      if (!request.url().endsWith('/api/command')) return
      const envelope = request.postDataJSON()
      if (envelope.command.type === 'background') {
        syncing = true
        submissions.push(envelope)
      }
    })
    const team = await create(page)
    company = await label(page, 'Company').inputValue()
    try {
      const end = Date.now() + 15000
      while (!calls.length && Date.now() < end) await delay(50)
      assert.equal(calls.length, 1)
      await click(page.locator('header.menus'), 'File')
      await click(page.locator('header.menus'), 'Keep working after close')
      await page.getByText('Background on', { exact: true }).waitFor()
      assert.deepEqual(
        submissions.map((s) => s.expected),
        [1, 2],
      )
      assert.equal(submissions[0].request, submissions[1].request)
      console.log('Refreshed over the first profile reservation with the same request ID.')
    } finally {
      release.resolve()
    }
    console.log('Live role trial', browser.version(), tag)
    const first = await wait(true)
    const briefs = new Map()
    for (const id of employees) {
      const person = first.employees.find((e) => e.id === id)
      const request = first.memos.find((m) => m.profile && m.recipient === id)
      assert.equal(request.state, 'answered')
      const reply = first.memos.find((m) => m.replyTo === request.id)
      const turn = first.turns.find((t) => t.work === request.id)
      assert.equal(reply.author, id)
      assert.equal(turn.employee, id)
      assert.equal(person.charter, team[id].charter)
      assert.equal(person.name, team[id].name)
      console.log(id, person.name, turn.input, 'in', turn.output, 'out', '\n' + reply.body)
      const generated = read(role(id))
      assert.equal(generated, reply.body)
      assert(
        calls.some(
          (p) => p.includes(JSON.stringify(person.charter)) && p.includes(JSON.stringify(person.name)),
        ),
      )
      for (const heading of ['Role', 'Objective', 'Boundaries', 'Relationships'])
        assert(generated.includes(heading), heading)
      briefs.set(id, reply.body)
    }
    assert.equal(new Set(briefs.values()).size, 2)
    for (const [id, brief] of briefs) {
      const panel = await employee(page, team[id].name, 'Manage')
      const details = panel.locator('details').filter({ hasText: 'AI role brief' })
      await details.locator('summary').click()
      await details.locator('pre').waitFor()
      assert.equal(await details.locator('pre').textContent(), brief)
      const charter = panel.getByRole('textbox', { name: /^Job description/ })
      assert.equal(await charter.inputValue(), team[id].charter)
    }
    await stop()
    const edited = read(role(writer)).trimEnd() + '\n' + note + '\n'
    writeFileSync(role(writer), edited)
    writeFileSync(join(role(writer), '..', 'context.md'), 'Ordinary information about our shelves.\n'.repeat(2000))
    writeFileSync(join(role(writer), '..', 'job.md'), 'Optional material.\n'.repeat(9000))
    await launch('ask')
    assert.equal(await label(page, 'Company').inputValue(), company)
    const reopened = await snapshot()
    assert.deepEqual(reopened.turns, first.turns)
    assert.deepEqual(reopened.memos, first.memos)
    assert.equal(read(role(writer)), edited)
    const panel = await employee(page, team[writer].name, 'Talk')
    await label(panel, 'Message').fill(question)
    await click(panel, 'Send')
    const last = await wait(false)
    const ask = last.memos.find((m) => m.body === question)
    assert.equal(ask.state, 'answered')
    const answer = last.memos.find((m) => m.replyTo === ask.id)
    assert.equal(answer.author, writer)
    assert(answer.body.trim())
    const turn = last.turns.find((t) => t.work === ask.id)
    assert.equal(turn.employee, writer)
    console.log('After restart', turn.input, 'in', turn.output, 'out', note, '·', answer.body)
    assert(answer.body.includes(code), 'Model did not reproduce the exact code from role.md')
    assert.equal(read(role(writer)), edited)
    await delay(1200)
    assert.equal((await snapshot()).revision, last.revision)
    assert(calls[2].includes(note) && !calls[2].includes(JSON.stringify(edited.trim())), 'Only the relevant excerpt should be loaded.')
    assert(Buffer.byteLength(calls[2])<1600, 'Optional desk files crowded out Talk')
    assert.equal(calls.length, 3)
    console.log(
      'PASS · Two distinct AI briefs, original charters, Manage, cold restart and one metered question with the edited role in its prompt.',
    )
  } catch (error) {
    if (page && !page.isClosed())
      console.error(
        (
          await page
            .locator('body')
            .innerText({ timeout: 1200 })
            .catch(() => '')
        ).slice(-1000),
      )
    throw error
  } finally {
    await stop()
    await browser?.close()
    rmSync(home, { recursive: true, force: true })
  }
}

if (process.env.AO_PROFILE_TRIAL) guard(process.env.AO_PROFILE_TRIAL)
else await run()
