// Exercise the production browser build using an isolated offline demo for each case.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, open: false },
  logLevel: 'error',
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const optional = new Set(['/models/ao-walled.glb', '/models/ao-planter.glb', '/models/ao-prints.svg'])

async function exercise(browser, missing) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } })
  page.setDefaultTimeout(15_000)
  const errors = []
  const blocked = new Set()
  const loaded = new Set()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => {
    if (response.ok()) loaded.add(new URL(response.url()).pathname)
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (missing && optional.has(url.pathname)) {
      blocked.add(url.pathname)
      return route.abort()
    }
    return route.continue()
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const inspector = page.getByRole('complementary')
  const floor = page.locator('.ao-floor-viewport svg[role="application"]')
  async function checkFloor(defaults) {
    await floor.waitFor()
    assert.equal(await floor.locator('use[href="#ao-planter"]').count(), defaults ? 9 : 0)
    // 15 offices, both conference rooms, Supplies, Server Rack and File Room.
    // Exclude the plant definition inside the planter symbol.
    assert.equal(await floor.locator('use[href="#ao-plant"]:not(defs *)').count(), defaults ? 20 : 0)
    assert.equal(await floor.locator('[data-partition="open"]').count(), defaults ? 24 : 0)
    assert.equal(await floor.locator('[data-partition="walled"]').count(), defaults ? 24 : 48)
  }
  async function post(body) {
    await button('Corkboard').click()
    const text = inspector.getByRole('textbox', { name: 'Text', exact: true })
    await text.fill(body)
    await button('Post').click()
    await inspector.locator('pre').filter({ hasText: body }).waitFor()
  }
  async function talk() {
    await button('3D office').click()
    const canvas = page.locator('.ao-map canvas')
    await canvas.waitFor()
    await page.locator('.ao-loading').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.ao-recover').count(), 0)
    await page.locator('.ao-identify').filter({ hasText: 'Miles' }).waitFor()
    await canvas.click()
    await inspector.getByText('Message Miles', { exact: true }).first().waitFor()
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.matches('.ao-map canvas'))
  }

  await page.goto(origin)
  await button('Demo').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await checkFloor(true)
  if (missing) {
    await talk()
    assert.deepEqual(blocked, optional)
    assert.ok(loaded.has('/models/ao-plant.glb'))
  } else {
    await button('Corkboard').click()
    await inspector.getByRole('textbox', { name: 'Text', exact: true }).fill('@decor plants=off cubicles=bad')
    assert.ok(await button('Post').isDisabled())
    await checkFloor(true)
    await post('@decor plants=off cubicles=walled prints=off')
    await checkFloor(false)
    await talk()
    assert.ok(loaded.has('/models/ao-walled.glb'))
    for (const file of ['ao-open.glb', 'ao-plant.glb', 'ao-planter.glb', 'ao-prints.svg']) {
      assert.ok(!loaded.has('/models/' + file), 'Unexpected asset ' + file)
    }
    await button('2D office').click()
    await checkFloor(false)
    await post('@decor default')
    await checkFloor(true)
    await talk()
    for (const path of optional) assert.ok(loaded.has(path), 'Missing restored asset ' + path)
    assert.ok(loaded.has('/models/ao-open.glb'))
  }
  assert.deepEqual(errors, [])
  await page.close()
}

let browser
try {
  browser = await chromium.launch()
  await exercise(browser, false)
  await exercise(browser, true)
  console.log('PASS Corkboard decor, mixed and walled cubicles, reset, missing assets and desk interaction')
} finally {
  await browser?.close()
  await server.close()
}
