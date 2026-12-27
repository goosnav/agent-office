// Run against the isolated SQLite company retained by AO_KEEP_TRIAL=1 npm run test:interview.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { chromium } from 'playwright'
import { observations } from '../src/core/guidance'
import { interviews } from '../src/core/interview'
import { Store } from '../src/runner/store'

const home = process.argv[2]
assert(
  home && /[/\\]office-interview-[a-zA-Z0-9]+$/.test(home),
  'Provide the directory printed by the isolated interview trial.',
)
const store = new Store(home)
const c = store.all().find((x) => x.name === 'West receiving')!
const companyFolder = store.workspace(c.id).path
assert(companyFolder)
store.close()
assert.equal(c.name, 'West receiving')
const [r] = interviews(c)
assert(r)
const notes = observations(c, r.employee)
const stage = mkdtempSync(join(tmpdir(), 'office-report-'))
mkdirSync(join(stage, 'companies'))
copyFileSync(join(home, c.id + '.sqlite'), join(stage, 'companies', c.id + '.sqlite'))
const folder = join(stage, 'companies', basename(companyFolder))
mkdirSync(folder)
copyFileSync(join(companyFolder, '.company-id'), join(folder, '.company-id'))
const runner = spawn(process.execPath, ['build/runner.cjs'], {
  env: { AO_PORT: '43994', AO_HOME: stage },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const closed = once(runner, 'exit')
let browser
try {
  const url = String((await once(runner.stdout, 'data'))[0])
    .trim()
    .split(' ')
    .at(-1)!
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 } })
  page.setDefaultTimeout(8000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
  await page.goto(url)
  await page.getByLabel('Company', { exact: true }).selectOption(c.id)
  await page.getByText('Jack', { exact: false }).first().waitFor()
  await click('Management')
  const panel = page.getByRole('complementary')
  await panel.getByText('Interview answer to Robert', { exact: false }).first().waitFor()
  const chat = await panel.innerText()
  assert(chat.includes(r.question) && chat.includes(r.answer.body))
  assert(!chat.includes('Interview details') && !chat.includes('Advanced guidance'))
  await click('Performance')
  await panel.getByRole('button', { name: /Miles.*E-101/ }).click()
  const pending = page.waitForEvent('download')
  await click('Download report')
  const bytes = readFileSync(await (await pending).path(), 'utf8')
  const staff = await panel.innerText()
  for (const line of [r.question, r.answer.body, r.answer.report, ...notes.map((n) => n.body)])
    if (line) assert(bytes.includes(line))
  assert(!staff.includes('Input tokens') && !staff.includes('Possible style'))
  for (const line of [r.answer.report, ...notes.map((n) => n.body)]) if (line) assert(!staff.includes(line))
  assert.deepEqual(errors, [])
  console.log(
    'Checked real conversation and report download. Private observations',
    notes.length,
    'Report bytes',
    Buffer.byteLength(bytes),
  )
} finally {
  await browser?.close()
  runner.kill()
  await closed
  rmSync(stage, { recursive: true, force: true })
}
