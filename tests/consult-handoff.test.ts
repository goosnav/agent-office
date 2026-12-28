import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { checklist } from '../src/core/checklist'
import { commit } from '../src/core/company'
import { contactFor, replyEvidence } from '../src/core/consult'
import { validateSnapshot } from '../src/core/restore'
import { analysts, offline } from '../src/core/team'
import type { Command, Company, WorkerCommand } from '../src/core/types'
import { ready } from '../src/core/work'

const model = `fixture:1b@${'a'.repeat(64)}`
const owner = 'E-101'
const human = 'E-01'
const humanProfile = { ...analysts[0], id: human, name: 'Adam', model: offline }

for (const change of ['pause', 'edit'] as const) {
  test(`T26 · a personal ${change} at the human desk leaves an independent AI consultation intact`, () => {
    const key = randomUUID()
    let company: Company
    let at = Date.UTC(2026, 11, 28)
    function send(command: Command | WorkerCommand) {
      company = validateSnapshot(commit(company, key, command, ++at, randomUUID()))
      return company
    }
    function claim(id: string) {
      const lease = randomUUID()
      send({ type: 'claim', lease, id })
      return lease
    }
    function finish(lease: string, output: string) {
      const contact = contactFor(company, owner, output)
      return send({ type: 'finish', lease, output, contact, inputTokens: 80, outputTokens: 8 })
    }
    send({
      type: 'create',
      name: 'Publishing',
      positions: 16,
      owner: humanProfile.name,
      zone: 'UTC',
      model,
      people: analysts.map((a, i) => ({ ...a, model, roles: [i ? 'Printer' : 'Producer'] })),
    })
    send({ type: 'edit', ...humanProfile, roles: ['CEO', 'Designer'] })
    send({ type: 'task', owner, brief: 'Confirm the cover.' })
    send({ type: 'task', owner, brief: 'Find the paper size.' })
    const [question] = checklist(finish(claim('W-1'), '@tools/ask "Designer" Which cover?'))
    assert.equal(question.work, 'W-1')
    const waiting = finish(claim('W-2'), '@tools/ask "Printer" Which paper size?')
    assert.equal(waiting.jobs[1].consult?.recipient, 'E-102')
    const running = change === 'pause' ? claim('W-2') : undefined
    const changed = send(
      change === 'pause'
        ? { type: 'pause', id: human, value: true }
        : { type: 'edit', ...humanProfile, roles: ['CEO'] },
    )
    assert(!changed.jobs[0].consult)
    assert(!checklist(changed).some((item) => item.key === question.key))
    assert.match(replyEvidence(changed, changed.turns[0]), /No human reply/)
    assert.equal(changed.jobs[1].stage, 'prepare')
    assert.deepEqual(changed.jobs[1].consult, waiting.jobs[1].consult)
    assert.equal(changed.jobs[1].lease, running)
    if (!running) assert.equal(ready(changed)?.id, 'W-2')
    const answered = finish(running ?? claim('W-2'), 'A4.')
    assert.match(replyEvidence(answered, answered.turns[1]), /A4/)
    assert.equal(answered.turns.filter((t) => t.employee === 'E-102').length, 1)
  })
}
