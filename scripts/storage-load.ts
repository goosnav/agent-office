// Storage and accounting load only. No provider is called. Use the live
// model checks separately for provider behavior and output quality.
import type { Command } from '../src/core/types'
import { Store } from '../src/runner/store'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetState } from '../src/core/budget'
import { validateSnapshot } from '../src/core/restore'
import { ready } from '../src/core/work'
import { saveZip, openZip } from '../src/browser/backup'
import assert from 'node:assert/strict'
const t0 = performance.now()
const root = mkdtempSync(join(tmpdir(), 'ao-storage-'))
let s = new Store(root)
const id = randomUUID()
const model = 'codex+plan/default@' + 'a'.repeat(64)
const c = () => s.get(id)
const send = (command: Command) =>
  s.apply({
    company: id,
    command,
    expected: command.type === 'create' ? 0 : c().revision,
    request: randomUUID(),
  })
try {
  send({
    type: 'create',
    name: 'Regression',
    positions: 64,
    owner: 'John',
    zone: 'UTC',
    model,
    people: Array.from({ length: 24 }, (_, i) => ({
      name: 'Employee ' + i,
      roles: ['Planner'],
      personality: 'Thorough',
      charter: 'Plan projects',
      model,
      color: '#255577',
    })),
  })
  const ids = c()
    .employees.slice(1)
    .map((e) => e.id)
  for (let i = 0; i < 10; i++)
    send({
      type: 'task',
      owner: ids[0],
      others: ids.slice(1),
      brief: 'Evaluate constraints for Project ' + i,
    })
  let n = 0
  const times: number[] = []
  while (true) {
    const job = ready(c(), Date.now())
    if (!job) break
    const now = performance.now()
    const lease = randomUUID()
    s.step(id, { type: 'claim', id: job.id, lease })
    s.step(id, {
      type: 'finish',
      lease,
      inputTokens: 3750,
      outputTokens: 250,
      output: 'simulated response ' + n++ + ' ' + 'storage '.repeat(130),
    })
    times.push(performance.now() - now)
    if (n % 60 === 0) {
      s.close()
      s = new Store(root)
      assert(!s.issues().length)
      validateSnapshot(c())
      console.log(
        'reopened and validated',
        n,
        c().revision,
        'revisions, pending',
        budgetState(c(), Date.now()).pending,
      )
    }
  }
  assert.equal(n, 240)
  assert.equal(budgetState(c(), Date.now()).pending, 0)
  assert.equal(budgetState(c(), Date.now()).spent, 960000)
  assert(c().jobs.every((j) => j.stage === 'complete'))
  for (const j of c().jobs)
    assert.equal(
      readFileSync(join(root, 'company-001', 'desks', j.owner, 'files', j.report + '-result.md'), 'utf8'),
      c().files.find((x) => x.id === j.report)?.body,
    )
  const pass = randomUUID()
  const zip = await saveZip(c(), pass, s.portable(id, c().revision))
  const bundle = await openZip(zip, pass)
  const imported = randomUUID()
  s.apply({
    company: imported,
    request: randomUUID(),
    expected: 0,
    command: { type: 'importCompany', ...bundle },
  })
  s.close()
  s = new Store(root)
  assert.equal(s.get(imported).jobs.length, 240)
  assert(s.get(imported).paused)
  assert.equal(budgetState(s.get(imported), Date.now()).pending, 0)
  assert.equal(budgetState(s.get(imported), Date.now()).spent, 960000)
  console.log(
    'Synthetic receipts. 240 jobs completed. ZIP roundtrip and cold reopen, no pending holds. ms',
    Math.round(performance.now() - t0),
    'p95 claim + finish ms',
    times.sort((a, b) => a - b)[227],
  )
} finally {
  s.close()
  rmSync(root, { recursive: true, force: true })
}
