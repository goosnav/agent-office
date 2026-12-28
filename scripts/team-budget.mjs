// Run after the desktop build. Create two independent companies with identical
// employee IDs, then configure the first exclusively through the GUI.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = '43977'
const origin = 'http://127.0.0.1:' + port
const local = { name: 'team-fixture:1b', size: 15000000, digest: 'b'.repeat(64) }
const model = local.name + '@' + local.digest

if (process.env.AO_TEAM_FIXTURE === 'yes') {
  assert(process.send)
  globalThis.fetch = async (url) => {
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json({ models: [local] })
    process.send('Unexpected network or generation request')
    throw Error('Only the fixture model list is available.')
  }
} else await run()

async function run() {
  const { chromium } = await import('playwright')
  const root = mkdtempSync(join(tmpdir(), 'ao-team-budget-'))
  const home = join(root, 'data')
  const errors = []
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
  const suggestion = 'Compare pickup orders to the packing list.'
  async function create(name) {
    const company = randomUUID()
    const people = [
      ['Robert', 'Operations manager', '#22803b'],
      ['Julian', 'Team lead', '#166ecd'],
      ['Miles', 'Stock clerk', '#aa422b'],
    ].map(([name, role, color]) => ({
      name,
      roles: [role],
      color,
      model,
      personality: 'Practical and precise.',
      charter: 'Coordinate pickup orders.',
      ...(name === 'Robert' && { objective: suggestion }),
    }))
    if (name === 'Warehouse supplies') people.push({ ...people[2] })
    await call('command', {
      company,
      request: randomUUID(),
      expected: 0,
      command: { type: 'create', name, positions: 16, owner: 'Adam', zone: 'UTC', people, model },
    })
    return company
  }

  try {
    mkdirSync(home, { mode: 0o700 })
    writeFileSync(join(home, 'native-access.txt'), 'full\n', {mode: 0o600})
    cpSync('dist', join(root, 'web'), { recursive: true })
    cpSync('build/runner.cjs', join(root, 'runner.cjs'))
    runner = spawn(process.execPath, ['--import', import.meta.url, join(root, 'runner.cjs')], {
      env: {
        AO_HOME: home,
        AO_WEB: join(root, 'web'),
        AO_PORT: port,
        AO_TEAM_FIXTURE: 'yes',
        HOME: root,
        PATH: root,
      },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    })
    exited = once(runner, 'exit')
    runner.on('message', (event) => errors.push(event))
    const [line] = await Promise.race([
      once(runner.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
      exited.then(() => {
        throw Error('Team fixture runner failed to start.')
      }),
    ])
    const url = new URL(String(line).trim().split(' ').at(-1))
    assert.equal(url.origin, origin)
    session = (await call('session', { ticket: new URLSearchParams(url.hash.slice(1)).get('ticket') }))
      .session
    const id = await create('School supplies')
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1366, height: 830 }, locale: 'en-US' })
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.addInitScript((value) => sessionStorage.setItem('office-session', value), session)
    await page.goto(origin)

    const panel = page.getByRole('complementary')
    const label = (name) => panel.getByLabel(name, { exact: true })
    const click = (name, scope = panel) => scope.getByRole('button', { name, exact: true }).click()
    const open = (name) => click(name, page.getByRole('navigation', { name: 'Directory' }))
    const seen = (text) => panel.getByText(text, { exact: true }).waitFor()
    const employee = (id) => label('Employee').selectOption(id)
    const rank = label('Rank')
    const boss = label('Reports to')
    const supervisors = () => boss.locator('option:enabled').evaluateAll((rows) => rows.map((r) => r.value))
    const staffing = label('Allow staffing proposals')
    const save = async () => {
      await click('Save')
      await panel
        .locator('button:disabled')
        .filter({ hasText: /^Save$/ })
        .waitFor()
    }
    const objective = 'Review packing discrepancies and ask for missing counts.'
    const limits = {
      'Daily tokens': '150000',
      'Reserved for independent reviews': '30000',
      'Maximum ordinary burst': '22000',
      'Hours to refill the daily ordinary allocation': '6',
      'Manager hires across all teams': '3',
      'Input USD per million': '1.25',
      'Output USD per million': '4.75',
    }
    async function budget() {
      await open('Server Rack')
      await panel.getByText('Adjust token limits…', { exact: true }).click()
      await panel.getByText('API planning rates', { exact: true }).click()
    }

    const node = (tree, id) => tree.locator(`button[data-employee="${id}"]`)
    const chart = panel.getByRole('list', { name: 'Reporting lines', exact: true })
    const direct = (manager) =>
      chart.getByRole('list', { name: 'Reports to ' + manager, exact: true })
        .locator(':scope > li > button').evaluateAll((nodes) => nodes.map((n) => n.dataset.employee))
    await click('Logic', page)
    const logic = page.locator('.lg-team')
    await node(logic, 'E-102').click()
    assert.equal(await node(logic, 'E-102').getAttribute('aria-pressed'), 'true')
    assert.equal(await rank.inputValue(), 'specialist')
    await rank.selectOption('manager')
    assert(await staffing.isChecked())
    await label('Model').selectOption('Local rules')
    await click('Save profile')
    await node(logic, 'E-102').getByText('Local rules').waitFor()
    const promoted = await call('snapshot?company=' + id)
    assert.deepEqual(promoted.staffing, ['E-102'])
    assert.equal(promoted.employees[2].revision, 2)
    await node(logic, 'E-102').press('Enter')
    await rank.selectOption('specialist')
    assert(await staffing.isDisabled())
    assert(!(await staffing.isChecked()))
    await label('Model').selectOption(model)
    await click('Save profile')
    await node(logic, 'E-102').getByText(local.name).waitFor()
    assert.deepEqual((await call('snapshot?company=' + id)).staffing, [])
    await open('Management')
    await seen('Management · Off')
    assert.deepEqual(await direct('Adam · E-01'), ['E-101', 'E-102', 'E-103'])
    const [ceo, left, middle, right] = await chart.getByRole('button').evaluateAll((nodes) =>
      nodes.map((n) => {
        const { x, y, width } = n.getBoundingClientRect()
        return { center: x + width / 2, y, line: getComputedStyle(n.parentElement, '::after').borderLeftWidth }
      }),
    )
    assert(ceo.y < left.y && left.y === middle.y && middle.y === right.y)
    assert(left.center < ceo.center && ceo.center < right.center)
    for (const branch of [left, middle, right]) assert.equal(branch.line, '1px')
    await node(chart, 'E-01').click()
    assert.equal(await rank.count(), 0)
    assert.equal(await staffing.count(), 0)
    await node(chart, 'E-103').click()
    assert.equal(await rank.inputValue(), 'specialist')
    assert(await staffing.isDisabled())
    assert.deepEqual(await supervisors(), ['E-01'])
    await rank.selectOption('operator')
    assert(await staffing.isDisabled())
    await save()
    await node(chart, 'E-101').click()
    await rank.selectOption('manager')
    assert(await staffing.isEnabled())
    await save()
    await node(chart, 'E-102').click()
    assert.equal(await label('Employee').inputValue(), 'E-102')
    assert.deepEqual(await supervisors(), ['E-01', 'E-101'])
    await rank.selectOption('manager')
    await boss.selectOption('E-101')
    assert(await staffing.isChecked())
    await staffing.uncheck()
    await save()
    await rank.selectOption('executive')
    assert.deepEqual(await supervisors(), ['E-01'])
    assert.equal(await boss.inputValue(), '')
    assert(await panel.getByRole('button', { name: 'Save', exact: true }).isDisabled())
    await rank.selectOption('manager')
    assert.equal(await boss.inputValue(), 'E-101')
    await node(chart, 'E-103').click()
    assert.equal(await rank.inputValue(), 'operator')
    await boss.selectOption('E-102')
    await save()
    assert.deepEqual(await direct('Adam · E-01'), ['E-101'])
    assert.deepEqual(await direct('Robert · E-101'), ['E-102'])
    assert.deepEqual(await direct('Julian · E-102'), ['E-103'])
    // Move a branch by its head. The old supervisor cannot be dropped
    // inside their own subtree and an explicit staffing opt-out survives.
    const move = (from, to) => node(logic, from).dragTo(node(logic, to))
    const beforeMove = await call('snapshot?company=' + id)
    await move('E-101', 'E-102')
    await logic.getByText(/one of their reports/).waitFor()
    assert.equal((await call('snapshot?company=' + id)).revision, beforeMove.revision)
    await move('E-102', 'E-01')
    await logic.getByText('Julian now reports to Adam.').waitFor()
    assert.deepEqual(await direct('Adam · E-01'), ['E-101', 'E-102'])
    assert.deepEqual(await direct('Julian · E-102'), ['E-103'])
    await move('E-102', 'E-101')
    await logic.getByText('Julian now reports to Robert.').waitFor()
    const afterMove = await call('snapshot?company=' + id)
    assert.deepEqual(afterMove.reporting, beforeMove.reporting)
    assert.deepEqual(afterMove.staffing, beforeMove.staffing)
    assert.deepEqual(afterMove.employees, beforeMove.employees)
    await click('2D office', page)
    await open('Management')
    await employee('E-101')
    // Neither a direct report nor a grandchild can supervise the manager.
    assert.deepEqual(await supervisors(), ['E-01'])
    await seen('1 direct AI report. Agent hiring stops at 7.')
    await rank.selectOption('specialist')
    assert(await staffing.isDisabled())
    assert(await panel.getByRole('button', { name: 'Save', exact: true }).isDisabled())
    await rank.selectOption('executive')
    await seen('1 direct AI report. Agent hiring stops at 12. Only the owner can dismiss an executive.')
    await staffing.check()
    await save()
    await label('Scope').selectOption('team')
    await label('Manager').selectOption('E-101')
    assert.equal(await label('Standing objective').inputValue(), suggestion)
    await label('Manager').selectOption('E-102')
    assert.equal(await label('Standing objective').inputValue(), '')
    await label('Manager').selectOption('E-101')
    await label('Standing objective').fill(objective)
    assert(await label('Allow meetings with task participants').isChecked())
    await click('Enable management')
    await seen('Team · Robert · E-101')
    await seen('Meetings on')
    await seen(objective)
    assert.equal(await label('Standing objective').inputValue(), '')

    await budget()
    const fullAccess = panel.getByText('Full computer access.', {exact:true})
    await fullAccess.waitFor()
    const includePlans = label('Also limit local and CLI plan models')
    assert.equal(await includePlans.isChecked(), false)
    await includePlans.check()
    for (const [name, value] of Object.entries(limits)) {
      if (name !== 'Output USD per million') await label(name).fill(value)
    }
    await click('Save limits')
    await seen('Enter both API rates or leave both empty.')
    await label('Output USD per million').fill(limits['Output USD per million'])
    await click('Save limits')
    await seen('Limits saved. Existing usage and holds still count.')

    await fullAccess.waitFor({state:'detached'})
    const other = await create('Warehouse supplies')
    await call('command', {
      company: other,
      request: randomUUID(),
      expected: 1,
      command: { type: 'pause', id: 'E-104', value: true },
    })
    await page.reload()
    const company = page.getByLabel('Company', { exact: true })
    assert.equal(await company.inputValue(), id)
    await open('Management')
    await seen('Team · Robert · E-101')
    await seen(objective)
    for (const [id, manager, level] of [
      ['E-101', 'E-01', 'executive'],
      ['E-102', 'E-101', 'manager'],
      ['E-103', 'E-102', 'operator'],
    ]) {
      await employee(id)
      assert.equal(await rank.inputValue(), level)
      assert.equal(await boss.inputValue(), manager)
      assert.equal(await staffing.isChecked(), id === 'E-101')
      assert.equal(await staffing.isDisabled(), level === 'operator')
    }
    await rank.selectOption('executive')
    assert.deepEqual(await supervisors(), ['E-01', 'E-101'])
    await rank.selectOption('operator')
    await budget()
    assert.equal(await includePlans.isChecked(), true)
    await seen('Manager hires · 0 approved · 0 pending · 3 total allowed')
    for (const [name, value] of Object.entries(limits))
      assert.equal(await label(name).inputValue(), value, name)
    const c = await call('snapshot?company=' + id)
    assert.equal(c.management.length, 1)
    assert.equal(c.management[0].scope, 'team')
    assert.equal(c.management[0].manager, 'E-101')
    assert.equal(c.management[0].allowMeetings, true)
    assert.equal(c.budget.length, 1)
    assert.deepEqual(c.budget[0].apiRates, { input: 1.25, output: 4.75 })
    assert.equal(c.turns.length, 0)

    await open('Management')
    const permission = panel.getByText('Change meeting permission', { exact: true })
    await permission.click()
    await panel.getByText(/Changing this permission replaces/).waitFor()
    await click('Turn off meetings')
    await seen('Meetings off')
    await permission.click()
    await click('Allow meetings')
    await seen('Meetings on')
    const edited = await call('snapshot?company=' + id)
    assert.deepEqual(edited.management.map((p) => !!p.allowMeetings), [true, false, true])
    assert(edited.management.every((p) => p.objective === objective && p.manager === 'E-101'))
    assert.equal(edited.turns.length, 0)

    await company.selectOption(other)
    await page.getByText('Warehouse supplies / 2D office', { exact: false }).waitFor()
    await open('Management')
    await seen('Management · Off')
    assert.equal(await chart.getByRole('button', { name: /^Miles · / }).count(), 2)
    await chart.getByRole('button', { name: /Miles · E-104 .*Paused/ }).click()
    assert.equal(await label('Employee').inputValue(), 'E-104')
    await employee('E-101')
    assert.equal(await staffing.isChecked(), false)
    await employee('E-103')
    assert.equal(await boss.inputValue(), 'E-01')
    await budget()
    assert.equal(await includePlans.isChecked(), false)
    assert.equal(await label('Manager hires across all teams').inputValue(), '1')
    assert.equal(await label('Input USD per million').inputValue(), '')
    assert.equal(await label('Output USD per million').inputValue(), '')
    // The native opener has separate adapter coverage. Exercise the real
    // desktop folder catalog and intercept just the final OS handoff here.
    const launches = []
    await page.route('**/api/open-library?**', (route) => {
      const request=route.request()
      launches.push([request.method(),new URL(request.url()).searchParams.get('company'),request.postDataJSON().path])
      return route.fulfill({body:'null',contentType:'application/json'})
    })
    await click('3D office',page)
    await page.locator('.ao-map canvas').waitFor()
    await click('Office commands',page)
    const popup=page.getByRole('dialog',{name:'Office commands'})
    await click('Library',popup)
    const names=['branding','metrics','policies','reference','templates']
    for (const name of names) await popup.getByRole('button',{name,exact:true}).waitFor()
    await click('templates',popup)
    await popup.getByRole('button',{name:'templates',exact:true,disabled:false}).waitFor()
    const folder=join(home,'companies','company-002','library','templates')
    writeFileSync(join(folder,'letter.md'),'Sample letter for the warehouse')
    await click('Browse templates',popup)
    await click('letter.md',popup)
    await popup.getByText('Sample letter for the warehouse',{exact:true}).waitFor()
    assert.deepEqual(launches,[['POST',other,'templates']])
    await page.keyboard.press('Escape')
    await popup.waitFor({state:'hidden'})
    await page.reload()
    await page.locator('.ao-map canvas').waitFor()
    await click('Office commands',page)
    await popup.getByRole('button',{name:'templates',exact:true}).waitFor()
    await page.keyboard.press('Escape')
    await popup.waitFor({state:'hidden'})
    await company.selectOption(id)
    await page.getByText('School supplies / 3D office',{exact:false}).waitFor({ state:'attached' })
    await click('Office commands',page)
    await popup.getByRole('searchbox',{name:'Find'}).waitFor()
    await page.keyboard.press('Escape')
    await popup.waitFor({ state: 'hidden' })

    // Queue work while paused to check routing without triggering a generation.
    await click('Stop', page)
    await page.getByRole('button', { name: 'Activate', exact: true }).waitFor()
    await click('2D office', page)
    await click('List', page)
    await page.getByLabel('Select Miles', { exact: true }).check()
    await page.getByLabel('Select Robert', { exact: true }).check()
    await click('Assign to group', page)
    assert.match(await panel.innerText(), /One task each/)
    assert.equal(await label('Request a review').count(), 0)
    const task = 'Suggest a new name for our chain.'
    await label('Task').fill(task)
    await click('Assign now')
    await panel.getByText(/W-1/).waitFor()
    const saved = await call('snapshot?company=' + id)
    assert.deepEqual(saved.jobs.map(j => [j.kind, j.owner, j.reviewer, j.title]), [
      ['task', 'E-103', 'E-01', task],
      ['task', 'E-101', 'E-01', task],
    ])
    await click('Assign')
    assert.equal(await label('Task').inputValue(), '')
    await label('Task').fill('Write a sample announcement.')
    await label('Request a review').check()
    const submit = panel.getByRole('button', { name: 'Assign now' })
    assert(await submit.isDisabled())
    await label('Reviewer').selectOption('E-102')
    await label('Assign to').selectOption('E-102')
    assert(await submit.isDisabled(), 'The assignee must not review their own work')
    await label('Reviewer').selectOption('E-101')
    await click('Assign now')
    await panel.getByText(/W-3/).waitFor()
    const reviewed = await call('snapshot?company=' + id)
    assert.equal(reviewed.jobs.length, 3)
    assert.equal(reviewed.jobs[2].kind, 'writing')
    assert.equal(reviewed.jobs[2].owner, 'E-102')
    assert.equal(reviewed.jobs[2].reviewer, 'E-101')
    assert.deepEqual(reviewed.turns, [])

    // A CEO handoff keeps the human account and its permissions separate.
    await company.selectOption(other)
    await page.getByText('Warehouse supplies / 2D office', { exact: false }).waitFor()
    await page.getByRole('navigation').getByRole('button', { name: /Robert/ }).click()
    await click('Manage')
    await click('Transfer CEO to Robert')
    await panel.getByRole('button', { name: 'Transfer CEO to Robert' }).waitFor({ state: 'hidden' })
    await open('Management')
    await employee('E-101')
    await seen('CEO · Executive')
    assert.equal(await rank.count(), 0)
    assert.equal(await boss.count(), 0)
    await staffing.check()
    await save()
    await employee('E-102')
    await rank.selectOption('manager')
    await save()
    await employee('E-01')
    assert.equal(await rank.count(), 0)
    assert.equal(await staffing.count(), 0)
    assert.deepEqual(await supervisors(), ['E-101', 'E-102'])
    await boss.selectOption('E-102')
    await save()
    assert.equal((await call('snapshot?company=' + other)).reporting['E-01'], 'E-102')
    await employee('E-102')
    await rank.selectOption('operator')
    assert(await panel.getByRole('button', { name: 'Save', exact: true }).isDisabled())
    assert.deepEqual(errors, [])
    console.log(
      'PASS · four ranks, supervisor chain, cycle prevention, staffing grant, Team objective, hiring limit, token limits, paired API rates, reload, Library preview, isolated workspace memory, intercepted folder handoff, group assignment and opt-in review. No inference.',
    )
  } catch (e) {
    if (page)
      console.error(
        (
          await page
            .locator('body')
            .innerText({ timeout: 600 })
            .catch(() => '')
        ).slice(-1000),
      )
    throw e
  } finally {
    await browser?.close()
    runner?.kill()
    await exited
    rmSync(root, { recursive: true, force: true })
  }
}
