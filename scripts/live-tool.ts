import type { Command } from '../src/core/types'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/runner/store'
import { Scheduler } from '../src/runner/scheduler'
import { models } from '../src/runner/ollama'
import { analysts } from '../src/core/team'
import { digest } from '../src/core/inventory'
const root = mkdtempSync(join(tmpdir(), 'office-choice-'))
const s = new Store(root)
const id = randomUUID()
const send = (command: Command) =>
  s.apply({ company: id, request: randomUUID(), command, expected: s.list()[0]?.revision ?? 0 })
const local = (p: string) => join(root, 'company-001', p)
try {
  const model = (await models()).find((o) => o.model.startsWith('llama3:latest@'))?.model
  assert(model, 'Install llama3:latest to try the local tool selection test.')
  send({
    type: 'create',
    owner: 'Adam',
    name: 'Shipments',
    zone: 'UTC',
    positions: 16,
    model,
    people: [{ ...analysts[0], model }],
  })
  send({ type: 'background', value: true })
  const versions = {
    'carton-count.js':
      'const [units,perCarton]=input.trim().split(/ +/).map(Number); return Math.ceil(units/perCarton)+" cartons"',
    'uppercase.js': 'return input.toUpperCase()',
  }
  for (const [name, code] of Object.entries(versions)) writeFileSync(local('tools/' + name), code)
  writeFileSync(
    local('desks/E-101/tools.txt'),
    Object.entries(versions)
      .map(([name, code]) => digest(code) + ' ' + name)
      .join('\n'),
  )
  writeFileSync(
    local('desks/E-101/job.md'),
    'For a reliable numeric result, choose the appropriate available local tool. The carton counter takes two integers separated by one space, units then capacity. For a local computation return only its call and input.',
  )
  send({
    type: 'ask',
    recipient: 'E-101',
    body: 'How many cartons do we need for 173 units packed at 12 per carton?',
  })
  await new Scheduler(s).tick()
  const c = s.get(id)
  const turn = c.turns.at(-1)
  assert(turn?.status === 'verified' && turn.input && turn.output)
  console.log(c.memos.at(-1)?.body, model, turn.input, 'in', turn.output, 'out')
  const receipt = JSON.parse(readFileSync(local('receipts/M-1-tool.json'), 'utf8'))
  assert.equal(receipt.tool, 'carton-count.js')
  assert.equal(receipt.output, '15 cartons')
  assert.equal(receipt.input, digest('173 12'))
  assert.equal(receipt.source, digest(versions['carton-count.js']))
  assert(c.memos.at(-1)?.body.endsWith('15 cartons'))
  console.log('PASS • Employee chose the right computation from two approved tools')
} finally {
  s.close()
  rmSync(root, { recursive: true, force: true })
}
