import { spawn } from 'node:child_process'
import { lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { checkReference } from './catalog'

export type ReviewUpdate = {
  repository: string
  base: string
  branch: string
  path: string
  body: string
}

const oid = /^[a-f0-9]{40}$/
const branchPattern = /^agent-office\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/(W-[1-9]\d*)$/
const main = 'refs/heads/main'
const failure = 'Review transport unavailable. Verify the remote branch before retrying.'

function validate({ repository, base, branch, path, body }: ReviewUpdate) {
  const work = branchPattern.exec(branch)?.[1]
  if (
    !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d_][a-z\d._-]{0,99}$/i.test(repository) ||
    repository.includes('..') ||
    /(?:\.git|\.)$/i.test(repository) ||
    !oid.test(base) ||
    !work ||
    /^agent-office\/E-\d+-(W-[1-9]\d*)\.md$/.exec(path)?.[1] !== work ||
    !body.trim() ||
    Buffer.byteLength(body) > 16000
  )
    throw Error('Invalid review destination, base or document.')
  checkReference(body)
}

function github(repository: string) {
  const agent = process.env.SSH_AUTH_SOCK
  try {
    if (!agent || !isAbsolute(agent) || !lstatSync(agent).isSocket()) throw Error()
  } catch {
    throw Error('Start an SSH agent and verify the GitHub host key first.')
  }
  return {
    url: `git@github.com:${repository}.git`,
    env: {
      GIT_ALLOW_PROTOCOL: 'ssh',
      SSH_AUTH_SOCK: agent,
      SSH_ASKPASS_REQUIRE: 'never',
      GIT_SSH_VARIANT: 'ssh',
      GIT_SSH_COMMAND:
        '/usr/bin/ssh -F /dev/null -oBatchMode=yes -oConnectTimeout=5 -oForwardAgent=no ' +
        '-oPreferredAuthentications=publickey -oIdentityFile=none -oStrictHostKeyChecking=yes ' +
        '-oGlobalKnownHostsFile=/dev/null -oUserKnownHostsFile=~/.ssh/known_hosts -oUpdateHostKeys=no',
    },
  }
}

type Remote = (repository: string) => { url: string; env: NodeJS.ProcessEnv }
type Run = (args: string[], body?: string) => Promise<string>
const config = [
  'core.hooksPath=/dev/null',
  'credential.helper=',
  'transfer.fsckObjects=true',
  'submodule.recurse=false',
].flatMap((k) => ['-c', k])
const fetchMain = [
  'fetch',
  '-q',
  '--depth=1',
  '--filter=blob:none',
  '--no-tags',
  '--no-recurse-submodules',
  '--no-auto-maintenance',
  'origin',
  main,
]
const changes = ['diff-tree', '--no-ext-diff', '--no-renames', '--no-abbrev', '-r', '-z']
const create = ['push', '--porcelain', '--no-verify', '--no-recurse-submodules']

// Each invocation owns a process group. Killing only Git may leave ssh running.
function runner(cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal): Run {
  return (args, body) =>
    new Promise((resolve, reject) => {
      if (signal.aborted) return reject(Error(failure))
      const child = spawn('/usr/bin/git', [...config, ...args], {
        cwd,
        env,
        detached: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      const cancel = () => {
        if (child.pid)
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {
            /* exited */
          }
      }
      signal.addEventListener('abort', cancel, { once: true })
      let output = ''
      child.stdout.setEncoding('utf8').on('data', (data: string) => {
        if (output.length < 8192) output += data
        if (output.length >= 8192) cancel()
      })
      child.stdin.on('error', () => {}).end(body)
      child.on('error', () => reject(Error(failure)))
      child.on('close', (code) => {
        signal.removeEventListener('abort', cancel)
        if (signal.aborted || code !== 0 || output.length >= 8192) reject(Error(failure))
        else resolve(output.trimEnd())
      })
    })
}

async function isolated<T>(
  remote: Remote,
  update: ReviewUpdate,
  signal: AbortSignal,
  operation: (run: Run, url: string, ref: string) => Promise<T>,
) {
  validate(update)
  if (signal.aborted) throw Error(failure)
  const { url, env } = remote(update.repository)
  const dir = mkdtempSync('/tmp/agent-office-review-')
  try {
    const run = runner(
      dir,
      {
        HOME: dir,
        PATH: '/usr/bin:/bin',
        LC_ALL: 'C',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_DIR: dir,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_ATTR_NOSYSTEM: '1',
        GIT_TERMINAL_PROMPT: '0',
        GIT_AUTHOR_NAME: 'Agent Office',
        GIT_COMMITTER_NAME: 'Agent Office',
        GIT_AUTHOR_EMAIL: 'review@agent-office.invalid',
        GIT_COMMITTER_EMAIL: 'review@agent-office.invalid',
        ...env,
      },
      AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    )
    await run(['init', '--quiet', '--bare', '--template=', '.'])
    return await operation(run, url, `refs/heads/${update.branch}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Dependency injection is limited to construction. A review request has no transport fields.
export function reviewTransport(remote: Remote) {
  const lookup = (run: Run, url: string, ...refs: string[]) =>
    run(['ls-remote', '--refs', '--', url, ...refs])
  const verifyReview = async (update: ReviewUpdate, commit: string, signal: AbortSignal) => {
    if (!oid.test(commit)) throw Error('Invalid review commit.')
    return isolated(
      remote,
      { ...update },
      signal,
      async (run, url, ref) => (await lookup(run, url, ref)) === `${commit}\t${ref}`,
    )
  }

  const pushReview = async (
    update: ReviewUpdate,
    signal: AbortSignal,
    authorize: (commit: string) => void,
  ) => {
    const request = { ...update }
    return isolated(remote, request, signal, async (run, url, ref) => {
      const { path, body, base } = request
      await run(['remote', 'add', 'origin', url])
      await run(fetchMain)
      if ((await run(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])) !== base)
        throw Error('Remote main changed. Review the new base first.')
      const parent = await run(['ls-tree', base, '--', 'agent-office'])
      if ((parent && !parent.startsWith('040000 tree ')) || (await run(['ls-tree', base, '--', path])))
        throw Error('Review path is occupied or unsafe.')
      const blob = await run(['hash-object', '-w', '--no-filters', '--stdin'], body)
      await run(['read-tree', base])
      await run(['update-index', '--add', '--cacheinfo', '100644', blob, path])
      const tree = await run(['write-tree', '--missing-ok'])
      const commit = await run(['commit-tree', tree, '-p', base, '-m', `Review ${path}`])
      const diff = await run([...changes, base, commit])
      if (!oid.test(commit) || diff !== `:000000 100644 ${'0'.repeat(40)} ${blob} A\0${path}\0`)
        throw Error('Expected one Markdown addition.')
      if ((await lookup(run, url, main, ref)) !== `${base}\t${main}`)
        throw Error('Remote main changed or the review branch already exists.')
      if (signal.aborted) throw Error(failure)
      try {
        const decision: unknown = authorize(commit)
        if (decision !== undefined) {
          if (decision instanceof Promise) void decision.catch(() => {})
          throw Error()
        }
      } catch {
        throw Error('Review authorization denied.')
      }
      const spec = `${commit}:${ref}`
      const result = await run([...create, `--force-with-lease=${ref}:`, '--', url, spec])
      if (!result.split('\n').some((line) => line.startsWith(`*\t${spec}\t`))) throw Error(failure)
      if ((await lookup(run, url, ref)) !== `${commit}\t${ref}`) throw Error(failure)
      return commit
    })
  }
  return { pushReview, verifyReview }
}

export const { pushReview, verifyReview } = reviewTransport(github)
