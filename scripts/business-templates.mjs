// Run against a built desktop app. Only provider discovery is simulated.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const companies = [
  ['goosnav-llc', 'GOOSNAV LLC'],
  ['goosnav-comics', 'Goosnav Comics'],
  ['goosnav-labs', 'Goosnav Labs'],
  ['marketing-firm', 'Marketing firm'],
  ['independent-venture', 'Independent Venture', 'file'],
]
const probe = createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = String(probe.address().port)
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://127.0.0.1:' + port
const home = mkdtempSync(join(tmpdir(), 'Agent Office businesses — '))
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_HOME: home, AO_PORT: port },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const exit = once(runner, 'exit')
const read = (...parts) => readFileSync(join(...parts), 'utf8')
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const combo = (scope, name) => scope.getByRole('combobox', { name, exact: true })
const errors = []
const ids = new Set()
const model = 'setup-test@' + 'c'.repeat(64)
let browser
try {
  const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) })
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== origin) return route.abort()
    if (target.pathname === '/api/models') return route.fulfill({ json: [{ model, bytes: 1300000000 }] })
    if (target.pathname === '/api/source-status')
      return route.fulfill({ json: { installed: false, signedIn: false } })
    return route.continue()
  })
  await page.goto(url.href)
  const form = page.getByRole('dialog', { name: 'New company' })
  const field = (name) => form.getByRole('textbox', { name, exact: true })
  const next = () => button(form, 'Next').click()
  async function file(action) {
    const bar = page.locator('header.menus')
    await button(bar, 'File').click()
    await button(bar, action).click()
  }

  for (const [i, [slug, name, source]] of companies.entries()) {
    const spec = JSON.parse(read('templates', slug + '.office-template.json'))
    assert.equal(spec.name, name)
    if (i) await file('New company…')
    if (source === 'file') {
      const [picker] = await Promise.all([
        page.waitForEvent('filechooser'),
        button(form, 'Load template file').click(),
      ])
      await picker.setFiles(join('templates', slug + '.office-template.json'))
      await combo(form, 'Company template').locator('option:checked').filter({ hasText: name })
        .waitFor({ state: 'attached' })
    } else await combo(form, 'Company template').selectOption({ label: name })
    assert.equal(await field('Company name').inputValue(), name)
    assert.equal(await field('Company purpose').inputValue(), spec.purpose)
    await field('Your name').fill('Alex')
    assert.equal(await field('Time zone').inputValue(), spec.zone)
    if (!i && process.env.AO_TEMPLATE_SHOTS) await form.screenshot({ path: '.work/llc-wizard.png' })
    await next()
    assert.equal(await button(form, spec.positions + ' positions').getAttribute('aria-pressed'), 'true')
    await next()
    assert.equal(await combo(form, 'Employee').locator('option').count(), spec.people.length)
    const rank = combo(form, 'Rank')
    assert.equal(await rank.inputValue(), spec.people[0].rank)
    assert.equal(await rank.locator('option[value="specialist"]').isDisabled(), true)
    const staffing = form.getByRole('checkbox', { name: 'Allow staffing proposals' })
    assert.equal(await staffing.isChecked(), source !== 'file')
    if (!i) {
      await combo(form, 'Employee').selectOption('1')
      assert.equal(await rank.inputValue(), 'manager')
      assert.equal(await rank.locator('option[value="executive"]').isDisabled(), false)
      await rank.selectOption('executive')
      await combo(form, 'Employee').selectOption('0')
      assert.equal(await rank.locator('option[value="manager"]').isDisabled(), true)
      await combo(form, 'Employee').selectOption('1')
      await rank.selectOption('manager')
    }
    await next()
    await combo(form, 'AI source').selectOption('ollama')
    if (!i) {
      await combo(form, 'AI model').selectOption(model)
      const grant = form.getByRole('checkbox', { name: /Enable 6 team leads/ })
      assert.equal(await grant.isChecked(), false)
      const meetings = form.getByRole('checkbox', { name: /Allow team leads to call meetings/ })
      assert.equal(await meetings.count(), 0)
      await grant.check()
      assert(await meetings.isChecked())
      await meetings.uncheck()
      for (const width of [320, 390, 1024, 1360]) {
        await page.setViewportSize({ width, height: width < 400 ? 620 : 850 })
        await page.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        )
        assert(
          await form.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              el.querySelector('.dialogBody').scrollWidth <= el.querySelector('.dialogBody').clientWidth,
          ),
          'overflow at ' + width,
        )
        const title = await form.locator('.titlebar').boundingBox()
        const close = await button(form, 'Close').boundingBox()
        assert(
          close.y >= title.y && close.y + close.height <= title.y + title.height,
          'close button at ' + width,
        )
        if (process.env.AO_TEMPLATE_SHOTS)
          await form.screenshot({ path: '.work/llc-review-' + width + '.png' })
      }
      assert.equal(await meetings.isChecked(), false)
      await combo(form, 'AI model').selectOption('Local rules')
      assert.equal(await meetings.count(), 0)
      await combo(form, 'AI model').selectOption(model)
      assert.equal(await grant.isChecked(), false)
    }
    await combo(form, 'AI model').selectOption('Local rules')
    await form.getByText(/First assignment .*START\.md/).waitFor()
    const [response] = await Promise.all([
      page.waitForResponse(origin + '/api/command'),
      button(form, 'Create company').click(),
    ])
    const { snapshot: company, error } = await response.json()
    assert(response.ok() && company, error)
    await form.waitFor({ state: 'hidden' })
    assert.equal(await combo(page, 'Company').inputValue(), company.id)
    ids.add(company.id)
    assert.equal(ids.size, i + 1)
    assert.equal(company.name, name)
    assert.equal(company.positions, spec.positions)
    assert.equal(company.purpose, spec.purpose)
    assert.equal(company.zone, spec.zone)
    assert.deepEqual(company.turns, [])
    assert.deepEqual(company.models, [])
    assert.equal(company.management, undefined)
    const root = join(home, 'companies', 'company-' + String(i + 1).padStart(3, '0'))
    assert.equal(read(root, '.company-id').trim(), company.id)
    const staff = company.employees.filter((e) => e.kind === 'ai')
    const managers = staff.filter((e) => ['manager', 'executive'].includes(e.rank))
    assert.deepEqual(company.staffing, source === 'file' ? undefined : managers.map((e) => e.id))
    const seats = new Map(staff.map((e) => [e.id, e.station]))
    const actual = staff.map(({ id, model, revision, name, roles, rank, personality, charter, color, station }) => {
      assert.equal(model, 'Local rules')
      assert(read(root, 'desks', id, `profile-${revision}.md`).includes(charter))
      const boss = company.reporting?.[id]
      const objective = company.teamBriefs?.[id]
      return {
        name,
        roles,
        rank,
        personality,
        charter,
        color,
        station,
        ...(boss && { reportsTo: seats.get(boss) }),
        ...(objective && { objective }),
      }
    })
    assert.deepEqual(actual, spec.people)
    assert.deepEqual(company.handbook, spec.handbook)
    for (const [file, text] of Object.entries(spec.handbook))
      assert.equal(read(root, 'library', 'templates', file), text)

    if (!i) {
      const inspector = page.getByRole('complementary', { name: 'Inspector' })
      await button(page.getByRole('navigation', { name: 'Directory' }), 'Library').click()
      await button(inspector, 'Browse templates').click()
      await button(inspector, 'START.md').click()
      assert.equal(await inspector.locator('.catalog pre').textContent(), spec.handbook['START.md'])
      const [download] = await Promise.all([page.waitForEvent('download'), file('Save as template')])
      assert.deepEqual(JSON.parse(read(await download.path())), spec)
    }
    console.log('PASS', name, staff.length, 'employees and', Object.keys(spec.handbook).length, 'documents')
  }
  assert.deepEqual(errors, [])
} finally {
  try {
    await browser?.close()
  } finally {
    runner.kill()
    await exit
    rmSync(home, { recursive: true, force: true })
  }
}
