import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type TestContext, test } from 'node:test'
import { nextQuestion } from '../src/core/conversation'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command, Company } from '../src/core/types'
import { Approvals } from '../src/runner/approvals'
import { Store } from '../src/runner/store'

const model = `fixture@${'a'.repeat(64)}`
const other = `alternate@${'b'.repeat(64)}`
const first = 'E-101',
  second = 'E-102',
  third = 'E-103'

function interrupted(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'ao-briefing-crash-'))
  const company = randomUUID()
  let store = new Store(home)
  t.after(() => {
    store.close()
    rmSync(home, { recursive: true, force: true })
  })
  function reopen() {
    store.close()
    store = new Store(home)
    return validateSnapshot(store.get(company))
  }
  const send = (command: Command) =>
    store.apply({ company, expected: store.list()[0]?.revision ?? 0, request: randomUUID(), command })
      .snapshot
  const begin = (id: string) => {
    const lease = randomUUID()
    store.step(company, { type: 'answer', id, lease })
    return lease
  }
  const finish = (lease: string, output: string) =>
    store.step(company, { type: 'finish', lease, output, inputTokens: 130, outputTokens: 19 })
  send({
    type: 'create',
    owner: 'Adam',
    name: 'Depot',
    zone: 'UTC',
    positions: 16,
    initiative: true,
    model,
    people: [{ ...analysts[0], model }],
  })
  const stale = begin('M-1')
  const canceled = reopen()
  assert.equal(canceled.memos[0].state, 'canceled')
  assert.equal(canceled.turns[0].status, 'unknown')
  return {
    begin,
    finish,
    stale,
    send,
    reopen,
    company,
    get current() {
      return store.get(company)
    },
    approval(reviewer: string) {
      writeFileSync(
        join(home, 'company-001', 'PRL.csv'),
        `Action,Target,UpToUSD,Approvers\ntask,*,,${reviewer}\n`,
      )
      const service = new Approvals(store)
      const proposal = {
        action: 'task',
        target: 'Notice',
        subject: 'Schedule check',
        body: 'Check the date.',
      }
      const binding = service.preview(company, proposal).binding
      const id = service.submit(company, { proposal, binding })
      assert(id)
      return { service, id }
    },
  }
}
const waiting = (c: Company) =>
  c.memos.filter((m) => m.context?.kind === 'briefing' && m.state === 'waiting').map((m) => m.recipient)
const hire = { type: 'hire' as const, people: [{ ...analysts[1], model }] }

test('T11 · staffing changes start new profiles without replaying another desk’s interrupted briefing', (t) => {
  const f = interrupted(t)
  assert.deepEqual(waiting(f.send(hire)), [second])
  assert.deepEqual(
    waiting(f.send({ type: 'edit', id: second, ...analysts[1], roles: ['Coordinator'], model })),
    [second],
  )
  assert.deepEqual(waiting(f.send({ type: 'hire', people: [{ ...analysts[1], name: 'Sara', model }] })), [
    second,
    third,
  ])
  const transferred = f.send({ type: 'transfer', id: second, swap: false })
  assert.deepEqual(waiting(transferred), [second, third])
  assert.equal(transferred.memos.filter((m) => m.recipient === first).length, 1)
  const late = f.finish(f.stale, '@task self Repeat the old work.')
  assert.equal(late.turns[0].status, 'failed')
  assert.equal(late.jobs.length, 0)
  assert.deepEqual(waiting(f.reopen()), [second, third])
})

test('T11 · only a real resume of the affected employee or route restores their canceled briefing', (t) => {
  const f = interrupted(t)
  assert.deepEqual(waiting(f.send({ type: 'initiative', enabled: true })), [])
  assert.deepEqual(waiting(f.send({ type: 'bind', model, enabled: true })), [])
  assert.deepEqual(waiting(f.send({ type: 'pause', id: first, value: false })), [])
  f.send({ type: 'bind', model: other, enabled: true })
  f.send({ type: 'hire', people: [{ ...analysts[1], model: other }] })
  const next = nextQuestion(f.current)
  assert.equal(next?.recipient, second)
  assert(next)
  f.begin(next.id)
  assert.deepEqual(waiting(f.reopen()), [])
  f.send({ type: 'pause', id: second, value: true })
  assert.deepEqual(waiting(f.send({ type: 'pause', id: second, value: false })), [second])
  f.send({ type: 'bind', model: other, enabled: false })
  assert.deepEqual(waiting(f.send({ type: 'bind', model: other, enabled: true })), [second])
  f.send({ type: 'bind', model, enabled: false })
  assert.deepEqual(waiting(f.send({ type: 'bind', model, enabled: true })), [second, first])
  assert.deepEqual(waiting(f.send({ type: 'play' })), [second, first])
  assert.equal(f.reopen().turns.length, 2)
})

test('T11 · independent owner and employee approvals cannot restart an interrupted briefing', (t) => {
  const f = interrupted(t)
  const a = f.approval('owner')
  a.service.decide(f.company, { id: a.id, decision: 'approve' })
  assert.deepEqual(waiting(f.current), [])
  const b = f.approval(first)
  const q = nextQuestion(f.current)
  assert(q?.review === b.id)
  f.finish(f.begin(q.id), JSON.stringify({ decision: 'approve', reason: 'Checked.' }))
  b.service.poll(f.current)
  const done = f.reopen()
  assert.deepEqual(
    done.approvals?.map((a) => a.state),
    ['approved', 'approved'],
  )
  assert.equal(done.memos.filter((m) => m.context?.kind === 'briefing').length, 1)
  assert.deepEqual(waiting(done), [])
  f.send({ type: 'pause', id: first, value: true })
  assert.deepEqual(waiting(f.send({ type: 'pause', id: first, value: false })), [first])
})
