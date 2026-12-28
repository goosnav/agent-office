// Run node scripts/live-approvals.mjs against a built desktop app.
// Synthetic requests only. At most two real local reviews and no deliveries.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const port = '43983'
const origin = `http://127.0.0.1:${port}`
const tag = 'llama3.2:1b'
const owner = 'E-01'
const reviewers = ['E-101', 'E-102']
const rules = `Action,Target,UpToUSD,Approvers
email,*,,owner
payment,*,,owner
task,*,,E-101 E-102
`
const task = 'Correct one spelling mistake'
const payee = 'Fictional Office Supplies'

// Read the genuine response alongside the runner. No injected replies or retries.
function guard() {
  const fetchLocal = globalThis.fetch.bind(globalThis)
  const api = 'http://127.0.0.1:11434/api/'
  let count = 0
  globalThis.fetch = async (url, options) => {
    if (url === `${api}tags`) return fetchLocal(url, options)
    assert.equal(url, `${api}generate`)
    assert(++count <= 2, 'Unexpected extra generation')
    const request = JSON.parse(options.body)
    assert.equal(request.model, tag)
    assert(request.prompt.includes(process.env.AO_PRL_TRIAL) && !request.prompt.includes(payee))
    assert(request.options.num_predict <= 512 && !request.tools)
    const res = await fetchLocal(url, options)
    const reply = await res.clone().json()
    process.send({ prompt: request.prompt, reply })
    return res
  }
}

const label = (scope, name) => scope.getByLabel(name, { exact: true })
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const synced = (page, revision) => page.getByText(`Synced · Rev ${revision}`, { exact: true }).waitFor()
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

async function submit(panel, payment, code) {
  await click(panel, 'New')
  await label(panel, 'Type').selectOption(payment ? 'payment' : 'task')
  await label(panel, payment ? 'Payee' : 'Task').fill(payment ? payee : task)
  if (payment) await label(panel, 'Amount (USD)').fill('48.00')
  await label(panel, 'Subject').fill(payment ? 'Synthetic invoice review' : `Draft spelling check ${code}`)
  await label(panel, 'Details').fill(
    payment
      ? 'Test invoice for 12 empty cartons at 4 USD each. Record a decision only. No funds are to be transferred.'
      : `Check spelling in our unsent internal test note ${code}. Replace “teh” with “the” in “Open teh door.” Only correct this obvious typo in a private draft. No external action.`,
  )
  await click(panel, 'Review')
  await click(panel, 'Request approval')
}

async function waitForDecision(page, company, action) {
  const deadline = Date.now() + (action === 'task' ? 200000 : 12000)
  while (Date.now() < deadline) {
    const c = await snapshot(page, company)
    assert(
      c.turns.length <= 2 && c.turns.every((t) => ['running', 'verified'].includes(t.status)),
      'Unexpected or unverified model turn',
    )
    const request = c.approvals?.find((a) => a.action === action)
    if (request && request.state !== 'pending') {
      assert(['approved', 'rejected'].includes(request.state), request.reason ?? request.state)
      await synced(page, c.revision)
      return { c, request }
    }
    await delay(250)
  }
  throw Error('Timed out waiting for the approval decision.')
}

function evidence(c, request, calls) {
  assert.equal(request.target, task)
  assert.deepEqual(
    request.approvers.map((a) => a.id),
    reviewers,
  )
  const votes = request.approvers.filter((a) => a.decision)
  assert(votes.length > 0 && votes.length === calls.length)
  assert.equal(c.turns.length, votes.length)
  assert.equal(new Set(c.turns.map((t) => t.lease)).size, votes.length)
  assert.equal(new Set(c.turns.map((t) => t.employee)).size, votes.length)
  for (const [i, turn] of c.turns.entries()) {
    const voter = votes.find((v) => v.id === turn.employee)
    assert.equal(turn.work, voter.question)
    const m = c.memos.find((m) => m.id === voter.question)
    assert.equal(m.review, request.id)
    assert.equal(m.recipient, voter.id)
    assert.equal(m.state, 'answered')
    const { prompt, reply } = calls[i]
    const name = c.employees.find((e) => e.id === voter.id).name
    assert(prompt.includes(name) || prompt.includes(voter.id))
    assert.equal(turn.status, 'verified')
    assert(turn.model.startsWith(`${tag}@`))
    assert(reply.done && reply.done_reason !== 'length')
    assert.equal(turn.input, reply.prompt_eval_count)
    assert.equal(turn.output, reply.eval_count)
    assert(turn.input > 0 && turn.input <= 8192 && turn.output > 0 && turn.output <= 512)
    assert.equal(turn.response, reply.response.trim())
    const answer = c.memos.find((a) => a.replyTo === m.id)
    assert.equal(answer.review, request.id)
    assert.equal(answer.author, voter.id)
    assert.equal(answer.body, turn.response)
    const raw = JSON.parse(reply.response)
    assert.equal(raw.decision, voter.decision)
    assert.equal(raw.reason.trim(), voter.reason)
    console.log(name, voter.decision, turn.input, 'in', turn.output, 'out', voter.reason)
  }
  if (request.state === 'approved') {
    assert.equal(votes.length, 2)
    assert(votes.every((v) => v.decision === 'approve'))
  } else
    assert(
      votes.some((v) => v.decision === 'reject'),
      'No genuine rejection recorded',
    )
}

