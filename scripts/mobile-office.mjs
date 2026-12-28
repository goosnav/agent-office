// Run with node scripts/mobile-office.mjs after the desktop build. Serve only dist on loopback.
// Each orientation gets a fresh Chromium profile, using the browser-only Northstar demo.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, open: false },
  logLevel: 'error',
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const center = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const offset = (p, dx, dy) => ({ ...p, x: p.x + dx, y: p.y + dy })

async function exercise(browser, orientation, viewport) {
  const context = await browser.newContext({
    viewport,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
  })
  try {
    const errors = []
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.addInitScript(() => {
      window.sceneFrames = 0
      window.pageScrolled = false
      window.addEventListener('scroll', () => {
        window.pageScrolled = true
      })
      const gl = WebGL2RenderingContext.prototype
      const clear = gl.clear
      gl.clear = function (...args) {
        if (this.canvas.matches?.('.ao-map canvas')) window.sceneFrames++
        return clear.apply(this, args)
      }
    })

    // Chromium can start, move or lift one contact while the other stays down.
    const cdp = await context.newCDPSession(page)
    const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    const start = (p) => touch('touchStart', p)
    const move = (p) => touch('touchMove', p)
    const lift = (p) => touch('touchEnd', p)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const canvas = page.locator('.ao-map canvas')
    const stick = page.locator('.ao-joystick')
    const thumb = stick.locator('.ao-thumb')
    const inspector = page.getByRole('complementary')
    const frames = () => page.evaluate(() => window.sceneFrames)
    const walking = async () =>
      page.waitForFunction((n) => window.sceneFrames >= n + 5, await frames(), { timeout: 3000 })
    async function neutral() {
      await page.waitForFunction(
        () => {
          const pad = document.querySelector('.ao-joystick').getBoundingClientRect()
          const knob = document.querySelector('.ao-thumb').getBoundingClientRect()
          return (
            Math.hypot(
              knob.x + knob.width / 2 - pad.x - pad.width / 2,
              knob.y + knob.height / 2 - pad.y - pad.height / 2,
            ) < 1.5
          )
        },
        null,
        { timeout: 2000 },
      )
    }
    async function idle() {
      await neutral()
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      const initial = await frames()
      await page.waitForTimeout(180)
      assert.equal(await frames(), initial, 'Office kept rendering after touch ended')
    }
    async function office() {
      await button('3D office').tap()
      await canvas.waitFor()
      await thumb.waitFor()
      await page.locator('.ao-loading').waitFor({ state: 'hidden' })
      assert.equal(await page.locator('.ao-steps').count(), 0, 'Old arrow pad still mounted')
      assert.equal(await page.locator('.ao-recover').count(), 0)
      await neutral()
    }

    await page.goto(origin)
    await page.locator('html[data-layout=mobile]').waitFor({ state: 'attached' })
    await button('Demo').tap()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    const company = await page.getByLabel('Company', { exact: true }).inputValue()
    // Read the real camera on each view change. Clear just the camera between independent
    // gesture trials, keeping the selected employee so Office starts at its default doorway.
    const camera = 'ao/walk/' + company + '/64'
    async function fromDoorway() {
      await page.evaluate((key) => localStorage.removeItem(key), camera)
      await office()
    }
    async function pose() {
      await button('2D office').tap()
      await canvas.waitFor({ state: 'detached' })
      await page.locator('.ao-plan').waitFor({ state: 'attached' })
      const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), camera)
      assert(saved && ['x', 'z', 'yaw', 'pitch'].every((key) => Number.isFinite(saved[key])))
      return saved
    }
    await office()
    await page.locator('.ao-identify').filter({ hasText: 'Miles' }).waitFor()
    const room = await canvas.boundingBox()
    const pad = await stick.boundingBox()
    assert(pad.width >= 44 && pad.height >= 44)
    assert(
      pad.x >= room.x &&
        pad.y >= room.y &&
        pad.x + pad.width <= room.x + room.width + 1 &&
        pad.y + pad.height <= room.y + room.height + 1,
      'Joystick clipped by the scene',
    )
    assert(await canvas.evaluate((el) => !!el.getContext('webgl2')))
    await idle()
    await page.screenshot({ path: '.work/joystick-' + orientation + '.png' })

    // The drag starts and ends on an interactive desk. Only a separate tap may open it.
    const aim = { id: 2, ...center(room) }
    assert(
      await canvas.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, aim),
      'Crosshair is obstructed',
    )
    await start(aim)
    await move(offset(aim, 20, -18))
    await move(aim)
    await lift(aim)
    await idle()
    assert.equal(await inspector.isVisible(), false, 'Drag opened a conversation')
    await start(aim)
    await lift(aim)
    await inspector.getByText('Message Miles', { exact: true }).first().waitFor()
    await button('Close panel').tap()
    await pose()
    await fromDoorway()
    const initial = await pose()
    assert.equal(initial.yaw, 0)

    const base = { id: 1, ...center(pad) }
    const forward = offset(base, 0, -pad.height * 0.45)
    const diagonal = offset(base, pad.width * 0.34, -pad.height * 0.34)
    await office()
    await start(base)
    await move(diagonal)
    await walking()
    const displaced = center(await thumb.boundingBox())
    assert(displaced.x > base.x + 5 && displaced.y < base.y - 5, 'Thumb missed diagonal')
    await lift(diagonal)
    await idle()
    const step = await pose()
    const dx = step.x - initial.x,
      dz = initial.z - step.z
    assert(dx > 0.05 && dz > 0.05 && Math.abs(dx / dz - 1) < 0.12, 'Both walking axes must contribute')
    assert.equal(step.yaw, initial.yaw)
    assert.equal(step.pitch, initial.pitch)

    // Lift the second finger first. Walking must continue after looking, and vice versa.
    const look = { id: 2, x: room.x + room.width * 0.67, y: room.y + room.height * 0.37 }
    for (const stickFirst of [true, false]) {
      await fromDoorway()
      const sign = stickFirst ? 1 : -1
      const turn = offset(look, sign * 56, -sign * 28)
      await start(stickFirst ? base : look)
      await start(stickFirst ? look : base)
      await move(forward)
      await move(stickFirst ? turn : offset(look, -8, 6))
      await walking()
      if (stickFirst) {
        await lift(turn)
        await walking()
        assert(center(await thumb.boundingBox()).y < base.y - 5)
        await lift(forward)
      } else {
        await lift(forward)
        await neutral()
        await move(turn)
        await lift(turn)
      }
      await idle()
      assert.equal(await inspector.isVisible(), false)
      const after = await pose()
      assert(after.z < initial.z - 0.05, 'Forward movement lost during two-finger gesture')
      assert((initial.yaw - after.yaw) * sign > 0.1, 'Horizontal look lost')
      assert((after.pitch - initial.pitch) * sign > 0.05, 'Vertical look lost')
    }

    await office()
    await start(base)
    await move(forward)
    await walking()
    await touch('touchCancel')
    await idle()

    // Use the keyboard to open a real dialog without lifting the active touch.
    await start(base)
    await move(forward)
    await walking()
    await button('Help').press('Enter')
    await button('Using Agent Office').press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Help' })
    await dialog.waitFor()
    await idle()
    await lift(forward)
    await dialog.getByRole('button', { name: 'Close', exact: true }).tap()
    await dialog.waitFor({ state: 'hidden' })
    await idle()
    assert.deepEqual(
      await page.evaluate(() => [window.pageScrolled, scrollX, scrollY, visualViewport.scale]),
      [false, 0, 0, 1],
    )
    assert.deepEqual(errors, [])
    console.log(orientation, viewport, 'scene', room, 'diagonal displacement', dx, dz)
  } finally {
    await context.close()
  }
}

let browser
try {
  mkdirSync('.work', { recursive: true })
  browser = await chromium.launch()
  await exercise(browser, 'portrait', { width: 390, height: 844 })
  await exercise(browser, 'landscape', { width: 844, height: 390 })
  console.log(
    'PASS',
    browser.version(),
    'mobile walking, two-finger look, tap, release, cancellation and dialog interruption',
  )
} finally {
  await browser?.close()
  await server.close()
}
