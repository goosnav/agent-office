// Opt-in Linux x64 check. Run with Node 24, Git, the rebuilt native launcher
// and local Ollama. A short writing job can use up to four metered turns.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

assert(process.platform === 'linux' && process.arch === 'x64', 'Use a Linux x64 host.')
const launcher = fileURLToPath(new URL('../Agent Office', import.meta.url))
assert(readFileSync(launcher).includes('--headless'), 'Rebuild the native launcher before this test.')
async function requireFreePort() {
  const probe = createServer()
  probe.listen({ host: '127.0.0.1', port: 43851, exclusive: true })
  await once(probe, 'listening')
  await new Promise((resolve) => probe.close(resolve))
}
await requireFreePort()
const home = mkdtempSync(join(tmpdir(), 'Agent Office CLI — '))
const env = { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), PATH: '/usr/bin:/bin' }
const state = join(env.XDG_CONFIG_HOME, 'Agent Office')
const companies = join(state, 'companies')
const company = randomUUID()
const folder = join(companies, 'company-001')
const checkout = join(folder, 'library', 'brain')
const output = 'agent-office/E-101-W-1.md'
const receipts = join(folder, 'receipts')
const filename = 'E-101+E-102 Coffee invitation.md'
const brief =
  '@save/brain\nInvite the team to try our new coffee. Include the room, day and time from @library/brain/notice.md. Ask everyone to bring a mug.'
const notice = 'Coffee tasting in the Willow room on Wednesday at 10 am.'
const read = (file) => readFileSync(file, 'utf8')
const digest = (text) => createHash('sha256').update(text).digest('hex')
const stop = new AbortController()
for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => stop.abort())

function cli(option, input = '') {
  return execFileSync(launcher, [option], { cwd: home, env, encoding: 'utf8', input, timeout: 30000 }).trim()
}
const list = () => JSON.parse(cli('--list'))
function submit(expected, command) {
  const input = JSON.stringify({ company, expected, request: randomUUID(), command })
  assert.deepEqual(JSON.parse(cli('--command', input)), { revision: expected + 1, replay: false })
}

function git(...args) {
  return execFileSync('git', args, {
    cwd: home,
    encoding: 'utf8',
    timeout: 10000,
    env: {
      ...env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: 'file',
      GIT_TERMINAL_PROMPT: '0',
    },
  }).trim()
}
const changes = () => git('-C', checkout, 'status', '--porcelain=v1', '--untracked-files=all')
function clone() {
  const source = join(home, 'source')
  git('init', '-q', '-b', 'main', source)
  writeFileSync(join(source, 'notice.md'), notice)
  git('-C', source, 'add', '--', 'notice.md')
  git(
    '-C',
    source,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'Notice',
  )
  git('clone', '-q', '--no-hardlinks', source, checkout)
  assert.equal(changes(), '')
  return git('-C', checkout, 'rev-parse', 'HEAD')
}

// Only this run's unpacked executable identifies a runner we own. Never
// stop a process by port number, name or a PID supplied by a listener.
function ownRunner() {
  return readdirSync('/proc').some((id) => {
    if (!/^\d+$/.test(id)) return false
    try {
      return readlinkSync('/proc/' + id + '/exe').startsWith(join(state, 'node-'))
    } catch {
      return false
    }
  })
}
function start() {
  assert.equal(cli('--headless'), companies)
  assert(ownRunner())
  assert(!existsSync(join(state, 'tray.lock')))
}
async function quit() {
  if (!ownRunner()) return
  cli('--quit')
  for (let n = 0; n < 80 && ownRunner(); n++) await delay(100)
  assert(!ownRunner(), 'The disposable runner did not exit.')
  await requireFreePort()
}

async function waitForDelivery() {
  const end = Date.now() + 210000
  while (Date.now() < end) {
    const files = readdirSync(receipts)
    const intake = files.find((s) => /^inbox-[a-f0-9]{64}\.txt$/.test(s))
    if (intake) assert.match(read(join(receipts, intake)), /Accepted · W-1 · E-101/)
    const receipt = files.find((s) => /^W-1-\d+\.txt$/.test(s))
    if (receipt) {
      assert(intake, 'No inbox acceptance.')
      return read(join(receipts, receipt))
    }
    await delay(500, undefined, { signal: stop.signal })
  }
  throw Error('Timed out waiting for a terminal writing receipt.')
}

function evidence() {
  const names = readdirSync(receipts)
    .filter((name) => name.endsWith('.txt'))
    .sort()
  assert.equal(names.length, 2)
  return [join(checkout, output), ...names.map((name) => join(receipts, name))].map((path) => ({
    path,
    hash: digest(read(path)),
    modified: statSync(path, { bigint: true }).mtimeNs,
  }))
}

