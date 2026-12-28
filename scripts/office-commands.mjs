// Run node scripts/office-commands.mjs after building. Browser-only demo on loopback.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, open: false },
  logLevel: 'error',
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port

async function exercise(browser, denied) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } })
  page.setDefaultTimeout(9500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  if (denied) {
    await page.clock.install()
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.requestPointerLock = () =>
        Promise.reject(new DOMException('Browser cooldown', 'NotAllowedError'))
    })
  }
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const menu = page.getByRole('dialog', { name: 'Office commands' })
  const canvas = page.locator('.ao-map canvas')
  const inspector = page.getByRole('complementary')
  const aim = page.locator('.ao-identify')
  const locked = () => page.waitForFunction(() => document.pointerLockElement?.matches('.ao-map canvas'))
  const unlocked = () => page.waitForFunction(() => !document.pointerLockElement)
  async function office() {
    await click('3D office')
    await canvas.waitFor()
    await page.locator('.ao-loading').waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.ao-recover').count(), 0)
  }
  async function commands() {
    await page.keyboard.press('Escape')
    await menu.waitFor()
    await unlocked()
  }
  async function talk() {
    await inspector.getByText('Message Miles', { exact: true }).first().waitFor()
    await unlocked()
    assert.equal(await menu.count(), 0, 'Selecting an employee must release the mouse silently')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.matches('.ao-map canvas'))
  }
  await page.goto(origin)
  await click('Demo')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const company = await page.getByLabel('Company', { exact: true }).inputValue()
  // A normal view change saves the actual camera. Do not inject a starting pose.
  async function pose() {
    await click('2D office')
    await canvas.waitFor({ state: 'detached' })
    return page.evaluate((id) => JSON.parse(localStorage.getItem('ao/walk/' + id + '/64')), company)
  }

  await office()
  await aim.filter({ hasText: 'Miles' }).waitFor()
  await canvas.click()
  await talk()
  for (const action of ['mouse', 'keyboard']) {
    await commands()
    await click('Close', menu)
    if (!denied) await locked()
    if (action === 'keyboard') await page.keyboard.press('e')
    else {
      // Use the existing pointer location. Crosshair targeting is independent of its screen coordinates.
      await page.mouse.down()
      await page.mouse.up()
    }
    await talk()
  }

  const before = await pose()
  await office()
  const room = await canvas.boundingBox()
  const x = room.x + 35, y = room.y + 22
  await page.mouse.click(x, y)
  if (denied) await unlocked()
  else await locked()
  await page.mouse.move(x + 78, y + 47)
  if (!denied) {
    // Move beyond the physical viewport by more than one full turn.
    await page.mouse.move(x + 2100, y + 47, { steps: 14 })
    await locked()
  }
  await commands()
  assert.equal(await menu.getByRole('button', {name: /Resume|Save company/}).count(), 0)
  await page.keyboard.press('Escape')
  await menu.waitFor({state:'hidden'})
  const after = await pose()
  assert(after.yaw < before.yaw - 0.08 && after.pitch < before.pitch - 0.05, 'Both look axes should move')
  if (!denied) assert(after.yaw < before.yaw - 2 * Math.PI, 'Mouse look stopped at the edge')
  assert.equal(after.x, before.x)
  assert.equal(after.z, before.z)

  await office()
  if (!denied) {
    await commands()
    await click('Close', menu)
    await locked()
    // Some browsers reserve Escape, emitting only the native lock-change event.
    await page.evaluate(() => document.exitPointerLock())
    await menu.waitFor()
    const nav=menu.getByRole('navigation',{name:'Office workspaces'})
    assert.equal(await menu.getByLabel('Walk to',{exact:true}).count(),0)
    assert.equal(await menu.getByRole('button',{name:/^(Visit |Entrance|Return$)/}).count(),0)
    await click('Mail',nav)
    await click('New',menu)
    const subject=menu.getByLabel('Subject',{exact:true})
    await subject.fill('Unsigned draft')
    await click('Messages',nav)
    await menu.getByRole('button',{name:/Miles/}).click()
    await menu.getByText('Message Miles',{exact:true}).first().waitFor()
    await click('Mail',nav)
    assert.equal(await subject.inputValue(),'Unsigned draft')
    const to = menu.getByLabel('To', { exact: true })
    const roster = await to.locator('option:not([value="everyone"])').allTextContents()
    assert(roster.length > 1)
    const audience = `Everyone · ${roster.length} employees`
    await to.selectOption({ label: audience })
    assert.equal(await menu.getByText('Cc',{exact:true}).count(), 0)
    await subject.fill('Office notice')
    await menu.getByLabel('Message',{exact:true}).fill('The north lobby is open.')
    await click('Send',menu)
    await menu.locator('.mailRead').getByText(audience,{exact:true}).waitFor()
    const receipt = await menu.locator('.mailRead').innerText()
    for (const person of roster) assert(receipt.includes(person.split(' · ')[0]))
    await click('Sent',menu)
    assert.equal(await menu.getByRole('button',{name:/To Everyone.*Office notice/}).count(),1)
    await click('Inbox',menu)
    await page.keyboard.press('Escape')
    await menu.waitFor({state:'hidden'})
    await commands()
    await button('Inbox',menu).waitFor()
    assert.equal(await button('Mail',nav).getAttribute('aria-current'),'page')
    await click('My work',nav)
    await menu.getByRole('button',{name:/^W-42/}).click()
    await button('Back to list',menu).waitFor()
    assert.equal(await menu.locator('.fw-close:visible').count(),1)
    await click('Back to list',menu)
    await menu.getByRole('button',{name:/^W-42/}).click()
    await page.keyboard.press('Escape')
    await button("Back to list",menu).waitFor({ state:"hidden" })
    await page.keyboard.press("Escape")
    await menu.waitFor({state:'hidden'})
    await commands()
    assert.equal(await button('My work',nav).getAttribute('aria-current'),'page')
    await click('Library',nav)
    await menu.getByText('Library · Principles',{exact:true}).first().waitFor()
    await click('Meetings',nav)
    await menu.getByText('Meetings · All hands',{exact:true}).waitFor()
    await unlocked()
    await page.setViewportSize({width:340,height:640})
    await page.locator('html[data-layout=mobile]').waitFor()
    await click('Mail',nav)
    await button('Inbox',menu).waitFor()
    assert(await menu.evaluate(el=>el.scrollWidth===el.clientWidth))
    await page.keyboard.press('Escape')
    await menu.waitFor({state:'hidden'})
  } else {
    // Restart at the clear entrance and measure the saved camera over equal frame intervals.
    await pose()
    await page.evaluate((id) => localStorage.removeItem('ao/walk/' + id + '/64'), company)
    await office()
    const start = await pose()
    await office()
    await canvas.focus()
    await page.clock.pauseAt(new Date(Date.now() + 1000))
    const { keyboard, clock } = page
    await keyboard.down('w')
    await clock.runFor(160)
    await keyboard.down('ShiftLeft')
    await clock.runFor(160)
    await keyboard.up('ShiftLeft')
    await clock.runFor(160)
    await keyboard.up('w')
    await keyboard.down('ShiftRight')
    await clock.runFor(160)
    await keyboard.down('ArrowRight')
    await clock.runFor(160)
    await keyboard.up('ArrowRight')
    await keyboard.up('ShiftRight')
    await clock.resume()
    const end = await pose()
    const forward = start.z - end.z
    const right = end.x - start.x
    console.log('Walk/run/walk and right Shift + arrow distances', forward, right)
    assert(Math.abs(forward - 1.92) < 0.06, 'Shift must engage and release while walking')
    assert(Math.abs(right - 0.96) < 0.1, 'Holding Shift before an arrow must also run')
  }
  assert.deepEqual(errors, [])
  await page.close()
  console.log('PASS', denied ? 'denied lock fallback' : 'native mouse lock, commands, navigation and meetings')
}

let browser
try {
  browser = await chromium.launch()
  await exercise(browser, false)
  await exercise(browser, true)
} finally {
  await browser?.close()
  await server.close()
}
