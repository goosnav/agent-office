// T19 · Run with node --import tsx scripts/client-boundaries.ts after building the app.
// All requests terminate in Playwright. No runner, accounts or providers.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { resolve, sep } from 'node:path'
import { chromium, type Locator, type Page } from 'playwright'
import { commit } from '../src/core/company'
import { analysts } from '../src/core/team'
import { summary } from '../src/core/transaction'

const dist = resolve(process.env.AO_CLIENT_DIST ?? 'dist')
const origin = 'http://127.0.0.1:43978'
const model = `fixture:1b@${'a'.repeat(64)}`
const employee = 'E-101'
function fixture(marker: string) {
  const id = randomUUID()
  let c = commit(
    undefined,
    id,
    {
      type: 'create',
      name: 'Same name',
      owner: 'Alex',
      positions: 16,
      zone: 'UTC',
      model,
      people: [{ ...analysts[0], model }],
    },
    Date.now(),
    randomUUID(),
  )
  c = commit(c, id, { type: 'ask', recipient: employee, body: marker }, Date.now(), randomUUID())
  return commit(c, id, { type: 'answer', id: 'M-1', lease: randomUUID() }, Date.now(), randomUUID())
}
const first = fixture('Orchard')
const second = fixture('Sequoia')
const offices = new Map([first, second].map((c) => [c.id, c]))
const errors: string[] = []
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } })
page.setDefaultTimeout(7000)
page.on('pageerror', (error) => errors.push(error.message))
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const rail = page.getByRole('navigation', { name: 'Directory' })
const panel = page.getByRole('complementary', { name: 'Inspector' })
const picker = page.getByLabel('Company', { exact: true })
const message = panel.getByLabel('Message', { exact: true })
const alert = page.getByRole('alert')
const draft = '/api/reply-draft'
const preview = '/api/approval-preview'
const command = '/api/command'
const snapshot = '/api/snapshot'
const gates = new Map([draft, preview, command].map((key) => [key, Promise.withResolvers<void>()]))
const writes: string[] = []

async function release(endpoint: string) {
  const response = page.waitForResponse((r) => {
    const url = new URL(r.url())
    return (
      url.pathname === endpoint &&
      (url.searchParams.get('company') ?? r.request().postDataJSON().company) === first.id
    )
  })
  gates.get(endpoint)?.resolve()
  await (await response).finished()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}
async function switchTo(id: string) {
  await picker.selectOption(id)
  await page.waitForFunction(
    (id) => document.querySelector<HTMLSelectElement>('[aria-label="Company"]')?.value === id,
    id,
  )
  await page.locator('.shell[aria-busy=false]').waitFor()
  assert.equal(await picker.inputValue(), id)
}
async function talk() {
  await rail.getByRole('button', { name: /Miles/ }).click()
  await button(panel, 'Talk').click()
  await message.waitFor()
}

try {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const { origin: host, pathname, searchParams } = new URL(request.url())
    assert.equal(host, origin)
    if (!pathname.startsWith('/api/')) {
      const file = resolve(dist, pathname === '/' ? 'index.html' : pathname.slice(1))
      assert(file.startsWith(dist + sep))
      return route.fulfill({ path: file })
    }
    if (pathname === '/api/session') return route.fulfill({ json: { session: randomUUID() } })
    if (pathname === '/api/issues') return route.fulfill({ json: [] })
    if (pathname === '/api/list') return route.fulfill({ json: [...offices.values()].map(summary) })
    const body = request.postDataJSON()
    const id = body.company ?? searchParams.get('company')
    const c = offices.get(id)
    assert(c, `Wrong company for ${pathname}`)
    if (pathname === snapshot) {
      if (id === first.id && searchParams.get('revision') === '-1') await gates.get(snapshot)?.promise
      return route.fulfill({ json: Number(searchParams.get('revision')) === c.revision ? null : c })
    }
    if (pathname === '/api/approval-info') return route.fulfill({ json: {} })
    if (pathname === command) {
      assert.deepEqual(body.command, { type: 'pause', value: true })
      assert.equal(body.expected, c.revision)
      writes.push(id)
    }
    if (id === first.id) await gates.get(pathname)?.promise
    if (pathname === draft) {
      assert.equal(body.message, 'M-1')
      return route.fulfill({ json: `Draft for ${c.memos[0].body}` })
    }
    if (pathname === preview) return route.fulfill({ status: 400, json: { error: 'Orchard review failed' } })
    if (pathname === command) {
      const updated = commit(c, id, body.command, Date.now(), body.request)
      offices.set(id, updated)
      return route.fulfill({ json: { snapshot: updated } })
    }
    errors.push(`Unexpected endpoint ${pathname}`)
    return route.abort()
  })
  await page.goto(`${origin}/#ticket=${randomUUID()}`)
  await button(page, `Open ${first.id.slice(0, 8)} · Same name`).click()
  const drafting = page.waitForRequest(origin + draft)
  await talk()
  await drafting
  await message.fill('Note for Orchard')
  await switchTo(second.id)
  await talk()
  await panel.getByText('Draft for Sequoia').waitFor()
  assert.equal(await message.inputValue(), '')
  await message.fill('Note for Sequoia')
  await release(draft)
  assert.doesNotMatch(await panel.innerText(), /Orchard/)
  assert.equal(await message.inputValue(), 'Note for Sequoia')
  await switchTo(first.id)
  await talk()
  assert.equal(await message.inputValue(), 'Note for Orchard')
  await panel.getByText('Draft for Orchard').waitFor()
  assert.doesNotMatch(await panel.innerText(), /Sequoia/)

  // A failed preview can arrive after its form and company have been left.
  await button(rail, 'My work').click()
  await button(panel, 'Approvals').click()
  await button(panel, 'New').click()
  for (const field of ['Task', 'Subject', 'Details'])
    await panel.getByLabel(field, { exact: true }).fill('Orchard')
  const reviewing = page.waitForRequest(`${origin + preview}?company=${first.id}`)
  await button(panel, 'Review').click()
  await reviewing
  await switchTo(second.id)
  await release(preview)
  if (await alert.count()) errors.push(await alert.innerText())

  // One office's pending save cannot lock another office's controls.
  await switchTo(first.id)
  const pausing = page.waitForRequest(origin + command)
  await button(page, 'Stop').click()
  await pausing
  await switchTo(second.id)
  await button(page, 'Stop').click()
  await button(page, 'Activate').or(alert).waitFor()
  if (await alert.count()) errors.push(await alert.innerText())
  await release(command)
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [first.id, second.id])
  assert.equal(await picker.inputValue(), second.id)
  await talk()
  assert.equal(await message.inputValue(), 'Note for Sequoia')
  assert.doesNotMatch(await panel.innerText(), /Orchard/)

  // Returning to Home while a selection loads revokes the pending navigation.
  gates.set(snapshot, Promise.withResolvers<void>())
  const pending = page.waitForRequest(`${origin + snapshot}?company=${first.id}&revision=-1`)
  await picker.selectOption(first.id)
  await pending
  await button(page, 'Agent Office home').click()
  const home = page.getByRole('region', { name: 'Company home' })
  await home.waitFor()
  await release(snapshot)
  assert(await home.isVisible())
  assert.equal(await picker.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · T19 same-name company switch, delayed reply, drafts, approval alerts and pending saves.',
  )
} finally {
  for (const gate of gates.values()) gate.resolve()
  await browser.close()
}
