// Run node --import tsx scripts/initiative-ui.ts after building. All model
// outputs and HTTP calls are fixtures, the commands use the real reducer.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve, sep } from 'node:path'
import { chromium } from 'playwright'
import { approvalStep } from '../src/core/approvals'
import { commit } from '../src/core/company'
import { personnelSource } from '../src/core/personnel'
import { staffingReview } from '../src/core/staffing'
import { analysts } from '../src/core/team'
import { summary } from '../src/core/transaction'
import { EnvelopeSchema } from '../src/core/types'

const id = randomUUID()
const model = `fixture:1b@${'a'.repeat(64)}`
function legacy(model: string) {
  return commit(
    undefined,
    id,
    {
      type: 'create',
      name: 'Dispatch',
      owner: 'Chris',
      positions: 16,
      zone: 'UTC',
      model,
      people: analysts.map((p) => ({ ...p, model })),
    },
    Date.now(),
    randomUUID(),
  )
}
let c = legacy(model)
function step(command: Parameters<typeof commit>[2]) {
  c = commit(c, id, command, Date.now(), randomUUID())
}
function answer(work: string, output: string) {
  const lease = randomUUID()
  step({ type: work.startsWith('M-') ? 'answer' : 'claim', id: work, lease })
  step({ type: 'finish', lease, output, inputTokens: 400, outputTokens: 40 })
  return lease
}

const root = resolve('dist')
const origin = process.env.AO_PREVIEW ?? 'http://127.0.0.1:43973'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(6000)
const rail = page.getByRole('navigation', { name: 'Directory' })
const panel = page.getByRole('complementary', { name: 'Inspector' })
const open = (name: string) => rail.getByRole('button', { name, exact: true }).click()
const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
const field = (name: string) => panel.getByLabel(name, { exact: true })
const checks = panel.getByRole('checkbox', { name: /check for work/ })
const seen = (text: string | RegExp) => panel.getByText(text, { exact: true }).waitFor()

const top = page.locator('header.menus')
const toolbar = (name: string) => top.getByRole('button', { name, exact: true })
const homeButton = (name: string) =>
  page.getByRole('region', { name: 'Company home' }).getByRole('button', { name, exact: true })
const independent = panel.getByRole('checkbox', { name: /Independent work/ })
const ready = () => page.getByText(/Synced · Rev /).waitFor()

