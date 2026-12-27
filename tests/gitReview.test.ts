import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { type TestContext, test } from 'node:test'
import { type ReviewUpdate, reviewTransport } from '../src/runner/gitReview'

const namespace = 'agent-office/195cc4e0-aaaa-4ec7-99dd-26b1864302bf'
const file = 'E-101-W-1.md'
const ref = `refs/heads/${namespace}/W-1`

function fixture(t: TestContext, occupant?: 'file' | 'link' | 'target' | 'directory') {
  const cwd = mkdtempSync('/tmp/agent-office-test-')
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = {
    PATH: '/usr/bin:/bin',
    HOME: cwd,
    LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Test',
    GIT_COMMITTER_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  }
  const git = (args: string[], input?: string) =>
    execFileSync('/usr/bin/git', args, { cwd, env, input, encoding: 'utf8' }).trimEnd()
  git(['init', '--bare', '--quiet', '--initial-branch=main', '--template=', '.'])
  git(['config', 'uploadpack.allowFilter', 'true'])
  const blob = git(['hash-object', '-w', '--stdin'], 'Untouched')
  const tree = (records: string[]) => git(['mktree'], `${records.join('\n')}\n`)
  const entries = [`100644 blob ${blob}\tREADME.md`]
  if (occupant === 'link' || occupant === 'file')
    entries.push(`${occupant === 'link' ? '120000' : '100644'} blob ${blob}\tagent-office`)
  if (occupant === 'target' || occupant === 'directory') {
    const child = tree([`100644 blob ${blob}\t${occupant === 'target' ? file : 'existing.md'}`])
    entries.push(`040000 tree ${child}\tagent-office`)
  }
  const base = git(['commit-tree', tree(entries), '-m', 'Initial'])
  git(['update-ref', 'refs/heads/main', base])
  const update: ReviewUpdate = {
    repository: 'test-org/Notes_1',
    base,
    branch: `${namespace}/W-1`,
    path: `agent-office/${file}`,
    body: '# Feedback\r\nCheck copies for 李.\n',
  }
  const controller = new AbortController()
  // No network protocols, system user configuration, credentials or real remotes.
  const transport = reviewTransport((repository) => {
    assert.equal(repository, update.repository)
    return { url: cwd, env: { GIT_ALLOW_PROTOCOL: 'file' } }
  })
  const refs = () => git(['for-each-ref', '--format=%(refname) %(objectname)'])
  return { git, base, cwd, update, controller, signal: controller.signal, refs, ...transport }
}

test('Review creates only the approved branch and one exact regular file atop pinned main', async (t) => {
  const { git, base, cwd, refs, update, pushReview, verifyReview, signal } = fixture(t, 'directory')
  const before = readdirSync(cwd)
  const authorized: string[] = []
  const commit = await pushReview(update, signal, (oid) => {
    assert.equal(refs(), `refs/heads/main ${base}`)
    authorized.push(oid)
  })
  assert.deepEqual(authorized, [commit])
  assert.match(commit, /^[a-f\d]{40}$/)
  assert.equal(git(['rev-parse', `${commit}^`]), base)
  assert.equal(git(['diff-tree', '--name-status', '-r', base, commit]), `A\t${update.path}`)
  assert.equal(git(['rev-parse', `${commit}:${update.path}`]), git(['hash-object', '--stdin'], update.body))
  assert.equal(git(['rev-parse', `${commit}:README.md`]), git(['rev-parse', `${base}:README.md`]))
  assert.equal(
    git(['rev-parse', `${commit}:agent-office/existing.md`]),
    git(['rev-parse', `${base}:agent-office/existing.md`]),
  )
  assert.equal(refs(), `${ref} ${commit}\nrefs/heads/main ${base}`)
  assert.deepEqual(readdirSync(cwd), before)
  assert(await verifyReview(update, commit, signal))
  assert.equal(await verifyReview(update, base, signal), false)
  const unavailable = reviewTransport(() => ({ url: `${cwd}/missing`, env: { GIT_ALLOW_PROTOCOL: 'file' } }))
  await assert.rejects(unavailable.verifyReview(update, commit, signal), /transport unavailable/)
  assert(await verifyReview(update, commit, signal))
  await assert.rejects(
    pushReview(update, signal, () => assert.fail('duplicate authorization')),
    /already exists/,
  )
  assert.equal(git(['rev-parse', ref]), commit)
})

test('Private scratch index can add the first review folder', async (t) => {
  const { git, update, signal, pushReview } = fixture(t)
  const commit = await pushReview(update, signal, () => {})
  assert.match(git(['ls-tree', commit, '--', update.path]), /^100644 blob /)
})

test('Changed main and unsafe target/ancestor entries fail before authorization', async (t) => {
  for (const occupant of ['file', 'link', 'target', undefined] as const) {
    const { update, base, refs, pushReview, signal } = fixture(t, occupant)
    if (!occupant) update.base = '1'.repeat(40)
    let calls = 0
    await assert.rejects(
      pushReview(update, signal, () => {
        calls++
      }),
      occupant ? /occupied/ : /main changed/,
    )
    assert.equal(calls, 0)
    assert.equal(refs(), `refs/heads/main ${base}`)
  }
})

test('A branch created at the authorization boundary cannot even be fast-forwarded', async (t) => {
  const { git, base, update, signal, pushReview, verifyReview } = fixture(t)
  let attempted = ''
  await assert.rejects(
    pushReview(update, signal, (commit) => {
      attempted = commit
      git(['update-ref', ref, base])
    }),
  )
  assert.equal(git(['rev-parse', ref]), base)
  assert.equal(await verifyReview(update, attempted, signal), false)
})

test('Denied permission, credentials, malformed paths and mismatched work numbers never publish', async (t) => {
  const { base, update, signal, pushReview, refs } = fixture(t)
  const token = 'Bearer synthetic-test-secret'
  await assert.rejects(
    pushReview(update, signal, () => {
      throw Error(token)
    }),
    { message: 'Review authorization denied.' },
  )
  await assert.rejects(
    pushReview(update, signal, () => false),
    /authorization denied/,
  )
  await assert.rejects(
    pushReview(update, signal, async () => {
      throw Error(token)
    }),
    /authorization denied/,
  )
  for (const bad of [
    { repository: 'https://example.invalid/repo' },
    { repository: 'x/repo.git' },
    { repository: 'org/r;cmd' },
    { base: 'HEAD' },
    { base: 'A'.repeat(40) },
    { branch: `${namespace}/W-2` },
    { branch: 'main' },
    { path: 'agent-office/../README' },
    { body: token },
    { body: 'a'.repeat(16001) },
  ]) {
    let calls = 0
    await assert.rejects(
      pushReview({ ...update, ...bad }, signal, () => {
        calls++
      }),
      (error) => error instanceof Error && !error.message.includes(token),
    )
    assert.equal(calls, 0)
  }
  assert.equal(refs(), `refs/heads/main ${base}`)
})

test('An interrupted authorization leaves a reconcilable commit and no branch', async (t) => {
  const { signal, controller, pushReview, verifyReview, update, base, refs } = fixture(t)
  let pending = ''
  await assert.rejects(
    pushReview(update, signal, (commit) => {
      pending = commit
      controller.abort()
    }),
  )
  assert.match(pending, /^[a-f\d]{40}$/)
  await assert.rejects(verifyReview(update, pending, signal))
  assert.equal(await verifyReview(update, pending, new AbortController().signal), false)
  assert.equal(refs(), `refs/heads/main ${base}`)
})
