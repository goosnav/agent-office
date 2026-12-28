// Run after the desktop build with Git, local llama3.2:1b and the Linux tool sandbox.
// The disposable company makes two real model calls and runs one approved local tool.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { once } from 'node:events'
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const port = '43995'
const origin = `http://127.0.0.1:${port}`
const tag = 'llama3.2:1b'
const employee = 'E-101'
const home = mkdtempSync(join(tmpdir(), 'Agent Office folders — '))
const company = join(home, 'companies', 'company-001')
const desk = join(company, 'desks', employee)
const messages = join(desk, 'messages')
const receipts = join(company, 'receipts')
const errors = []
let browser, runner, exited, page

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const click = (scope, name) => button(scope, name).click()
const label = (scope, name) => scope.getByLabel(name, { exact: true })
const text = (scope, value) => scope.getByText(value, { exact: true })
const read = (path) => readFileSync(path, 'utf8')

async function launch() {
  runner = spawn(process.execPath, ['build/runner.cjs'], {
    env: { AO_HOME: home, AO_PORT: port },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  exited = once(runner, 'exit')
  const [line] = await Promise.race([
    once(runner.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
    exited.then(() => {
      throw Error('Folder test runner exited before startup.')
    }),
  ])
  const url = new URL(String(line).trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  assert(url.hash.startsWith('#ticket='))
  browser = await chromium.launch()
  page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  await page.goto(url.href)
}

async function setup() {
  const form = page.getByRole('dialog', { name: 'New company', exact: true })
  await label(form, 'Company template').selectOption({ label: 'Service desk' })
  await label(form, 'Company name').fill('Storage support')
  await label(form, 'Your name').fill('Adam')
  await click(form, 'Next')
  await click(form, 'Next')
  await label(form, 'Employee').selectOption({ index: 2 })
  await click(form, 'Remove')
  await click(form, 'Remove')
  assert.equal(await label(form, 'Name').inputValue(), 'Isaac')
  await click(form, 'Next')
  await label(form, 'AI source').selectOption('ollama')
  await label(form, 'AI model').selectOption({ label: tag })
  await form.getByLabel(/Develop profiles with AI/).uncheck()
  await form.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
  await click(form, 'Create company')
  await form.waitFor({ state: 'hidden' })
  const menus = page.locator('header.menus')
  await click(menus, 'File')
  await click(menus, 'Keep working after close')
  await text(page, 'Background on').waitFor()
}

// Neither source repositories nor clones use the developer's Git configuration or remote transports.
function clone(name, file, content, target) {
  const source = join(home, 'source-' + name)
  function git(...args) {
    execFileSync('git', args, {
      cwd: home,
      env: { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' },
    })
  }
  git('init', '-q', '-b', 'main', source)
  writeFileSync(join(source, file), content)
  git('-C', source, 'add', '--', file)
  git(
    '-C',
    source,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Fixture',
  )
  git('clone', '-q', '--no-hardlinks', source, target)
}

const readme = (cost) => `Monthly storage cost: ${cost} dollars.\n`
const tool = 'return input.trim().toUpperCase()\n'
const toolDigest = createHash('sha256').update(tool).digest('hex')

async function repository(panel, root, name, file, content) {
  const library = root === 'library'
  await click(page.getByRole('navigation'), library ? 'Library' : 'Supply Corner')
  const path = label(panel, library ? 'Library folder' : 'Tools folder')
  assert.equal(await path.inputValue(), join(company, root))
  assert.equal(await path.isEditable(), false)
  const repo = button(panel, name)
  assert.equal(await repo.count(), 0)
  const target = join(company, root, name)
  clone(name, file, content, target)
  await text(repo, 'Repository').waitFor()
  if (library) await click(panel, 'Browse ' + name)
  else await repo.click()
  await click(panel, file)
  await text(panel, content.trim()).waitFor()
  if (library) {
    await text(panel, '@library/brain/README.md').waitFor()
    writeFileSync(join(target, file), readme('341'))
    await text(panel, readme('341').trim()).waitFor()
    assert.equal(await text(panel, content.trim()).count(), 0)
  }
  await click(panel, 'Up one folder')
  await text(repo, 'Repository').waitFor()
  const removed = join(home, 'removed-' + name)
  renameSync(target, removed)
  await repo.waitFor({ state: 'detached' })
  renameSync(removed, target)
  await text(repo, 'Repository').waitFor()
  if (!library) {
    const details = panel.locator('details').filter({ hasText: 'Approval for upcase' })
    await details.locator('summary').click()
    const approval = await details.locator('pre').innerText()
    assert.equal(approval, toolDigest + ' upcase')
    return approval
  }
}

async function deskFile(panel) {
  await page.getByRole('navigation').getByRole('button', { name: /Isaac/ }).click()
  await click(panel, 'Workspace')
  assert.equal(await label(panel, 'Local desk folder').inputValue(), desk)
  await text(panel, 'Add files to the files folder inside this desk.').waitFor()
  const name = 'shift note.md'
  const file = join(desk, 'files', name)
  const content = 'Call the warehouse before noon.'
  writeFileSync(file, content)
  await click(panel, name)
  await text(panel, content).waitFor()
  await text(panel, '@"desk/shift note.md"').waitFor()
  rmSync(file)
  await button(panel, name).waitFor({ state: 'detached' })
  assert.equal(await text(panel, content).count(), 0)
}

// A snapshot renews the runner's active-visitor lease. Observe only files until both answers arrive.
async function ask(title, question, expected) {
  const ticket = `${employee} ${title}.txt`
  writeFileSync(join(company, 'inbox', ticket), question, { flag: 'wx' })
  const deadline = Date.now() + 105000
  while (Date.now() < deadline) {
    assert.equal(runner.exitCode, null, 'Runner stopped while answering')
    const receipt = readdirSync(receipts)
      .filter((name) => name.endsWith('.txt'))
      .map((name) => read(join(receipts, name)))
      .find((value) => value.startsWith(ticket + '\n'))
    if (receipt) {
      const accepted = receipt.match(/^Accepted · M-(\d+) · E-101$/m)
      assert(accepted, receipt)
      const reply = `M-${Number(accepted[1]) + 1}`
      const file = join(messages, reply + '.txt')
      if (existsSync(file)) {
        const record = read(file)
        assert.match(record, /From E-101 · To E-01/)
        assert(record.slice(record.indexOf('\n\n') + 2).includes(expected), record)
        return { question, reply, record }
      }
    }
    await delay(400)
  }
  throw Error('Timed out waiting for the reply to ' + ticket)
}

async function verify(id, session, results) {
  const res = await fetch(origin + '/api/snapshot?company=' + encodeURIComponent(id), {
    method: 'POST',
    headers: { Origin: origin, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(12000),
  })
  assert(res.ok)
  const c = await res.json()
  assert(c.background && !c.example && c.employees.length === 2)
  assert.equal(c.turns.length, results.length)
  assert.equal(c.memos.length, results.length * 2)
  assert.deepEqual(JSON.parse(read(join(receipts, 'M-3-tool.json'))), {
    work: 'M-3',
    employee,
    tool: 'upcase',
    source: toolDigest,
    input: createHash('sha256').update('monsoon-7289').digest('hex'),
    output: 'MONSOON-7289',
  })
  for (const { question, reply, record } of results) {
    const answer = c.memos.find((m) => m.id === reply)
    const request = c.memos.find((m) => m.id === answer.replyTo)
    assert.equal(request.body, question)
    assert.equal(request.state, 'answered')
    assert.equal(answer.author, employee)
    assert(record.endsWith('\n\n' + answer.body + '\n'))
    const turn = c.turns.find((t) => t.work === request.id)
    assert.equal(turn.employee, employee)
    assert.equal(turn.status, 'verified')
    assert(turn.model.startsWith(tag + '@'))
    assert(turn.input > 0 && turn.output > 0)
    console.log(reply, turn.model, turn.input, 'in', turn.output, 'out', answer.body)
  }
}

try {
  await launch()
  await setup()
  const panel = page.getByRole('complementary')
  await repository(panel, 'library', 'brain', 'README.md', readme('163'))
  const approval = await repository(panel, 'tools', 'upcase', 'office-tool.js', tool)
  await deskFile(panel)
  const id = await label(page, 'Company').inputValue()
  const session = await page.evaluate(() => sessionStorage.getItem('office-session'))
  assert(session && id)
  await browser.close()
  console.log('Folder changes and tool digest verified. Chromium closed.')
  await delay(9000) // Longer than the scheduler's eight-second active-visitor grace period.
  const cost = String(randomInt(500, 1000))
  writeFileSync(join(company, 'library', 'brain', 'README.md'), readme(cost))
  const first = await ask(
    'question',
    'According to @library/brain/README.md what is the monthly storage cost in dollars? Reply with just the number.',
    cost,
  )
  assert(!first.record.includes('Local tool ·'))
  appendFileSync(join(desk, 'tools.txt'), approval + '\n')
  const second = await ask(
    'uppercase',
    '@tools/upcase monsoon-7289',
    `Local tool · upcase · SHA-256 ${toolDigest}\nMONSOON-7289`,
  )
  await verify(id, session, [first, second])
  assert.deepEqual(errors, [])
  console.log('PASS · Local clones, live edits and removal, two metered replies with the browser closed.')
} catch (error) {
  if (page && !page.isClosed())
    console.error(
      (
        await page
          .locator('body')
          .innerText({ timeout: 1200 })
          .catch(() => '')
      ).slice(-1300),
    )
  if (errors.length) console.error(errors)
  throw error
} finally {
  if (runner) {
    runner.kill()
    await exited
  }
  await browser?.close()
  rmSync(home, { recursive: true, force: true })
}
