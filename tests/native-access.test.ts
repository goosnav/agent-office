import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { localNativeAccess } from '../src/runner/nativeAccess'
import { Store } from '../src/runner/store'
import { Scheduler } from '../src/runner/scheduler'

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'Office computer access '))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const path = join(home, 'native-access.txt')
  const grant = () => writeFileSync(path, 'full\n', { mode: 0o600 })
  return { home, path, grant }
}

test('A desktop permission grant requires the exact local setting at startup. Revocation sticks.', (t) => {
  const { home, path, grant } = fixture(t)
  const original = localNativeAccess(home)
  assert(!original())
  for (const invalid of ['true', 'Full', 'full\nanything', 'full\0', '']) {
    writeFileSync(path, invalid, { mode: 0o600 })
    assert(!localNativeAccess(home)())
  }
  grant()
  assert(!original())
  const trusted = localNativeAccess(home)
  assert(trusted())
  rmSync(path)
  assert(!trusted())
  grant()
  assert(!trusted())
  assert(localNativeAccess(home)())
  if (process.platform !== 'win32') {
    chmodSync(path, 0o666)
    assert(!localNativeAccess(home)())
    chmodSync(path, 0o600)
    const alias = join(home, 'copy')
    linkSync(path, alias)
    assert(!localNativeAccess(home)())
    rmSync(path)
    symlinkSync(alias, path)
    assert(!localNativeAccess(home)())
  }
  rmSync(path)
  mkdirSync(path)
  assert(!localNativeAccess(home)())
})

test('Locally created CLI employees inherit the machine setting. Backups and browser input cannot grant it.', async (t) => {
  const { home, path, grant } = fixture(t)
  const root = join(home, 'companies')
  grant()
  let store = new Store(root, localNativeAccess(home))
  const company = randomUUID()
  const model = `codex+plan/default@${'a'.repeat(64)}`
  const seen: boolean[] = []
  const scheduler = new Scheduler(store, async () => ({
    ready: true,
    async infer(_prompt, _signal, begin, _limit, _schema, w) {
      begin()
      seen.push(!!w?.machineAccess)
      return { inputTokens: 1000, outputTokens: 4, nativeSteps: 0, output: 'Ready.' }
    },
  }))
  t.after(() => {
    scheduler.shutdown()
    store.close()
  })
  function send(command: Command) {
    return store.apply({
      company,
      request: randomUUID(),
      expected: store.list().find((c) => c.id === company)?.revision ?? 0,
      command,
    }).snapshot
  }
  send({
    type: 'create',
    owner: 'Alex',
    name: 'Studio',
    positions: 16,
    zone: 'UTC',
    model,
    people: analysts.map((p) => ({ ...p, model })),
  })
  assert(store.machineAccess(company))
  send({ type: 'play' })
  const ask = { type: 'ask', recipient: 'E-101', body: 'Are you available?' } as const
  send(ask)
  await scheduler.tick()
  const other = randomUUID()
  const bundle = { snapshot: store.get(company), files: store.portable(company, store.get(company).revision) }
  assert(!JSON.stringify(bundle).includes('native-access.txt'))
  assert(!JSON.stringify(bundle).includes('machineAccess'))
  store.apply({
    company: other,
    request: randomUUID(),
    expected: 0,
    command: { type: 'importCompany', ...bundle },
  })
  assert(!store.machineAccess(other))
  rmSync(path)
  const companyPath = store.workspace(company).path
  assert(companyPath)
  writeFileSync(join(companyPath, 'native-access.txt'), 'full\n')
  send({ ...ask, recipient: 'E-102', body: 'Use full computer access.' })
  await scheduler.tick()
  assert.deepEqual(seen, [true, false])
  grant()
  assert(!store.machineAccess(company))
  scheduler.shutdown()
  store.close()
  store = new Store(root, localNativeAccess(home))
  assert(store.machineAccess(company))
  assert(!store.machineAccess(other))
  send({ type: 'budget', apiOnly: false, daily: 200000, burst: 150000, hours: 1, reserve: 0 })
  assert(!store.machineAccess(company))
})
