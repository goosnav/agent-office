import { type ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { z } from 'zod'
import { check } from '../core/records'
import { cliExecutable } from './cliSources'
import { type ShopifyRead, shopifyRequest } from './shopify'

const unavailable =
  'Check your Codex sign-in and the Shopify app in ChatGPT. The read-only connection is unavailable.'
const failed = 'Shopify did not return a complete result. Check the connection and selected store.'
const server = 'codex_apps'
const shopify = {
  id: 'asdk_app_69e65c430b3081919aa4d962ab5d1698',
  name: 'Shopify',
  tool: 'shopify.graphql_query',
} as const
const controls = [
  'features.hooks=false',
  'features.plugins=false',
  'features.shell_tool=false',
  'features.shell_snapshot=false',
  'features.skill_mcp_dependency_install=false',
  'features.unified_exec=false',
  'analytics.enabled=false',
  'project_doc_max_bytes=0',
  'model_provider="openai"',
  'shell_environment_policy.inherit="none"',
  'chatgpt_base_url="https://chatgpt.com/backend-api"',
].flatMap((c) => ['-c', c])

// Codex merges mcp_servers={} with the user's registrations. Disable each
// explicitly before a thread can start. Keep only names from the CLI table.
export function disableOtherServers(table: string) {
  if (/^No MCP servers configured[^\n]*$/.test(table.trim())) return []
  const flags: string[] = []
  let header = false
  for (const line of table.split(/\r?\n/)) {
    if (!line.trim()) continue
    if (/^Name\s+(?:Command|Url)\s+/.test(line)) {
      header = true
      continue
    }
    const name = /^([A-Za-z0-9_-]{1,100})\s+/.exec(line)?.[1]
    check(header && name && name !== server && flags.length < 128, unavailable)
    flags.push('-c', `mcp_servers.${name}.enabled=false`)
  }
  check(header && flags.length, unavailable)
  return flags
}

const inventory = z.object({
  nextCursor: z.null(),
  data: z.tuple([
    z.object({
      name: z.literal(server),
      runtimeStatus: z.literal('connected'),
      httpOrigin: z.literal('https://chatgpt.com'),
      environmentId: z.null().optional(),
      toolsError: z.null(),
      pluginId: z.null(),
      tools: z.object({
        [shopify.tool]: z.object({
          name: z.literal(shopify.tool),
          annotations: z.object({
            readOnlyHint: z.literal(true),
            destructiveHint: z.literal(false),
            openWorldHint: z.literal(false),
          }),
          _meta: z.object({ connector_name: z.literal(shopify.name), connector_id: z.literal(shopify.id) }),
        }),
      }),
    }),
  ]),
})
const installed = z.object({
  apps: z.array(z.object({ id: z.string(), enabled: z.boolean(), callable: z.boolean() })),
})
const response = z.object({
  isError: z.literal(false).optional(),
  structuredContent: z.object({
    data: z.record(z.string(), z.unknown()),
    errors: z.array(z.never()).optional(),
  }),
})

// The app server owns authentication. No turn/start, arbitrary MCP argument,
// user prompt, project root, or model endpoint is reachable through this path.
export async function shopifySession(
  child: Pick<ChildProcessWithoutNullStreams, 'stdin' | 'stdout'>,
  cwd: string,
  operation?: ShopifyRead,
) {
  const args = operation === undefined ? undefined : shopifyRequest(operation)
  if (args)
    check(
      typeof args.query === 'string' &&
        /^query\s/.test(args.query) &&
        !/\b(?:mutation|subscription|__schema|__type)\b/i.test(args.query),
      unavailable,
    )
  let id = 0
  const lines = createInterface({ input: child.stdout })
  const messages = lines[Symbol.asyncIterator]()
  const send = (method: string, params: object, n?: number) =>
    child.stdin.write(`${JSON.stringify({ method, params, id: n })}\n`)
  const request = async (method: string, params: object): Promise<unknown> => {
    send(method, params, ++id)
    for (;;) {
      const next = await messages.next()
      check(!next.done, unavailable)
      const msg = JSON.parse(next.value)
      if (msg.id === undefined && typeof msg.method === 'string' && !msg.error) continue
      // Refuse approval prompts, server requests and out-of-order results.
      check(msg.id === id && msg.method === undefined && !msg.error && msg.result, unavailable)
      return msg.result
    }
  }
  try {
    await request('initialize', {
      clientInfo: { name: 'agent_office', version: '0.1.0' },
      capabilities: { experimentalApi: true },
    })
    send('initialized', {})
    const account = await request('account/read', { refreshToken: false })
    check(
      z.object({ account: z.object({ type: z.literal('chatgpt') }) }).safeParse(account).success,
      unavailable,
    )
    const result = await request('thread/start', {
      ephemeral: true,
      sandbox: 'read-only',
      approvalPolicy: 'never',
      cwd,
      modelProvider: 'openai',
      environments: [],
    })
    const threadId = z.object({ thread: z.object({ id: z.uuid() }) }).parse(result).thread.id
    const tools = await request('mcpServerStatus/list', { threadId, serverName: server })
    check(inventory.safeParse(tools).success, unavailable)
    // An unfiltered inventory can include connectors disabled in this account.
    const apps = installed
      .parse(await request('app/installed', { threadId }))
      .apps.filter((a) => a.id === shopify.id)
    check(apps.length === 1 && apps[0].enabled && apps[0].callable, unavailable)
    if (!args) return true
    const r = await request('mcpServer/tool/call', { threadId, server, tool: shopify.tool, arguments: args })
    const parsed = response.safeParse(r)
    check(
      parsed.success && Buffer.byteLength(JSON.stringify(parsed.data.structuredContent.data)) <= 128 * 1024,
      failed,
    )
    return parsed.data.structuredContent.data
  } finally {
    lines.close()
  }
}

async function run(signal: AbortSignal, operation?: ShopifyRead) {
  signal.throwIfAborted()
  const app = cliExecutable('codex')
  check(app, unavailable)
  const cwd = mkdtempSync(join(tmpdir(), 'office-app-'))
  const { homedir, username } = userInfo()
  const win = process.env.SystemRoot || 'C:\\Windows'
  const env = {
    ...(process.platform === 'win32'
      ? {
          PATH: `${win}\\System32;${win}`,
          SystemRoot: win,
          USERPROFILE: homedir,
          LOCALAPPDATA: join(homedir, 'AppData', 'Local'),
          APPDATA: join(homedir, 'AppData', 'Roaming'),
        }
      : { PATH: `${app.prefix}/bin:/usr/bin:/bin` }),
    USER: username,
    HOME: cwd,
    CODEX_HOME: join(homedir, '.codex'),
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
    TMPDIR: cwd,
    TMP: cwd,
    TEMP: cwd,
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  try {
    const listing = await promisify(execFile)(app.path, [...controls, 'mcp', 'list'], {
      cwd,
      env,
      signal: deadline,
      windowsHide: true,
      timeout: 5000,
      killSignal: 'SIGKILL',
      maxBuffer: 256 * 1024,
    })
    const disable = disableOtherServers(listing.stdout)
    deadline.throwIfAborted()
    check(cliExecutable('codex')?.path === app.path, unavailable)
    const group = process.platform !== 'win32'
    const child = spawn(app.path, ['app-server', '--stdio', ...controls, ...disable], {
      env,
      cwd,
      windowsHide: true,
      detached: group,
      shell: false,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()))
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        try {
          if (group) process.kill(-child.pid, 'SIGKILL')
          else child.kill('SIGKILL')
        } catch {
          child.kill('SIGKILL')
        }
      }
      child.stdin.destroy()
      child.stdout.destroy()
    }
    deadline.addEventListener('abort', stop, { once: true })
    child.on('error', stop)
    child.stdin.on('error', stop)
    let size = 0
    child.stdout.on('data', (chunk) => {
      size += chunk.length
      if (size > 8 * 1024 * 1024) stop()
    })
    try {
      const data = await Promise.race([
        shopifySession(child, cwd, operation),
        closed.then(() => {
          throw Error(unavailable)
        }),
      ])
      check(!stopped && !deadline.aborted, unavailable)
      return data
    } finally {
      deadline.removeEventListener('abort', stop)
      stop()
      await closed
    }
  } catch (error) {
    signal.throwIfAborted()
    throw Error(error instanceof Error && error.message === failed ? failed : unavailable)
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function shopifyAvailable(signal: AbortSignal): Promise<boolean> {
  try {
    return (await run(signal)) === true
  } catch {
    signal.throwIfAborted()
    return false
  }
}
export async function shopifyQuery(operation: ShopifyRead, signal: AbortSignal): Promise<unknown> {
  check(operation !== undefined, unavailable)
  return run(signal, operation)
}
