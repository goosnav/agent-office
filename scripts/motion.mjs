// Run after npm run build. Always launch a separate runner and a fresh browser context.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium } from 'playwright'

const home = mkdtempSync(join(tmpdir(), 'agent-office-motion-'))
const port = '43994'
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_HOME: home, AO_PORT: port },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const closed = once(runner, 'close')
let browser
try {
  const lines = createInterface({ input: runner.stdout })
  const { value } = await lines[Symbol.asyncIterator]().next()
  assert.ok(value, 'Could not start the disposable office')
  const url = new URL(value.split(' ').at(-1))
  assert.equal(url.origin, `http://127.0.0.1:${port}`)
  browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: 1440, height: 860 },
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const side = page.getByRole('complementary')
  const seen = (text) => side.getByText(text, { exact: false }).first().waitFor()
  const office = async () => {
    await click('3D office')
    await page.locator('.ao-spatial canvas').waitFor()
    await page.locator('.ao-loading').waitFor({ state: 'hidden' })
  }

  // Count only frames on the walkable canvas, excluding offscreen employee portraits.
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype
    const clear = proto.clear
    window.walkFrames = 0
    proto.clear = function (...args) {
      if (this.canvas.closest?.('.ao-spatial')) window.walkFrames++
      return clear.apply(this, args)
    }
  })
  const verifyMotion = async () => {
    const start = await page.evaluate(() => window.walkFrames)
    await page.waitForFunction((n) => window.walkFrames >= n + 12, start)
  }

  await page.goto(url.href)
  await click('Demo')
  await seen('Awaiting approval')
  await click('2D office')
  const officeOne = page.locator('[data-seat=O01]')
  assert.equal(await officeOne.getAttribute('aria-label'), 'O01 · Vacant')
  assert.equal(await page.locator('[data-seated]').count(), 2)
  assert.equal(await page.locator('[data-walking]').count(), 2)
  assert.equal(await page.locator('[data-seated="E-01"], [data-walking="E-01"]').count(), 0)
  await click('List')
  await page.locator('.ao-map-list').getByRole('button', { name: 'Hire at O01' }).waitFor()
  assert.equal(await page.locator('.ao-map-list').getByRole('checkbox').count(), 2)
  await click('Map')
  await page.locator('[data-seat=C16]').click()
  await seen('Miles')
  await office()
  const scene = page.locator('.ao-spatial canvas')
  assert.equal(await side.isVisible(),false)
  assert.equal(await page.getByRole('navigation').isVisible(),false)
  const before = await scene.boundingBox()
  assert(before.width >= page.viewportSize().width - 8)
  await page.locator('.ao-identify').filter({hasText:'Miles'}).waitFor()
  await scene.focus()
  await page.keyboard.press('e')
  await seen('Message Miles')
  assert.equal(await side.locator('.preview').count(),0)
  // The office stays visible behind the dialogue, including while the close target is hovered.
  assert.equal(await page.locator('.scene-backdrop').evaluate(el=>getComputedStyle(el).opacity),'0')
  await page.keyboard.press('Escape')
  assert.equal(await side.isVisible(),false)
  assert.deepEqual(await scene.boundingBox(),before)
  await scene.click()
  await seen('Message Miles')
  await click('Close panel')
  await page.keyboard.press('Control+f')
  await page.getByRole('navigation').getByRole('searchbox').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.ao-identify').click()
  await seen('Message Miles')
  await click('Manage')
  await side.getByLabel('Move desk').selectOption('C09')
  await click('Move to C09')
  await verifyMotion()

  // The same trip continues on Floor. The employee keeps the pending assignment.
  await click('2D office')
  const walker = page.locator('[data-walking=E-17]')
  await walker.waitFor()
  assert.equal(await walker.getAttribute('data-home'), 'C09')
  const transform = await walker.getAttribute('transform')
  assert.ok(transform)
  await page.waitForFunction(
    (initial) => document.querySelector('[data-walking=E-17]')?.getAttribute('transform') !== initial,
    transform,
  )
  const newSeat = page.locator('[data-seat=C09]')
  await newSeat.click()
  await seen('Awaiting approval')
  await click('Meetings')
  await side.locator('textarea').fill('Our inventory review starts now.')
  await click('Start all hands')
  await seen('Adjourn')
  const walkers = page.locator('[data-walking]:visible')
  await walkers.nth(1).waitFor()
  assert.equal(await walkers.count(), 2)
  await office()
  await click('Office commands')
  const commands = page.getByRole('dialog', { name: 'Office commands' })
  await commands.getByRole('button', { name: 'Meetings', exact: true }).click()
  await commands.getByText('Our inventory review starts now.', { exact: true }).waitFor()
  await verifyMotion()
  const adjourn = commands.getByRole('button', { name: 'Adjourn' })
  await adjourn.click()
  await adjourn.waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await commands.waitFor({ state: 'hidden' })
  await click('2D office')
  await walkers.first().waitFor({ state: 'hidden', timeout: 30000 })
  await newSeat.locator('[data-seated=E-17]').waitFor()
  await newSeat.click()
  await seen('Miles')
  await seen('Awaiting approval')
  // Stand at the open north office. Its 3D interaction must agree with the vacant floor seat.
  const company = await page.getByLabel('Company', { exact: true }).inputValue()
  await officeOne.evaluate((seat, id) => {
    const { e: x, f: z } = seat.transform.baseVal.getItem(0).matrix
    localStorage.setItem('ao/walk/' + id + '/64', JSON.stringify({ x, z: z + 1.6, yaw: 0, pitch: -0.46 }))
  }, company)
  await office()
  await page.locator('.ao-identify').filter({ hasText: 'O01 · Hire' }).waitFor()
  await scene.focus()
  await page.keyboard.press('e')
  await seen('New employee')
  assert.equal(await side.getByLabel(/^Station ·/).inputValue(), 'O01')
  assert(await side.getByRole('button', { name: 'Hire employee' }).isEnabled())
  assert.deepEqual(errors, [])
  console.log('Desk move, 3D and 2D office motion, all hands, return and pending work passed.')
} finally {
  runner.kill()
  await closed
  rmSync(home, { recursive: true, force: true })
  await browser?.close()
}
