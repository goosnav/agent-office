// Run with node --import tsx scripts/schedule.ts after building the desktop app.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright'
import { analysts } from '../src/core/team'
import { Store } from '../src/runner/store'

const port = '43974'
const origin = `http://127.0.0.1:${port}`
const fixture = { name: 'schedule-fixture:1b', size: 15000000, digest: 'a'.repeat(64) }
const model = `${fixture.name}@${fixture.digest}`

// Preload this guard in the runner, even if a regression tries to start work right away.
if (process.env.AO_SCHEDULE_FIXTURE) {
  globalThis.fetch = async (url) => {
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [fixture] })
    process.send?.('Unexpected provider request')
    throw Error('Only the fixture model list is available.')
  }
} else await run()

function seed(home: string) {
  const store = new Store(join(home, 'companies'))
  try {
    store.apply({
      company: randomUUID(),
      request: randomUUID(),
      expected: 0,
      command: {
        type: 'create',
        name: 'Harbor Supplies',
        owner: 'Alex',
        positions: 16,
        zone: 'UTC',
        model,
        people: analysts.map((p) => ({ ...p, model })),
      },
    })
  } finally {
    store.close()
  }
}

async function exercise(page: Page) {
  const rail = page.getByRole('navigation', { name: 'Directory' })
  const panel = page.getByRole('complementary', { name: 'Inspector' })
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  const field = (name: string) => panel.getByLabel(name, { exact: true })
  const task = panel.getByRole('textbox', { name: 'Task', exact: true })
  const schedules = panel.getByRole('region', { name: 'Scheduled tasks' })
  const upcoming = (date: string) => schedules.getByText(date).filter({ visible: true }).waitFor()
  const brief = 'Summarize orders awaiting pickup.'
  const confirms: string[] = []
  page.on('dialog', async (prompt) => {
    confirms.push(prompt.type())
    await prompt.accept()
  })

  async function save(name: string, action: string) {
    const [response] = await Promise.all([
      page.waitForResponse(`${origin}/api/command`),
      button(name).click(),
    ])
    const result = await response.json()
    assert(response.ok(), result.error)
    const event = result.snapshot.events.at(-1).schedule
    assert.equal(event.action, action, name)
    assert.deepEqual(result.snapshot.jobs, [], name)
    assert.deepEqual(result.snapshot.turns, [], name)
    return event
  }
  async function checkWidth(width: number, state: 'preview' | 'active') {
    await page.setViewportSize({ width, height: 800 })
    await page.locator(`html[data-layout="${width === 390 ? 'mobile' : 'desktop'}"]`).waitFor()
    const fits = await panel.locator('.inspectScroll').evaluate((el) => {
      const box = el.getBoundingClientRect()
      return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth
    })
    assert(fits, `Inspector overflow at ${width}`)
    if (process.env.AO_SCHEDULE_SHOTS) {
      await button(state === 'preview' ? 'Schedule task' : 'Pause schedule').scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(process.env.AO_SCHEDULE_SHOTS, `schedule-${state}-${width}.png`) })
    }
  }

  await page.getByRole('button', { name: 'List', exact: true }).click()
  for (const p of analysts) await page.getByLabel(`Select ${p.name}`, { exact: true }).check()
  await page.getByRole('button', { name: 'Assign to group' }).click()
  await button('Assign now').waitFor()
  assert.equal(await field('Repeat').count(), 0)
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await page.getByRole('button', { name: 'Map', exact: true }).click()
  await rail.getByRole('button', { name: /Miles/ }).click()
  await button('Assign').click()
  await field('Request a review').check()
  assert.equal(await field('Repeat').count(), 0)
  await field('Request a review').uncheck()
  await task.fill(brief)
  assert(await button('Assign now').isEnabled())
  await field('Repeat').check()
  assert.equal(await button('Assign now').count(), 0)
  const day = panel.getByRole('combobox', { name: 'Day of week' })
  for (const cadence of ['daily', 'weekdays', 'weekly']) {
    await panel.getByRole('combobox', { name: 'Frequency' }).selectOption(cadence)
    assert.equal(await day.isVisible(), cadence === 'weekly')
  }
  // Stay several days ahead of the runner's actual clock, even across UTC midnight.
  const first = new Date(Date.now() + 3 * 86_400_000)
  first.setUTCHours(14, 35, 0, 0)
  const weekday = first.getUTCDay()
  await day.selectOption(String(weekday))
  await field('Run at').fill('14:35')
  const preview = panel.getByRole('list', { name: 'Next runs' }).getByRole('listitem')
  await preview.nth(2).waitFor()
  const dates = await preview.allInnerTexts()
  assert.equal(dates.length, 3)
  assert.equal(new Set(dates).size, 3)
  await checkWidth(1280, 'preview')
  await checkWidth(390, 'preview')

  const saved = await save('Schedule task', 'save')
  assert.equal(saved.owner, 'E-101')
  assert.equal(saved.brief, brief)
  assert.deepEqual(saved.calendar, { cadence: 'weekly', time: '14:35', zone: 'UTC', weekday })
  assert.equal(saved.next, first.getTime())
  await button('Pause schedule').waitFor()
  assert.equal(await button('Progress').getAttribute('aria-pressed'), 'true')
  assert((await schedules.innerText()).includes(brief))
  await upcoming(dates[0])
  await checkWidth(390, 'active')
  await button('Edit schedule').click()
  assert.equal(await task.inputValue(), brief)
  const updated = 'Summarize pickup orders by store.'
  await task.fill(updated)
  const edited = await save('Save schedule', 'save')
  assert.equal(edited.id, saved.id)
  assert.equal(edited.brief, updated)
  await upcoming(dates[0])
  const skipped = await save('Skip next run', 'skip')
  assert.equal(skipped.next, saved.next + 7 * 86_400_000)
  await upcoming(dates[1])
  await checkWidth(1280, 'active')
  await save('Pause schedule', 'pause')
  await button('Resume schedule').waitFor()
  await page.reload()
  await button('Resume schedule').waitFor()
  await rail.getByRole('button', { name: /Julian/ }).click()
  await schedules.waitFor({ state: 'hidden' })
  await rail.getByRole('button', { name: 'Assignments', exact: true }).click()
  assert((await schedules.innerText()).includes(updated))
  const resumed = await save('Resume schedule', 'resume')
  assert.equal(resumed.next, skipped.next)
  await button('Pause schedule').waitFor()
  await upcoming(dates[1])
  confirms.length = 0
  await save('Cancel schedule', 'cancel')
  assert.deepEqual(confirms, ['confirm'])
  await schedules.waitFor({ state: 'hidden' })
}

