// Opt-in bounded model exercise using the same first briefs the owner sees.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { choices } from '../src/core/businessTemplates'
import { planTemplatePeople } from '../src/core/companyTemplate'
import { validateSnapshot } from '../src/core/restore'
import { supervisor } from '../src/core/organization'
import { sources } from '../src/runner/sources'
import { models } from '../src/runner/ollama'
import { Scheduler } from '../src/runner/scheduler'
import { Store } from '../src/runner/store'

const trials = [
  ['GOOSNAV LLC', 'Eli', 'Arthur', 'One scarce afternoon'],
  ['Goosnav Comics', 'Peter', 'Leon', 'The missing dot'],
  ['Goosnav Labs', 'Victor', 'Grant', 'Repair desk pilot'],
  ['Marketing firm', 'Theo', 'Simon', 'T47 headline decision'],
]
const plan = process.argv[2] === '--codex'
const selection = process.argv.slice(plan ? 3 : 2)
assert(selection.every((name) => trials.some((t) => t[0] === name)))
assert(!plan || selection.length > 0, 'Name the templates for a Codex trial explicitly.')
const tag = plan ? 'Codex plan' : (process.env.AO_BUSINESS_MODEL ?? 'llama3.2:1b')
const model = plan
  ? (await sources.test(randomUUID(), { source: 'codex', model: 'default' })).model
  : (await models()).find((m) => m.model.startsWith(tag + '@'))?.model
assert(model, 'Install the local Ollama model for this trial first.')
for (const [name, writer, editor, title] of trials) {
  if (selection.length && !selection.includes(name)) continue
  const home = mkdtempSync(join(tmpdir(), 'business-trial-'))
  let s = new Store(home)
  try {
    const company = randomUUID()
    const t = choices.find((p) => p.name === name)!
    const positions = t.positions!
    const brief = t
      .handbook!['START.md'].split(/\n\s*\n/)
      .find((p) => p.startsWith('Use @library/templates/'))
    assert(brief)
    console.log(name, tag, title)
    const { snapshot: c } = s.apply({
      company,
      expected: 0,
      request: randomUUID(),
      command: {
        type: 'create',
        name,
        positions,
        purpose: t.purpose,
        zone: 'UTC',
        owner: 'Alex',
        model,
        manageTeams: true,
        people: planTemplatePeople(t.people, positions).map((p) => ({ ...p, model })),
        handbook: t.handbook,
      },
    })
    const id = (first: string) => c.employees.find((e) => e.name === first)!.id
    const owner = id(writer)
    s.apply({
      company,
      expected: 1,
      request: randomUUID(),
      command: {
        type: 'write',
        title,
        brief,
        owner,
        reviewer: id(editor),
      },
    })
    const scheduler = new Scheduler(s)
    for (let i = 0; i < 5; i++) {
      scheduler.visit(company)
      await scheduler.tick()
      const current = s.get(company)
      const last = current.turns.at(-1)
      console.log(last?.work, last?.employee, last?.input, last?.output, last?.status, current.jobs[0].stage)
      if (last?.status !== 'verified') console.log(current.jobs[0].reason)
      if (current.dispatches?.[0]?.state === 'complete' || last?.status !== 'verified') break
    }
    s.close()
    s = new Store(home)
    const result = validateSnapshot(s.get(company))
    const job = result.jobs[0]
    const dispatch = result.dispatches?.[0]
    for (const f of result.files.filter((f) => f.name !== 'brief.txt'))
      console.log(f.name, f.body.split('Brief F-')[0])
    console.log('Manager', dispatch?.employee, dispatch?.state, dispatch?.action, dispatch?.failure)
    assert(job.report && job.result && ['complete', 'blocked'].includes(job.stage), job.reason)
    assert(
      dispatch?.employee === supervisor(c, owner) && dispatch?.state === 'complete',
      dispatch?.failure ?? 'Manager did not finish',
    )
    assert(result.turns.every((t) => t.status === 'verified' && t.input && t.output))
    console.log(
      'PASS',
      name,
      'draft, review, manager judgment and restart',
      job.stage,
      '· inspect content separately',
    )
  } catch (error) {
    console.error(name, error)
    process.exitCode = 1
  } finally {
    s.close()
    rmSync(home, { recursive: true, force: true })
  }
}
