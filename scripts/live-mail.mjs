// Run node scripts/live-mail.mjs against a built app and local llama3.2:1b.
// Internal mail only. No external accounts, delivery services or tools.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const port = '43982'
const origin = `http://127.0.0.1:${port}`
const tag = 'llama3.2:1b'
const owner = 'E-01',
  primary = 'E-101',
  copied = 'E-102'
const subject = 'Morning delivery'
const confirmation = 'Thank you. The warehouse clerk will meet the truck.'

// In the isolated runner block all fetches except local model discovery and
// one unmodified generation for this specific message. Never fake its reply.
function guard() {
  const send = globalThis.fetch.bind(globalThis)
  const api = 'http://127.0.0.1:11434/api/'
  let used = false
  globalThis.fetch = async (url, options) => {
    if (url === `${api}tags`) return send(url, options)
    assert.equal(url, `${api}generate`)
    assert(!used, 'Unexpected additional generation')
    used = true
    const request = JSON.parse(options.body)
    assert.equal(request.model, tag)
    assert(request.prompt.includes('You are Miles') && request.prompt.includes(process.env.AO_MAIL_TRIAL))
    assert(request.prompt.includes(subject))
    assert.equal(request.options.num_predict, 512)
    assert(!request.tools)
    process.send({ model: request.model })
    return send(url, options)
  }
}

