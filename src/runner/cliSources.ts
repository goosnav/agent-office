import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { platform, userInfo } from 'node:os'
import { posix, win32 } from 'node:path'
import type { CLIStatus as Status, PlanSource as Source } from '../core/source'
import { cachedCodexModels, catalogCommands, parseCatalog } from './modelCatalog'

type Installation = { path: string; prefix: string; label: string }
type Result = { code: number; stdout: string; stderr: string }

// Only native metadata probes can signal a transient failure to the scheduler.
export class CLIProbeTimeout extends Error {
  constructor() {
    super('The CLI status check timed out. No generation request sent.')
  }
}

const nativeTarget = {
  codex: /^\.codex\/packages\/standalone\/(?:current|releases\/[\w.-]+)\/bin\/codex$/,
  claude: /^\.local\/share\/claude\/versions\/\d+\.\d+\.\d+$/,
}
const wingetTarget = {
  codex:
    /^appdata\/local\/microsoft\/winget\/packages\/openai\.codex_[\w.-]+\/(?:bin\/)?codex(?:-(?:x86_64|aarch64)-pc-windows-msvc)?\.exe$/,
  claude: /^appdata\/local\/microsoft\/winget\/packages\/anthropic\.claudecode_[\w.-]+\/claude\.exe$/,
}
const brewTarget = {
  codex: /^(?:Caskroom|Cellar)\/codex\/[\w.-]+\/(?:bin\/)?codex(?:-(?:aarch64|x86_64)-apple-darwin)?$/,
  claude: /^(?:Caskroom|Cellar)\/claude-code(?:@latest)?\/[\w.-]+\/(?:bin\/)?claude$/,
}
const npmTarget = {
  codex: 'lib/node_modules/@openai/codex/bin/codex.js',
  claude: 'lib/node_modules/@anthropic-ai/claude-code/cli.js',
}

function candidates(source: Source, home: string, os: NodeJS.Platform) {
  if (os === 'win32') {
    const dirs = ['.local/bin', 'AppData/Local/Microsoft/WinGet/Links']
    if (source === 'codex') {
      dirs.unshift('AppData/Local/Programs/OpenAI/Codex/bin')
      // Target the bundled executable directly. A .cmd or .ps1 shim would require a shell.
      const vendor = 'AppData/Roaming/npm/node_modules/@openai/codex/node_modules/@openai'
      const triple = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
      dirs.push(`${vendor}/codex-win32-${process.arch}/vendor/${triple}-pc-windows-msvc/bin`)
    }
    return dirs.map((dir) => win32.join(home, dir, `${source}.exe`))
  }
  const nvm = posix.join(home, '.nvm/versions/node')
  const prefixes = [posix.join(home, '.local'), posix.join(home, '.npm-global')]
  if (os === 'darwin') prefixes.push('/opt/homebrew')
  try {
    if (realpathSync.native(nvm) === nvm) {
      const versions = readdirSync(nvm).filter((v) => /^v\d+\.\d+\.\d+$/.test(v))
      versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      for (const version of versions.slice(0, 16)) prefixes.push(posix.join(nvm, version))
    }
  } catch {
    /* NVM is optional. */
  }
  prefixes.push('/usr/local', '/usr')
  return prefixes.map((prefix) => posix.join(prefix, 'bin', source))
}

function normalize(path: string, windows: boolean) {
  return windows ? path.replace(/^\\\\\?\\/, '').toLowerCase() : path
}

// Never search PATH, cwd, the runner bundle, a company folder or a caller-specified home.
export function cliExecutable(source: Source): Installation | undefined {
  const os = platform()
  if ((source !== 'codex' && source !== 'claude') || !['win32', 'linux', 'darwin'].includes(os)) return
  const windows = os === 'win32'
  const p = windows ? win32 : posix
  const { homedir: home, uid } = userInfo()
  if (windows ? !/^[A-Za-z]:\\/.test(home) : !posix.isAbsolute(home) || home.includes(':')) return
  for (const link of candidates(source, home, os)) {
    try {
      const path = realpathSync.native(link)
      const actual = normalize(path, windows)
      const local = p.relative(normalize(home, windows), actual).replaceAll('\\', '/')
      const prefix = p.dirname(p.dirname(link))
      const within = p.relative(prefix, actual)
      if (windows && !actual.endsWith('.exe')) continue
      const native = nativeTarget[source].test(windows ? local.slice(0, -4) : local)
      const packageLink = windows
        ? wingetTarget[source].test(local)
        : within === npmTarget[source] || (os === 'darwin' && brewTarget[source].test(within))
      if (actual !== normalize(link, windows) && !native && !packageLink) continue
      const file = lstatSync(path)
      if (
        !file.isFile() ||
        file.nlink !== 1 ||
        (!windows && ((file.uid !== 0 && file.uid !== uid) || file.mode & 2 || !(file.mode & 0o111)))
      )
        continue
      const label = link.startsWith(home + p.sep)
        ? (windows ? '%USERPROFILE%' : '~') + link.slice(home.length)
        : link
      return { path, prefix, label }
    } catch {
      /* Missing or inaccessible candidate. */
    }
  }
}

