import { execFile } from 'node:child_process'

const outputLimit = 4096
const unavailable =
  'Local tool sandbox unavailable. This tool requires Linux x64, Node 24, Bubblewrap with user namespaces and prlimit.'

// Bubblewrap is the isolation boundary. The fresh JS context further narrows
// the author API to a synchronous function of one primitive string. Never
// load company bytes as a module or interpolate them into the launcher.
const bootstrap = String.raw`
const fs = require('node:fs')
const vm = require('node:vm')
const [source, input] = fs.readFileSync(0, 'utf8').split('\0')
const sandbox = Object.create(null)
sandbox.console = undefined
const context = vm.createContext(sandbox, {
  codeGeneration: { strings: false, wasm: false },
  microtaskMode: 'afterEvaluate'
})
let fn, result
try {
  fn = vm.compileFunction('"use strict";\n' + source, ['input'], { parsingContext: context })
} catch {
  process.exit(60)
}
try {
  result = fn(input)
} catch {
  process.exit(61)
}
if (typeof result !== 'string' || Buffer.byteLength(result) > ${outputLimit} ||
    !result.trim() || result.includes('\0') || !result.isWellFormed()) process.exit(62)
fs.writeFileSync(1, result, 'utf8')
`

// The packaged x64 Node binary needs only this loader and these six libraries.
// Missing dependencies, namespaces or permissions must stop execution.
const runtime = [
  '/lib64/ld-linux-x86-64.so.2',
  ...['libdl.so.2', 'libstdc++.so.6', 'libm.so.6', 'libgcc_s.so.1', 'libpthread.so.0', 'libc.so.6'].map(
    (name) => `/lib/x86_64-linux-gnu/${name}`,
  ),
]

function sandboxArgs() {
  return [
    // V8 reserves a large virtual range. Limit data allocations separately.
    '--as=1073741824:1073741824',
    '--data=134217728:134217728',
    '--cpu=2:2',
    '--core=0:0',
    '--fsize=0:0',
    '--nofile=32:32',
    '--',
    '/usr/bin/bwrap',
    '--unshare-all',
    '--unshare-user',
    '--disable-userns',
    '--new-session',
    '--die-with-parent',
    '--cap-drop',
    'ALL',
    '--clearenv',
    '--hostname',
    'isolated',
    '--ro-bind',
    process.execPath,
    '/node',
    ...runtime.flatMap((path) => ['--ro-bind', path, path]),
    '--remount-ro',
    '/',
    '--chdir',
    '/',
    '--',
    '/node',
    '--permission',
    '--no-addons',
    '--disable-proto=throw',
    '--disable-sigusr1',
    '--jitless',
    '--max-semi-space-size=1',
    '--max-old-space-size=24',
    '-e',
    bootstrap,
  ]
}

function valid(text: string, limit: number) {
  return (
    typeof text === 'string' &&
    text.length <= limit &&
    Buffer.byteLength(text) <= limit &&
    text.isWellFormed() &&
    !text.includes('\0')
  )
}

// Author example: return input.trim().toUpperCase()
// The caller checks the approved digest and lease before handing over bytes.
export async function runLocalTool(source: string, input: string, signal: AbortSignal): Promise<string> {
  const canceled = () => new DOMException('Local tool canceled.', 'AbortError')
  if (signal.aborted) throw canceled()
  if (process.platform !== 'linux' || process.arch !== 'x64' || !process.versions.node.startsWith('24.'))
    throw Error(unavailable)
  if (!valid(source, 32768) || !source.trim()) throw Error('Use a JavaScript function body up to 32 KiB.')
  if (!valid(input, 8192)) throw Error('Supply plain text input up to 8 KiB.')

  return new Promise((resolve, reject) => {
    const child = execFile(
      '/usr/bin/prlimit',
      sandboxArgs(),
      {
        cwd: '/',
        env: {},
        shell: false,
        encoding: 'buffer',
        timeout: 3000,
        killSignal: 'SIGKILL',
        maxBuffer: outputLimit,
      },
      (error, stdout) => {
        signal.removeEventListener('abort', abort)
        // Never return raw process errors, stacks, command arguments or stderr.
        if (signal.aborted) return reject(canceled())
        if (error) {
          if (error.code === 60)
            return reject(Error('Invalid local tool syntax. Supply a synchronous JavaScript function body.'))
          if (error.code === 61)
            return reject(Error('The local tool threw an error. Check its input and approved code.'))
          if (error.code === 62)
            return reject(Error('The local tool must return nonempty plain text up to 4 KiB.'))
          // Bubblewrap reports a signaled task as 128 plus the Linux signal.
          if (
            error.signal ||
            error.killed ||
            (typeof error.code === 'number' && error.code >= 128) ||
            error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
          )
            return reject(Error('The local tool stopped at a time, memory or output limit.'))
          return reject(Error(unavailable))
        }
        try {
          const result = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout)
          if (valid(result, outputLimit) && result.trim()) return resolve(result)
        } catch {
          // Malformed sandbox output must not become a company record.
        }
        reject(Error('Invalid local tool output.'))
      },
    )
    const abort = () => child.kill('SIGKILL')
    signal.addEventListener('abort', abort, { once: true })
    // Closed stdin on early sandbox failure is reported by the exit handler.
    child.stdin?.on('error', () => {}).end(`${source}\0${input}`, 'utf8')
  })
}
