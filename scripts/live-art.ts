// Optional local inference trial. --web adds a single public Commons photo.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { officeArt } from '../src/core/art'
import { validateSnapshot } from '../src/core/restore'
import { analysts } from '../src/core/team'
import type { Command } from '../src/core/types'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const home = mkdtempSync(join(tmpdir(), 'office-art-'))
const company = randomUUID()
const tag = process.env.AO_ART_MODEL || 'llama3:latest'
let store = new Store(home)
const send = (command: Command) => store.apply({
  company, command, expected: store.list()[0]?.revision ?? 0, request: randomUUID(),
})
try {
  const model = (await models()).find((m) => m.model.startsWith(tag + '@'))?.model
  assert(model, 'Install the chosen local Ollama model first.')
  send({
    type: 'create', owner: 'Alex', name: 'Flight engineering', positions: 16, zone: 'UTC', model,
    people: [{ ...analysts[0], model, personality: 'Likes camping and the night sky.' }],
  })
  const runner = new Scheduler(store)
  const ask = async(body:string) => {
    send({type:'ask',recipient:'E-101',body})
    runner.visit(company)
    await runner.tick()
    const c = store.get(company)
    const t = c.turns.at(-1)
    const m = c.memos.at(-1)
    console.log(tag,t?.input,'in',t?.output,'out',m?.failure ?? m?.body)
    assert.equal(t?.status,'verified')
    assert(m?.pin?.work)
    return m.pin.work
  }
  const drawing = await ask('@art desk Draw a sunset over a mountain with a gold sun. Make it your own.')
  assert('shapes' in drawing)
  console.log(JSON.stringify(drawing))
  if(process.argv.includes('--web')) {
    const url='https://thumb.wikimedia.org/wikipedia/commons/thumb/c/cb/The_Blue_Marble_(remastered).jpg/500px-The_Blue_Marble_(remastered).jpg'
    writeFileSync(join(home,'company-001/library/art/sources.txt'),'Blue Marble | '+url)
    const photo = await ask('@art wall web Put the Blue Marble photograph on the wall. Use photo number 1.')
    assert('image' in photo)
    console.log(photo.title,photo.image.length,'saved characters')
    rmSync(join(home,'company-001/library/art/sources.txt'))
  }
  const c = store.get(company)
  const current = officeArt(validateSnapshot(c))
  assert.deepEqual(current.desks.get(c.employees[1].station), drawing)
  store.close()
  store = new Store(home)
  assert.deepEqual(officeArt(store.get(company)), current)
  console.log('PASS artwork in company snapshot and after restart')
} finally {
  store.close()
  rmSync(home, { recursive: true, force: true })
}