function execute(
  file: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal,
  catalog?: { input?: string },
): Promise<Result> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = execFile(
      file,
      args,
      {
        cwd,
        env,
        shell: false,
        signal,
        windowsHide: true,
        timeout: 3500,
        killSignal: 'SIGKILL',
        maxBuffer: catalog ? 4 * 1024 * 1024 : 16384,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        const code = error?.code ?? (error ? -1 : 0)
        // execFile's own timeout kills with the configured signal. A signal
        // from outside the runner, a full output buffer or cancellation is different.
        if (
          code === 'ETIMEDOUT' ||
          code === 'EAGAIN' ||
          (error?.killed && error.signal === 'SIGKILL' && error.code == null)
        )
          reject(new CLIProbeTimeout())
        else if (code !== 0 && code !== 1) reject(Error())
        else resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() })
      },
    )
    if (catalog?.input) child.stdin?.on('error', () => reject(Error()))
    child.stdin?.end(catalog?.input)
  })
}

async function run(
  source: Source,
  app: Installation,
  args: string[],
  signal?: AbortSignal,
  catalog?: { input?: string },
): Promise<Result> {
  const home = userInfo().homedir
  const os = platform()
  const windows = os === 'win32'
  const p = windows ? win32 : posix
  const stores = (source === 'codex' ? ['.codex'] : ['.claude', '.claude.json']).map((name) =>
    p.join(home, name),
  )
  for (const path of stores) if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error()
  const env = {
    HOME: home,
    PATH: `${app.prefix}/bin:/usr/bin:/bin`,
    LANG: 'C.UTF-8',
    TMPDIR: '/tmp',
    NO_COLOR: '1',
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  }
  const bwrap = '/usr/bin/bwrap'
  const sandbox = os === 'linux' && lstatSync(bwrap, { throwIfNoEntry: false })
  if (sandbox) {
    // Never retry a failed sandbox command outside it.
    if (!sandbox.isFile() || sandbox.uid !== 0 || sandbox.mode & 0o022) throw Error()
    const paths = ['/usr', '/etc', '/lib', '/lib64', '/bin', ...stores]
    if (!app.prefix.startsWith('/usr')) paths.push(app.path.endsWith('.js') ? app.prefix : app.path)
    return execute(
      bwrap,
      [
        '--unshare-all',
        '--die-with-parent',
        '--new-session',
        ...paths.flatMap((path) => ['--ro-bind-try', path, path]),
        '--dev',
        '/dev',
        '--proc',
        '/proc',
        '--tmpfs',
        '/tmp',
        '--chdir',
        '/tmp',
        app.path,
        ...args,
      ],
      '/',
      env,
      signal,
      catalog,
    )
  }

  // Fixed temp roots keep caller-provided TMPDIRs and project files out of the probe.
  const tmp = windows ? p.join(home, 'AppData/Local/Temp') : os === 'darwin' ? '/private/tmp' : '/tmp'
  if (normalize(realpathSync.native(tmp), windows) !== normalize(tmp, windows)) throw Error()
  const cwd = mkdtempSync(p.join(tmp, 'office-cli-'))
  try {
    env.TMPDIR = cwd
    if (windows)
      Object.assign(env, {
        PATH: 'C:\\Windows\\System32',
        SystemRoot: 'C:\\Windows',
        TEMP: cwd,
        TMP: cwd,
        USERPROFILE: home,
        APPDATA: p.join(home, 'AppData/Roaming'),
        LOCALAPPDATA: p.join(home, 'AppData/Local'),
      })
    return await execute(app.path, args, cwd, env, signal, catalog)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

export async function probeCLI(
  source: Source,
  identify?: (account: string, personal?: boolean) => void,
  signal?: AbortSignal,
): Promise<Status> {
  const unknown = {
    installed: false,
    signedIn: null,
    detail: 'CLI not found in a supported installation location.',
  }
  let app: Installation | undefined
  let version: string | undefined
  try {
    app = cliExecutable(source)
    if (!app) return unknown
    const v = await run(source, app, ['--version'], signal)
    const pattern =
      source === 'codex'
        ? /^codex-cli (\d{1,5}\.\d{1,5}\.\d{1,5})$/
        : /^(\d{1,5}\.\d{1,5}\.\d{1,5}) \(Claude Code\)$/
    version = pattern.exec(v.stdout)?.[1]
    if (v.code || !version) throw Error()
    const report = (signedIn: boolean, plan: boolean, detail: string): Status => ({
      installed: true,
      version,
      signedIn,
      plan,
      detail: `${app?.label} · ${detail}`,
    })
    if (source === 'codex') {
      const { code, stdout, stderr } = await run(
        source,
        app,
        ['-c', 'features.hooks=false', 'login', 'status'],
        signal,
      )
      const lines = [stdout, stderr]
        .join('\n')
        .split(/\r?\n/)
        .filter((s) => /^(Logged in|Not logged in)/.test(s))
      if (lines.length !== 1) throw Error()
      const status = lines[0]
      if (!code && status === 'Logged in using ChatGPT') return report(true, true, 'Signed in with ChatGPT.')
      if (!code && /^Logged in using (?:an? )?API key\b/i.test(status))
        return report(true, false, 'API key login. Run codex login and choose ChatGPT to use your plan.')
      if (code === 1 && status === 'Not logged in')
        return report(false, false, 'Run codex login and choose ChatGPT.')
    } else {
      const { code, stdout } = await run(
        source,
        app,
        ['--setting-sources', '', '--settings', '{"disableAllHooks":true}', 'auth', 'status', '--json'],
        signal,
      )
      const {
        loggedIn,
        authMethod,
        subscriptionType,
        apiProvider,
        apiKeySource,
        email,
        orgId,
        organizationUuid,
      } = JSON.parse(stdout)
      if (typeof loggedIn !== 'boolean' || loggedIn !== (code === 0)) throw Error()
      const hint = 'Run claude auth login and choose Claude.ai.'
      if (!loggedIn) return report(false, false, hint)
      if (
        (apiKeySource && apiKeySource !== 'none') ||
        ['api_key', 'api_key_helper', 'third_party'].includes(authMethod)
      )
        return report(true, false, `API or third-party login. ${hint}`)
      if (
        authMethod === 'claude.ai' &&
        (apiProvider === undefined || apiProvider === 'firstParty') &&
        ['pro', 'max', 'ultra', 'team', 'enterprise'].includes(subscriptionType)
      ) {
        // Only the runner gets an opaque account binding. Keep all identifiers out of the status response.
        if (identify && typeof email === 'string' && email.trim()) {
          const org = [orgId, organizationUuid].find((value) => typeof value === 'string' && value.trim())
          const identity = JSON.stringify(['claude.ai-v1', email.trim(), org?.trim() ?? ''])
          identify(
            createHash('sha256').update(identity).digest('hex'),
            ['pro', 'max'].includes(subscriptionType),
          )
        }
        return report(true, true, 'Claude.ai subscription login.')
      }
      return report(true, false, `Claude.ai subscription unverified. ${hint}`)
    }
  } catch (error) {
    if (signal && !signal.aborted && error instanceof CLIProbeTimeout) throw error
    /* Native output, paths from errors and account details stay private. */
  }
  const check = source === 'codex' ? 'codex login status' : 'claude auth status'
  return app
    ? {
        installed: true,
        version,
        signedIn: null,
        detail: `${app.label} · Could not verify sign-in. Run ${check} in your terminal.`,
      }
    : unknown
}

// Discovery is limited to the picker. Employee dispatch and quota preflights
// continue to check sign-in without loading a catalog on every turn.
export async function availableCLI(source: Source): Promise<Status> {
  const status = await probeCLI(source)
  if (!status.plan) return status
  try {
    const app = cliExecutable(source)
    if (!app) return status
    if (source === 'codex' && status.version) {
      const catalog = await cachedCodexModels().catch(() => undefined)
      if (catalog) return { ...status, ...catalog, catalog: 'cache' }
    }
    const command = catalogCommands[source]
    const reply = await run(source, app, command.args, undefined, command)
    if (!reply.code) {
      const catalog = parseCatalog(source, reply.stdout)
      if (catalog) return { ...status, ...catalog, catalog: source === 'codex' ? 'bundled' : 'cli' }
    }
  } catch {
    // Older CLIs, malformed catalogs and timeouts still allow the native default.
  }
  return status
}