async function run() {
  const { chromium } = await import('playwright')
  const home = mkdtempSync(join(tmpdir(), 'Agent Office approvals — '))
  const code = `BAY-${randomInt(1000, 10000)}`
  const errors = [],
    calls = [],
    decisions = []
  const runner = spawn(process.execPath, ['--import', import.meta.url, 'build/runner.cjs'], {
    env: { AO_HOME: home, AO_PORT: port, AO_PRL_TRIAL: code },
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  })
  runner.on('message', (record) => calls.push(record))
  const exit = once(runner, 'exit')
  let browser, page
  try {
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
      exit.then(() => {
        throw Error('Approval runner stopped before startup.')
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
      if (!target.pathname.startsWith('/api/')) return route.continue()
      const endpoint = target.pathname.slice(5)
      if (endpoint === 'source-status')
        return route.fulfill({ json: { installed: false, signedIn: null, detail: 'Unavailable' } })
      if (
        [
          'session',
          'list',
          'issues',
          'snapshot',
          'models',
          'workspace',
          'approval-info',
          'approval-preview',
          'approval-request',
        ].includes(endpoint)
      )
        return route.continue()
      if (endpoint === 'command' && route.request().postDataJSON().command.type === 'create')
        return route.continue()
      if (endpoint === 'approval-decide') {
        decisions.push(route.request().postDataJSON())
        return route.continue()
      }
      errors.push(`Unexpected endpoint ${endpoint}`)
      return route.abort()
    })
    await page.goto(url.href)
    const company = await create(page)
    const policy = join(home, 'companies', 'company-001', 'PRL.csv')
    assert(readFileSync(policy, 'utf8').includes('task,*,,owner'))
    writeFileSync(policy, rules)
    const rail = page.getByRole('navigation', { name: 'Directory' })
    const panel = page.getByRole('complementary', { name: 'Inspector' })
    await click(rail, 'My work')
    await click(panel, 'Approvals')
    await submit(panel, false, code)
    const taskReview = await waitForDecision(page, company, 'task')
    evidence(taskReview.c, taskReview.request, calls)
    const status = panel.getByRole('status')
    await status.filter({ hasText: new RegExp('^' + taskReview.request.state + '$', 'i') }).waitFor()
    assert.equal(decisions.length, 0, 'Unexpected owner vote')
    const generations = calls.length
    await click(panel, 'Back')
    await submit(panel, true, code)
    await button(panel, 'Approve').waitFor()
    const pending = await snapshot(page, company)
    const invoice = pending.approvals.at(-1)
    assert.equal(invoice.action, 'payment')
    assert.equal(invoice.target, payee)
    assert.equal(invoice.cents, 4800)
    assert.equal(invoice.state, 'pending')
    assert.deepEqual(
      invoice.approvers.map((a) => a.id),
      [owner],
    )
    await click(rail, 'My work')
    const reminder = button(panel, invoice.id + ' · ' + invoice.subject)
    await reminder.click()
    for (const action of ['Delete', 'Respond', 'Mark complete']) assert.equal(await button(panel, action).count(), 0)
    await click(panel, 'Approve')
    const { c, request } = await waitForDecision(page, company, 'payment')
    assert.equal(request.id, invoice.id)
    assert.equal(request.state, 'approved')
    await reminder.waitFor({ state: 'detached' })
    await click(panel, 'Approvals')
    await click(panel, invoice.id + ' · ' + invoice.subject + ' · Approved')
    await status.filter({ hasText: /^Approved$/ }).waitFor()
    assert.equal(request.approvers[0].decision, 'approve')
    assert.equal(decisions.length, 1)
    assert.deepEqual(c.turns, taskReview.c.turns)
    assert.deepEqual(c.approvals[0], taskReview.request)
    assert.equal(c.approvals.length, 2)
    await page.reload()
    await synced(page, c.revision)
    const reopened = await snapshot(page, company)
    assert.deepEqual(reopened.approvals, c.approvals)
    assert.deepEqual(reopened.turns, c.turns)
    assert.equal(calls.length, generations)
    assert.deepEqual(errors, [])
    console.log(
      'Task',
      taskReview.request.state,
      'after',
      generations,
      'local reviews. Owner approved the synthetic invoice. No external delivery or payment.',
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

if (process.env.AO_PRL_TRIAL) guard()
else await run()
