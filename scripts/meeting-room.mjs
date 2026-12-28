// Run after building the desktop app. The runner receives only synthetic
// local model traffic, and Playwright is restricted to its disposable origin.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = '43978'
const origin = 'http://127.0.0.1:' + port
const local = { name: 'meeting-fixture:1b', size: 15000000, digest: 'b'.repeat(64) }
const model = local.name + '@' + local.digest
const agenda = 'When should the school order be packed?'
const note = 'Please leave time for a label check before pickup.'
const lines = [
  { body: 'Julian, is the first packing table free before nine?', next: 'E-102' },
  { body: 'Yes. I can have the boxes ready for the school by eight.', next: 'E-101' },
  { body: 'We agreed to pack by eight and check the labels before pickup.', next: '' },
]
const participants = [
  ['E-101', 'Miles', 'Stock clerk'],
  ['E-102', 'Julian', 'Operations reviewer'],
]
const discussion = [
  agenda,
  ...lines.map(({ body }, i) => `${participants[i % 2][0]}: ${body}`),
  `Owner: ${note}`,
].join('\n')

function fixture() {
  assert(process.send)
  let turn = 0
  globalThis.fetch = async (url, options) => {
    try {
      if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [local] })
      assert.equal(url, 'http://127.0.0.1:11434/api/generate')
      const input = JSON.parse(options.body)
      assert.equal(input.model, local.name)
      assert(input.prompt.includes(agenda))
      const i = turn++
      assert(i < lines.length + participants.length, 'Unexpected extra generation')
      const speaking = i < lines.length
      if (speaking) {
        assert.deepEqual(input.format.required, ['body', 'next'])
        assert.deepEqual(input.format.properties.next.enum, [lines[i].next])
        assert.equal(input.prompt.includes(note), i === 2)
      } else {
        const [, name, role] = participants[i - lines.length]
        assert.deepEqual(input.format.required, ['action', 'brief'])
        assert.deepEqual(input.format.properties.action.enum, ['pass', 'task'])
        assert(input.prompt.includes(`You are ${name}, ${role},`))
        assert(input.prompt.includes('Private decision only.'))
        assert(input.prompt.includes('set action to "pass"'))
        assert(input.prompt.includes('Source: meeting "R-1"'))
        assert(input.prompt.includes(JSON.stringify(discussion)))
      }
      // Leave each synthetic turn in flight until the GUI has been exercised.
      const permit = once(process, 'message', { signal: AbortSignal.timeout(70000) })
      process.send(i)
      assert.equal((await permit)[0], i)
      return Response.json({
        done: true,
        prompt_eval_count: 120,
        eval_count: 19,
        response: JSON.stringify(speaking ? lines[i] : { action: 'pass', brief: '' }),
      })
    } catch (error) {
      process.send('Unexpected synthetic request: ' + error.message.slice(0, 280))
      throw error
    }
  }
}