function verifyRecord(model, draft) {
  const db = new DatabaseSync(join(companies, company + '.sqlite'), { readOnly: true })
  try {
    const c = JSON.parse(db.prepare('SELECT snapshot FROM state WHERE k=1').get().snapshot)
    assert(c.background)
    assert.equal(c.jobs.length, 1)
    assert.equal(c.jobs[0].stage, 'complete')
    assert.equal(c.files.find((file) => file.id === c.jobs[0].report).body, draft)
    assert([2, 4].includes(c.turns.length))
    for (const [i, turn] of c.turns.entries()) {
      assert.equal(turn.employee, i % 2 ? 'E-102' : 'E-101')
      assert.equal(turn.model, model)
      assert(turn.work === 'W-1' && turn.status === 'verified' && turn.input > 0 && turn.output > 0)
    }
    console.log(
      'Verified model usage',
      c.turns.map((t) => [t.employee, t.input, t.output]),
    )
    return digest(JSON.stringify(c))
  } finally {
    db.close()
  }
}

async function trial() {
  const help = cli('--help')
  for (const option of ['--headless', '--models', '--command', '--list', '--status', '--quit'])
    assert(help.includes(option))
  start()
  assert.deepEqual(list(), [])
  const models = JSON.parse(cli('--models'))
  const model = ['llama3:latest', 'llama3.2:1b']
    .map((tag) => models.find((m) => m.model.startsWith(tag + '@'))?.model)
    .find(Boolean)
  assert(model, 'Install llama3:latest or llama3.2:1b locally first.')
  console.log('Headless writing with', model.split('@')[0])
  submit(0, {
    type: 'create',
    name: 'Orchard Studio',
    owner: 'Adam',
    positions: 16,
    zone: 'UTC',
    model,
    people: [
      {
        name: 'Marco',
        roles: ['Writer'],
        charter: 'Write internal communications for the team.',
        personality: 'Friendly, concise and warm.',
        color: '#b75132',
        model,
      },
      {
        name: 'Julian',
        roles: ['Editor'],
        charter: 'Check staff communications against the supplied facts.',
        personality: 'Practical and concise.',
        color: '#438465',
        model,
      },
    ],
  })
  submit(1, { type: 'background', value: true })
  assert.deepEqual(JSON.parse(cli('--status')), { running: true, active: 1 })
  assert.equal(list()[0].folder, 'company-001')
  assert.equal(read(join(folder, '.company-id')).trim(), company)
  assert.match(read(join(folder, '.gitignore')), /^\*$/m)
  const head = clone()
  writeFileSync(join(folder, 'inbox', filename), brief)
  const receipt = await waitForDelivery()
  console.log(receipt.trim())
  assert.match(receipt, /^complete\nDraft accepted\./)
  const draft = read(join(checkout, output))
  const deskFile = (id, pattern) => {
    const files = join(folder, 'desks', id, 'files')
    const match = readdirSync(files).find((name) => pattern.test(name))
    assert(match, 'Missing desk evidence for ' + id)
    return read(join(files, match))
  }
  const source = deskFile('E-01', /^F-1-brief\.txt$/)
  assert(source.startsWith(brief) && source.includes(notice))
  const draftID = receipt.match(/^Draft · (F-\d+)$/m)?.[1]
  const reviewID = receipt.match(/^Review · (F-\d+)$/m)?.[1]
  assert.equal(deskFile('E-101', new RegExp('^' + draftID + '-draft-v[12]\\.txt$')), draft)
  const review = deskFile('E-102', new RegExp('^' + reviewID + '-review\\.txt$'))
  console.log(draft, '\n', review)
  assert.match(review, /^Julian · Coffee invitation\nEditor decision: accept/)
  assert(review.includes(digest(source)) && review.includes(digest(draft)))
  for (const item of [/coffee/i, /Willow/i, /Wednesday/i, /10(:00)?\s*a\.?m/i, /mug/i])
    assert.match(draft, item)
  assert(receipt.includes('Saved locally · library/brain/' + output + ' · SHA-256 ' + digest(draft)))
  assert.equal(changes(), '?? ' + output)
  const before = list()
  const saved = evidence()
  await quit()
  const record = verifyRecord(model, draft)
  start()
  await delay(7500, undefined, { signal: stop.signal }) // Allow two fresh inbox scans of the same file.
  assert.deepEqual(list(), before)
  assert.deepEqual(evidence(), saved)
  assert.equal(changes(), '?? ' + output)
  assert.equal(git('-C', checkout, 'rev-parse', 'HEAD'), head)
  await quit()
  assert.equal(verifyRecord(model, draft), record)
  console.log('PASS · headless inbox, independent review, local Git delivery and restart without replay')
}

try {
  await trial()
} finally {
  await quit()
  rmSync(home, { recursive: true, force: true })
}