async function verifyActivation() {
  c = legacy(model)
  step({ type: 'pause', value: true })
  await page.reload()
  await toolbar('Activate').waitFor()
  assert.equal(c.initiative, undefined)
  assert.equal(c.memos.length, 0)
  await toolbar('Activate').click()
  await toolbar('Stop').waitFor()
  assert.equal(c.background, false)
  assert.equal(c.initiative, true)
  assert.equal(c.memos.filter((m) => m.context?.kind === 'briefing').length, 2)
  await page.getByText(/2 briefings queued/).waitFor()
  await rail.getByText('Briefing queued').first().waitFor()
  if (process.env.AO_SHOTS) await page.screenshot({ path: '/tmp/ao-briefing.png' })
  await open('Server Rack')
  assert(await independent.isChecked())
  if (process.env.AO_SHOTS) await page.screenshot({ path: '/tmp/ao-work-toggle.png' })
  await independent.click()
  await page.getByText(/2 briefings queued/).waitFor({ state: 'hidden' })
  assert.equal(c.initiative, false)
  assert(c.memos.every((m) => m.state === 'canceled'))
  await toolbar('Stop').click()
  await toolbar('Activate').click()
  await toolbar('Stop').waitFor()
  assert.equal(c.initiative, false)
  assert(!(await independent.isChecked()))
  await toolbar('Agent Office home').click()
  await homeButton('Activate Dispatch').click()
  await homeButton('Stop Dispatch').waitFor()
  assert.equal(c.background, true)
  assert.equal(c.initiative, false)

  c = legacy(`codex+plan/fixture@${'c'.repeat(64)}`)
  await page.reload()
  await homeButton('Activate all').click()
  await homeButton('Stop all').waitFor()
  assert.equal(c.initiative, true)
  assert.equal(c.memos.length, 2)
  await homeButton('Open Dispatch').click()
  await ready()
  assert.equal(c.background, true)
  const shopify = panel.getByRole('checkbox', { name: /Shopify · Read only/ })
  await rail.getByRole('button', { name: /Miles/ }).click()
  await click('Manage')
  assert(!(await shopify.isChecked()))
  await shopify.click()
  await seen(/Removing access stops active work/)
  assert.deepEqual(c.shopify, ['E-101'])
  if (process.env.AO_SHOTS) await page.screenshot({ path: '/tmp/ao-shopify.png' })
  await shopify.click()
  await seen(/Access starts immediately/)
  assert.deepEqual(c.shopify, [])
  await shopify.click()
  await seen(/Removing access stops active work/)
  await field('Model').selectOption('Local rules')
  await seen(/Saving this rank or model removes access/)
  await click('Save profile')
  await shopify.waitFor({ state: 'hidden' })
  assert.deepEqual(c.shopify, [])

  c = legacy(`openai+env/fixture@${'b'.repeat(64)}`)
  step({ type: 'pause', value: true })
  await page.reload()
  await toolbar('Activate').click()
  await toolbar('Stop').waitFor()
  assert(!c.initiative)
  await toolbar('Agent Office home').click()
  await homeButton('Activate Dispatch').click()
  await homeButton('Stop Dispatch').waitFor()
  assert(!c.initiative)
  assert.equal(c.memos.length, 0)
  await homeButton('Open Dispatch').click()
  await rail.getByRole('button', { name: /Miles/ }).click()
  await click('Manage')
  assert.equal(await shopify.count(), 0)
  await open('Server Rack')
  assert(!(await independent.isChecked()))
  await independent.click()
  await page.getByText(/2 briefings queued/).waitFor()
  assert.equal(c.initiative, true)
}
try {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const { origin: host, pathname, searchParams } = new URL(request.url())
    if (host !== origin) return route.abort()
    if (!pathname.startsWith('/api/')) {
      if (process.env.AO_PREVIEW) return route.continue()
      const path = resolve(root, pathname === '/' ? 'index.html' : pathname.slice(1))
      assert(path.startsWith(root + sep))
      return route.fulfill({ path })
    }
    if (pathname === '/api/session') return route.fulfill({ json: { session: randomUUID() } })
    if (pathname === '/api/workspace') {
      assert.equal(searchParams.get('company'), id)
      return route.fulfill({ json: { machineAccess: false } })
    }
    if (pathname === '/api/issues') return route.fulfill({ json: [] })
    if (pathname === '/api/source-status')
      return route.fulfill({ json: { installed: false, signedIn: false, detail: 'Offline fixture' } })
    if (pathname === '/api/models' || pathname === '/api/source-missing') return route.fulfill({ json: [] })
    if (pathname === '/api/approval-info') return route.fulfill({ json: {} })
    if (pathname === '/api/list') return route.fulfill({ json: [summary(c)] })
    if (pathname === '/api/snapshot')
      return route.fulfill({ json: Number(searchParams.get('revision')) === c.revision ? null : c })
    if (pathname === '/api/command') {
      const envelope = EnvelopeSchema.parse(request.postDataJSON())
      assert.equal(envelope.company, id)
      assert.equal(envelope.expected, c.revision)
      assert(
        ['ask', 'mail', 'pause', 'play', 'initiative', 'shopify', 'supervision'].includes(
          envelope.command.type,
        ),
      )
      c = commit(c, id, envelope.command, Date.now(), envelope.request)
      return route.fulfill({ json: { snapshot: c } })
    }
    errors.push(`Unexpected ${pathname}`)
    return route.abort()
  })
  await page.goto(`${origin}/#ticket=${randomUUID()}`)
  await open('Mail')
  await click('New')
  await field('To').selectOption('everyone')
  await field('Subject').fill('Weekly bulletin')
  await field('Message').fill('Please check whether your own department needs a supply update.')
  assert(await checks.isChecked())
  await seen(/check for work · 2 local turns/)
  await click('Send')
  await seen('0 of 2 checked for work · 2 pending')
  assert.deepEqual(
    c.memos.map((m) => m.triage),
    [undefined, 'M-1', 'M-1'],
  )

  // A pending background reading must neither appear in chat nor block it.
  await rail.getByRole('button', { name: /Miles/ }).click()
  await click('Talk')
  await seen('No messages yet')
  await field('Message').fill('Please review this week’s warehouse count.')
  await click('Send')
  await seen('Sent · Queued')
  answer('M-4', 'I can review that.\n@task self Check stock in the warehouse.')
  await seen('I can review that.')
  await seen(/View task W-1 · Miles/)
  assert.doesNotMatch(await panel.innerText(), /@task|Review M-|department needs/)
  answer('W-1', 'We need more cartons.\n@task E-102 Review carton prices.')
  await panel.getByRole('button', { name: /View task W-1/ }).click()
  await seen('Started by Miles')
  const next = panel.getByRole('button', { name: /Next task W-2 · Julian/ })
  await next.getByText('Review carton prices.', { exact: true }).waitFor()
  await next.click()
  await seen('Previous task W-1')
  await seen('Julian · Progress')
  await click('Previous task W-1')
  await seen(/W-1 · Check stock in the warehouse/)
  await seen('Miles · Progress')
  answer('M-2', 'PASS')
  answer('M-3', '@task self Check department supplies.')
  await open('Mail')
  await click('Sent')
  assert.equal(await panel.locator('.mailList button').count(), 1)
  await panel.getByRole('button', { name: /Weekly bulletin/ }).click()
  await seen('2 of 2 checked for work')
  await seen(/View task W-3 · Julian/)
  assert.doesNotMatch(await panel.innerText(), /Review M-|PASS|@task/)

  // Keep a private reply and a single silent CC check. One opt-out
  // switches the next letter to ordinary delivery with no model work.
  await click('New')
  await field('To').selectOption('E-101')
  await seen('Cc')
  await panel.getByText('Cc', { exact: true }).click()
  await panel.getByRole('checkbox', { name: /Julian/ }).check()
  await panel.getByRole('checkbox', { name: /Request a reply/ }).check()
  await seen(/copied recipients check for work · 1 local turn/)
  await field('Subject').fill('Carton results')
  await field('Message').fill('Any additional stock needed?')
  await click('Send')
  await seen('0 of 2 checked for work · 2 pending')
  const outgoing = c.memos.findLast((m) => m.mail)
  assert(outgoing)
  answer(outgoing.id, 'Let me check.\n@task E-999 Inspect the cartons.')
  answer(c.memos.find((m) => m.triage === outgoing.id)?.id ?? '', 'PASS')
  await seen(/Task not created/)
  await click('View reply')
  await seen('Let me check.')
  await seen(/Task not created/)
  await click('Reply')
  await checks.uncheck()
  await field('Message').fill('Thanks for checking.')
  const count = c.memos.length
  await click('Send')
  await seen('Thanks for checking.')
  assert.equal(c.memos.length, count + 1)

  // A manager can propose a dismissal in ordinary chat. The owner sees
  // the review and the employee stays active until the decision.
  step({ type: 'supervision', id: 'E-101', rank: 'manager', manager: 'E-01', staffing: true })
  step({ type: 'hire', people: [{ ...analysts[1], name: 'David', model }] })
  step({ type: 'supervision', id: 'E-103', manager: 'E-101', staffing: false })
  await rail.getByRole('button', { name: /Miles/ }).click()
  await click('Talk')
  await seen(/Staffing requests need approval/)
  await field('Message').fill('Please request a dismissal for David. We are closing his department.')
  await click('Send')
  await seen('Sent · Queued')
  const lease = answer(c.memos.at(-1)?.id ?? '', '@dismiss E-103 The department is closing.')
  const source = personnelSource(c, `S-${lease}`)
  assert(source)
  const at = c.turns.at(-1)?.ended ?? Date.now()
  const review = staffingReview(c, source, 'Action,Target,UpToUSD,Approvers\ndismiss,*,,owner\n', at)
  approvalStep(c, { type: 'requestApproval', review }, at)
  const item = c.approvals?.at(-1)
  assert(item)
  const action = panel.getByRole('button', { name: `Review ${item.id} · ${item.subject} · pending` })
  await action.click()
  await seen('Employee request · Approval changes the team.')
  await seen('Approve')
  assert(!c.employees.at(-1)?.archived)
  await rail.getByRole('button', { name: /Miles/ }).click()
  await click('Talk')
  await field('Message').fill('What happens if you request a dismissal for the owner?')
  await click('Send')
  await seen('Sent · Queued')
  const denied = answer(c.memos.at(-1)?.id ?? '', '@dismiss E-01 The owner is leaving.')
  const order = personnelSource(c, `S-${denied}`)
  const receipt = c.turns.at(-1)?.staffing
  assert(order && receipt)
  assert.throws(
    () => staffingReview(c, order, 'Action,Target,UpToUSD,Approvers\ndismiss,*,,owner\n'),
    (error) => {
      assert(error instanceof Error)
      receipt.error = error.message
      return /lacks authority/.test(receipt.error)
    },
  )
  await seen(/Dismiss request · Manager lacks authority/)
  assert.equal(c.approvals?.length, 1)
  await verifyActivation()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · Chat tasks, handoff, mail work checks, opt-out, dismissal review, local/plan activation and billed opt-in.',
  )
} finally {
  await browser.close()
}