async function run() {
  const { chromium } = await import('playwright')
  const root = mkdtempSync(join(tmpdir(), 'ao-meeting-room-'))
  const id = randomUUID()
  const errors = []
  const calls = []
  let runner, exited, session, browser, page
  async function call(endpoint, body = {}) {
    const r = await fetch(origin + '/api/' + endpoint, {
      method: 'POST',
      headers: { Origin: origin, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    const result = await r.json()
    assert(r.ok, result.error)
    return result
  }
  async function requested(turn) {
    if (calls.length === turn) await once(runner, 'message', { signal: AbortSignal.timeout(15000) })
    assert.equal(calls[turn], turn)
  }
  async function release(turn) {
    await requested(turn)
    runner.send(turn)
  }
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const escape = () => page.keyboard.press('Escape')
  const shot = (name) => page.screenshot({ path: '.work/meeting-room-' + name + '.png' })
  const full = { width: 1366, height: 830 }
  const compact = { width: 390, height: 780 }
  try {
    mkdirSync('.work', { recursive: true })
    cpSync('dist', join(root, 'web'), { recursive: true })
    cpSync('build/runner.cjs', join(root, 'runner.cjs'))
    const home = join(root, 'data')
    mkdirSync(home)
    runner = spawn(process.execPath, ['--import', import.meta.url, join(root, 'runner.cjs')], {
      env: { AO_HOME: home, AO_WEB: join(root, 'web'), AO_PORT: port, AO_ROOM_FIXTURE: 'yes' },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    exited = once(runner, 'exit')
    runner.on('message', (event) => calls.push(event))
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => {
        throw Error('Meeting fixture runner failed to start.')
      }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    session = (await call('session', { ticket: new URLSearchParams(url.hash.slice(1)).get('ticket') }))
      .session
    const staff = [
      ['Miles', 'Stock clerk', '#22803b'],
      ['Julian', 'Operations reviewer', '#166ecd'],
      ['Marco', 'Writer', '#aa422b'],
    ].map(([name, role, color]) => ({
      name,
      roles: [role],
      color,
      model,
      personality: 'Practical and precise.',
      charter: 'Coordinate pickup orders.',
    }))
    await call('command', {
      company: id,
      request: randomUUID(),
      expected: 0,
      command: {
        type: 'create',
        name: 'School supplies',
        positions: 16,
        owner: 'Adam',
        zone: 'UTC',
        people: staff,
        model,
      },
    })
    browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
    page = await browser.newPage({ viewport: full })
    page.setDefaultTimeout(10000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.addInitScript((value) => sessionStorage.setItem('office-session', value), session)
    await page.goto(origin)
    await button('3D office').click()
    const canvas = page.locator('.ao-map canvas')
    const inspector = page.getByRole('complementary')
    const menu = page.getByRole('dialog', { name: 'Office commands' })
    const caption = button('Open meeting')
    const walking = page.locator('.ao-spatial[data-walking=true]')
    const still = page.locator('.ao-spatial[data-walking=false]')
    await canvas.waitFor()
    await page.locator('.ao-loading').waitFor({ state: 'hidden' })
    await escape()
    await button('Meetings', menu).click()
    await inspector.getByLabel('Chair', { exact: true }).selectOption('E-101')
    await inspector.getByLabel('Invite Julian · E-102', { exact: true }).check()
    await inspector.getByLabel('Agenda', { exact: true }).fill(agenda)
    await inspector.getByLabel('Turn limit', { exact: true }).fill('3')
    await button('Start meeting', inspector).click()
    await walking.waitFor()
    await caption.filter({ hasText: agenda }).waitFor()
    await escape()
    await button('Stop walking', menu).waitFor()
    await escape()
    await menu.waitFor({ state: 'hidden' })
    // A coworker moving desks rebuilds the scene. The owner's journey
    // should still finish at the meeting without another Join command.
    await requested(0)
    const duringWalk = await call('snapshot?company=' + id)
    await call('command', {
      company: id,
      request: randomUUID(),
      expected: duringWalk.revision,
      command: { type: 'move', id: 'E-103', station: 'C05' },
    })
    await still.waitFor({ timeout: 35000 })
    assert((await caption.innerText()).includes('Conference N'))

    // Aim through the actual 3D view at each side of the far row of chairs.
    // Terrain and actors have separate hit targets. Verify the shirt pixels too.
    async function seated() {
      const area = await canvas.boundingBox()
      for (const [name, side] of [
        ['Miles', -1],
        ['Julian', 1],
      ]) {
        const x = area.x + area.width / 2 + side * area.height * 0.205
        const y = area.y + area.height * 0.39
        const target = page.locator('.ao-identify').filter({ hasText: name })
        await page.mouse.move(x, y)
        await target.waitFor()
      }
      await page.mouse.move(2, 2)
      await page.waitForTimeout(350)
      const pixels = await page.evaluate(
        async (encoded) => {
          const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
          const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
          ctx.drawImage(image, 0, 0)
          const { data } = ctx.getImageData(0, 0, image.width, image.height)
          const counts = [0, 0]
          for (let y = Math.floor(image.height * 0.4); y < image.height * 0.57; y++) {
            for (let x = 0; x < image.width; x++) {
              const i = (y * image.width + x) * 4
              const r = data[i],
                g = data[i + 1],
                b = data[i + 2]
              if (x < image.width / 2 && g > 1.5 * r && g > 1.5 * b && g > 65) counts[0]++
              if (x > image.width / 2 && b > 1.5 * r && b > 1.4 * g && b > 90) counts[1]++
            }
          }
          return counts
        },
        (await canvas.screenshot()).toString('base64'),
      )
      assert(
        pixels.every((count) => count > 120),
        'Both seated shirt colors must appear in the room: ' + pixels,
      )
      const box = await caption.boundingBox()
      const view = page.viewportSize()
      assert(
        box.x >= 0 && box.x + box.width <= view.width && box.y + box.height < area.y + area.height * 0.35,
      )
      assert.equal(await page.locator('.ao-recover').count(), 0)
    }
    // Crossing the doorway can momentarily cover both hit targets. The full
    // width resting frame is restored when the final walker takes a seat.
    await page.waitForFunction(() => document.querySelector('.ao-map canvas').width > 600, undefined, {
      timeout: 39000,
    })
    await seated()
    const area = await canvas.boundingBox()
    await page.mouse.click(area.x + area.width / 2 + area.height * 0.205, area.y + area.height * 0.39)
    await inspector.getByText('Message Julian', { exact: true }).first().waitFor()
    await escape()
    await caption.waitFor()
    await button('Hide conversation').click()
    const joinLive = button('Join meeting · Conference N')
    await joinLive.waitFor()
    await shot('shortcut')
    await joinLive.click()
    await caption.waitFor()
    await release(0)
    await caption.filter({ hasText: lines[0].body }).waitFor()
    await shot('full')
    await caption.click()
    await inspector.getByText('Speaking · Julian', { exact: true }).waitFor()
    await inspector.getByLabel('Meeting message', { exact: true }).fill(note)
    await button('Send', inspector).click()
    await inspector.locator('pre').filter({ hasText: note }).waitFor()
    await button('Join at Conference N', inspector).click()
    await caption.filter({ hasText: 'Conference N' }).waitFor()
    await still.waitFor()
    await release(1)
    // The transcript retains the owner remark after the in-flight turn even
    // when the live caption follows the most recently received message.
    await caption.filter({ hasText: 'Conference N' }).waitFor()
    await page.setViewportSize(compact)
    await page.locator('html[data-layout=mobile]').waitFor()
    await page.waitForTimeout(350)
    await seated()
    await shot('compact')
    await caption.click()
    await inspector.getByText('Speaking · Miles', { exact: true }).waitFor()
    await inspector.getByText(lines[1].body, { exact: true }).waitFor()
    await inspector.getByLabel('Meeting message', { exact: true }).waitFor()
    await shot('compact-talk')
    await escape()
    await caption.waitFor()
    await button('Hide conversation').click()
    await button('2D office').click()
    await page.locator('svg [data-walking="E-101"][data-room="Conference N"]').waitFor()
    await joinLive.click()
    await caption.waitFor()
    const toolbar = await button('Fit').boundingBox()
    assert((await caption.boundingBox()).y > toolbar.y + toolbar.height)
    await shot('floor')
    await release(2)
    await caption.filter({ hasText: 'Meeting ended' }).waitFor()
    await button('Hide conversation').click()
    await caption.waitFor({ state: 'hidden' })
    await button('View meeting · Conference N').waitFor()
    // Freeze the first private assessment so that the three meeting receipts
    // and the outstanding request are visible in the same ledger snapshot.
    await requested(3)
    const usage = page.getByRole('dialog', { name: 'Usage and reports' })
    await button('Usage and reports · 417 confirmed tokens · Pending').click()
    const totals = usage.getByRole('table', { name: 'AI usage' })
    await totals.getByRole('row', { name: 'Confirmed tokens 417 417', exact: true }).waitFor()
    await totals.getByRole('row', { name: 'Input 360 360', exact: true }).waitFor()
    await totals.getByRole('row', { name: 'Output 57 57', exact: true }).waitFor()
    await totals.getByRole('row', { name: 'Missing receipts 1 1', exact: true }).waitFor()
    await totals.getByRole('row', { name: 'Est. API spend — —', exact: true }).waitFor()
    assert(await usage.evaluate((el) => el.scrollWidth <= el.clientWidth), 'Usage overflow on mobile')
    await escape()
    await usage.waitFor({ state: 'hidden' })
    assert.equal(await menu.isVisible(), false)
    await page.setViewportSize(full)
    const hiddenSeats = () => page.locator('svg [data-seated="E-101"], svg [data-seated="E-102"]')
    await page.locator('svg [data-walking="E-101"]').waitFor()
    assert.equal(await hiddenSeats().count(), 2)
    for (const seat of await hiddenSeats().all()) assert(!(await seat.isVisible()))
    await page.locator('svg [data-seated="E-103"]').waitFor()
    await release(3)
    await release(4)
    await page.locator('svg [data-walking="E-101"]').waitFor({ state: 'hidden', timeout: 60000 })
    await button('View meeting · Conference N').waitFor({ state: 'hidden' })
    for (const seat of await hiddenSeats().all()) await seat.waitFor()
    await button('Usage and reports · 695 tokens').click()
    for (const name of [
      'Confirmed tokens 695 695',
      'Input 600 600',
      'Output 95 95',
      'Local models 695 695',
      'Est. API spend — —',
    ])
      await totals.getByRole('row', { name, exact: true }).waitFor()
    assert.equal(await totals.getByRole('row', { name: /Missing receipts/ }).count(), 0)
    await escape()
    await usage.waitFor({ state: 'hidden' })
    const c = await call('snapshot?company=' + id)
    assert.equal(c.meetings.length, 1)
    const [meeting] = c.meetings
    assert.equal(meeting.state, 'complete')
    assert.deepEqual(
      meeting.lines.map((l) => l.body),
      lines.map((l) => l.body),
    )
    assert.deepEqual(
      meeting.notes.map((n) => [n.after, n.body]),
      [[2, note]],
    )
    assert.equal(c.jobs.length, 0)
    assert.equal(c.attention.length, 0)
    assert.equal(c.memos.length, participants.length)
    for (const [index, [recipient]] of participants.entries()) {
      const m = c.memos[index]
      assert.equal(m.recipient, recipient)
      assert.deepEqual(m.context, { kind: 'meeting', source: meeting.id })
      assert.equal(m.body, discussion)
      assert.equal(m.state, 'answered')
      const turn = c.turns[lines.length + index]
      assert.equal(turn.employee, recipient)
      assert.equal(turn.work, m.id)
      assert.equal(turn.response, 'PASS')
    }
    assert.equal(c.turns.length, 5)
    assert(c.turns.every((t) => t.status === 'verified' && t.input === 120 && t.output === 19))
    assert.deepEqual(calls, [0, 1, 2, 3, 4])
    assert.deepEqual(errors, [])
    console.log(
      'PASS · auto-join through scene refresh, 3D and 2D shortcuts, Escape, seated attendee clicks and pixels, compact captions, owner remark, return to desks. Three meeting turns and two private follow-ups.',
    )
  } catch (e) {
    if (page) {
      await shot('failure').catch(() => {})
      console.error(
        'Screen',
        (
          await page
            .locator('body')
            .innerText({ timeout: 600 })
            .catch(() => '')
        ).slice(-750),
        'Synthetic turns',
        calls,
      )
    }
    throw e
  } finally {
    await browser?.close()
    if (runner) {
      runner.kill()
      const force = setTimeout(() => runner.kill('SIGKILL'), 5000)
      try {
        await exited
      } finally {
        clearTimeout(force)
      }
    }
    rmSync(root, { recursive: true, force: true })
  }
}
if (process.env.AO_ROOM_FIXTURE === 'yes') fixture()
else await run()