const label = (scope, name) => scope.getByLabel(name, { exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const synced = (page, revision) => page.getByText(`Synced · Rev ${revision}`, { exact: true }).waitFor()
const requestReply = (panel) => panel.getByRole('checkbox', { name: /Request a reply/ })

async function create(page) {
  const form = page.getByRole('dialog', { name: 'New company', exact: true })
  await label(form, 'Company template').selectOption({ label: 'Inventory team' })
  await label(form, 'Company name').fill('Cedar Warehouse')
  await label(form, 'Your name').fill('Peter')
  for (let i = 0; i < 3; i++) await click(form, 'Next')
  await label(form, 'AI source').selectOption('ollama')
  await label(form, 'AI model').selectOption({ label: tag })
  await form.getByRole('checkbox', { name: /Develop profiles with AI/ }).uncheck()
  await form.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
  await click(form, 'Create company')
  await synced(page, 1)
  await click(page, '2D office')
  return label(page, 'Company').inputValue()
}

async function snapshot(page, company) {
  return page.evaluate(async (id) => {
    const session = sessionStorage.getItem('office-session')
    const res = await fetch(`/api/snapshot?company=${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) throw Error('Runner snapshot failed.')
    return res.json()
  }, company)
}

async function delivered(page, company, count) {
  const deadline = Date.now() + (count === 2 ? 100000 : 12000)
  while (Date.now() < deadline) {
    const c = await snapshot(page, company)
    assert(c.turns.length <= 1 && c.memos.length <= count, 'Extra turn or message')
    const first = c.memos[0]
    if (first) assert(['waiting', 'running', 'answered'].includes(first.state), first.failure ?? first.state)
    if (c.memos.length === count) {
      await synced(page, c.revision)
      return c
    }
    await delay(250)
  }
  throw Error('Timed out waiting for the internal email.')
}

function deliveredFiles(home, c) {
  const desk = (id, m) => join(home, 'companies', 'company-001', 'desks', id, 'messages', `${m.id}.txt`)
  for (const m of c.memos) {
    const participants = [m.author, m.recipient, ...m.mail.cc]
    const expected = readFileSync(desk(m.author, m), 'utf8')
    assert(expected.includes(`From ${m.author}`) && expected.includes(`To ${m.recipient}`))
    assert(expected.includes(m.mail.subject) && expected.endsWith(`\n\n${m.body}\n`))
    if (m.mail.cc.length) assert(expected.includes(`Cc ${copied}`))
    if (m.mail.parent) assert(expected.includes(`Reply to ${m.mail.parent}`))
    for (const id of [owner, primary, copied]) {
      if (participants.includes(id)) assert.equal(readFileSync(desk(id, m), 'utf8'), expected)
      else assert(!existsSync(desk(id, m)), 'A private reply leaked to a copied employee')
    }
  }
}

async function run() {
  const { chromium } = await import('playwright')
  const home = mkdtempSync(join(tmpdir(), 'Agent Office internal mail — '))
  const code = `CEDAR-${randomInt(1000, 10000)}`
  const body = `The delivery code for the morning truck is ${code}. Please reply with this exact delivery code.`
  const errors = [],
    calls = []
  const runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
    env: { AO_HOME: home, AO_PORT: port, AO_MAIL_TRIAL: code },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  })
  runner.on('message', ({ model }) => calls.push(model))
  const exit = once(runner, 'exit')
  let browser, page
  try {
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
      exit.then(() => {
        throw Error('Mail runner stopped before startup.')
      }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    assert(url.hash.startsWith('#ticket='))
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      const target = new URL(route.request().url())
      if (target.origin !== origin) return route.abort()
      if (target.pathname === '/api/source-status')
        return route.fulfill({ json: { installed: false, signedIn: null, detail: 'Unavailable' } })
      if (target.pathname.startsWith('/api/source-') || target.pathname.includes('smtp')) {
        errors.push('Unexpected external source request')
        return route.abort()
      }
      if (
        target.pathname === '/api/command' &&
        !['create', 'mail'].includes(route.request().postDataJSON().command.type)
      ) {
        errors.push('Unexpected company command')
        return route.abort()
      }
      return route.continue()
    })
    await page.goto(url.href)
    const company = await create(page)
    const rail = page.getByRole('navigation', { name: 'Directory' })
    const panel = page.getByRole('complementary', { name: 'Inspector' })
    await click(rail, 'Mail')
    await click(panel, 'New')
    await label(panel, 'To').selectOption(primary)
    await panel.getByText('Cc', { exact: true }).click()
    await panel.getByRole('checkbox', { name: /Julian/ }).check()
    await label(panel, 'Subject').fill(subject)
    await label(panel, 'Message').fill(body)
    await requestReply(panel).check()
    // Keep this isolated acceptance probe to its single requested reply.
    const checkForWork = panel.getByRole('checkbox', { name: /check for work/ })
    assert(await checkForWork.isChecked())
    await checkForWork.uncheck()
    await click(panel, 'Send')
    await panel.getByText(body, { exact: true }).waitFor()
    const first = await delivered(page, company, 2)
    const [outgoing, incoming] = first.memos
    assert.equal(outgoing.body, body)
    assert.deepEqual(outgoing.mail, { cc: [copied], subject })
    assert.deepEqual([outgoing.author, outgoing.recipient, outgoing.state], [owner, primary, 'answered'])
    assert.deepEqual([incoming.author, incoming.recipient, incoming.replyTo], [primary, owner, outgoing.id])
    assert.deepEqual(incoming.mail, { cc: [], parent: outgoing.id, subject })
    const [turn] = first.turns
    assert.deepEqual(calls, [tag])
    assert.equal(turn.work, outgoing.id)
    assert.equal(turn.employee, primary)
    assert.equal(turn.status, 'verified')
    assert(turn.model.startsWith(`${tag}@`) && turn.hold.tokens === 8704)
    assert(turn.input > 0 && turn.input <= 8192 && turn.output > 0 && turn.output <= 512)
    assert.equal(turn.response, incoming.body)
    assert(incoming.body.includes(code), 'Reply omitted the fresh delivery code: '+incoming.body)
    console.log('Verified reply', code, turn.input, 'in', turn.output, 'out', incoming.body)
    deliveredFiles(home, first)
    await click(panel, 'Sent')
    await panel.getByRole('button', { name: new RegExp(subject) }).click()
    await panel.getByText(body, { exact: true }).waitFor()
    await click(panel, 'Inbox')
    await panel.getByRole('button', { name: new RegExp(subject) }).click()
    await panel.getByText(incoming.body, { exact: true }).waitFor()
    await click(panel, 'Reply')
    assert.equal(await label(panel, 'To').inputValue(), primary)
    await label(panel, 'Message').fill(confirmation)
    await requestReply(panel).uncheck()
    await checkForWork.uncheck()
    await click(panel, 'Send')
    const final = await delivered(page, company, 3)
    const ack = final.memos[2]
    assert.equal(ack.body, confirmation)
    assert.deepEqual([ack.author, ack.recipient, ack.mail.parent], [owner, primary, incoming.id])
    assert.deepEqual(ack.mail.cc, [])
    deliveredFiles(home, final)
    for (const name of ['Miles', 'Julian']) {
      await rail.getByRole('button', { name: new RegExp(name) }).click()
      await click(panel, 'Talk')
      await button(panel, 'Send').waitFor()
      assert.equal(await panel.getByRole('button', { name: /^Ask |^Send internally$/ }).count(), 0)
      const visible = await panel.innerText()
      for (const value of [code, subject, confirmation])
        assert(!visible.includes(value), 'Mail leaked into Talk')
    }
    await page.reload()
    await synced(page, final.revision)
    const reopened = await snapshot(page, company)
    assert.deepEqual(reopened.memos, final.memos)
    assert.deepEqual(reopened.turns, first.turns)
    assert.deepEqual(calls, [tag])
    assert.deepEqual(errors, [])
    console.log(
      'Passed internal mail, CC isolation, one local model turn, private reply, desk copies and Talk separation.',
    )
  } catch (error) {
    if (page && !page.isClosed())
      console.error(
        (
          await page
            .locator('body')
            .innerText({ timeout: 1200 })
            .catch(() => '')
        ).slice(-900),
      )
    throw error
  } finally {
    try {
      await browser?.close()
    } finally {
      runner.kill()
      await exit
      rmSync(home, { recursive: true, force: true })
    }
  }
}

if (process.env.AO_MAIL_TRIAL) guard()
else await run()