async function run() {
  const home = mkdtempSync(join(tmpdir(), 'ao-schedule-'))
  const errors: string[] = []
  try {
    seed(home)
    const args = ['--import', 'tsx', '--import', import.meta.url, 'build/runner.cjs']
    const runner = spawn(process.execPath, args, {
      env: { AO_PORT: port, AO_HOME: home, AO_SCHEDULE_FIXTURE: '1', HOME: home, PATH: home },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    const exited = once(runner, 'exit')
    runner.on('message', (message: string) => errors.push(message))
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
    try {
      assert(runner.stdout)
      const [line] = await once(runner.stdout, 'data', { signal: AbortSignal.timeout(10000) })
      const url = new URL(String(line).trim().split(' ').at(-1) ?? '')
      assert.equal(url.origin, origin)
      assert(url.hash.startsWith('#ticket='))
      browser = await chromium.launch()
      const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
        serviceWorkers: 'block',
        timezoneId: 'Asia/Tokyo',
      })
      page.setDefaultTimeout(8000)
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
      )
      await page.goto(url.href)
      await exercise(page)
    } finally {
      runner.kill()
      await exited
      await browser?.close()
    }
    assert.deepEqual(errors, [])
    console.log(
      'PASS · Scheduled task preview, edit, skip, pause, reload, resume and cancel. No immediate work.',
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
