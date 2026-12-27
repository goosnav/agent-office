/**
 * Codex qualification only. Run fixed synthetic inventory turns through a real Linux
 * app-server and an in-process Responses fixture. Accept no company data, prompts,
 * credentials, paths or hosted endpoints. Retain only verified receipts. A refusal,
 * unexpected tool, protocol error or timeout fences the process and rejects the run.
 * See dev/codex.md for tool restrictions. Subscription text turns use plan.ts.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { z } from 'zod'

export const codexRoute = Object.freeze({
  version: '0.172.0',
  enabled: false,
  reason:
    'Codex cannot enforce the output token limit or verify a single provider request. Use a qualified local model.',
})

const model = 'office-synthetic'
const modelProvider = 'office_fixture'
const count = z.int().nonnegative()
const usageSchema = z.object({
  inputTokens: count,
  cachedInputTokens: count,
  cacheWriteInputTokens: count,
  outputTokens: count,
  reasoningOutputTokens: count,
  totalTokens: count,
})
const answer = z.strictObject({
  available: z.literal(23),
  incoming: count,
  target: z.literal(31),
  shortfall: count,
  note: z.string().trim().min(1).max(1200),
})
const outputSchema = z.toJSONSchema(answer)
const maxStreamBytes = 512 * 1024
const deadlineMs = 8_000
type Receipt = {
  actor: 'prepare' | 'review'
  threadId: string
  turnId: string
  status: 'completed' | 'interrupted'
  shortfall?: number
  usage?: z.infer<typeof usageSchema>
}

function config(port: number) {
  return `model_provider="${modelProvider}"
model="${model}"
model_reasoning_effort="low"
approval_policy="never"
sandbox_mode="read-only"
web_search="disabled"
analytics.enabled=false
check_for_update_on_startup=false
shell_environment_policy.inherit="none"
project_doc_max_bytes=0
agents.enabled=false
features.hooks=false
features.plugins=false
features.apps=false
features.shell_tool=false
features.unified_exec=false
features.multi_agent_v2=false
features.goals=false
features.default_mode_request_user_input=false
features.memories=false
features.image_generation=false
features.view_image=false
features.skill_search=false
features.shell_snapshot=false
features.skill_mcp_dependency_install=false
features.sleep_tool=false
[model_providers.${modelProvider}]
name="Agent Office synthetic"
base_url="http://127.0.0.1:${port}/v1"
wire_api="responses"
request_max_retries=0
stream_max_retries=0
stream_idle_timeout_ms=4000
requires_openai_auth=false
supports_websockets=false
`
}

// A fixed sequence limits the scope to the regression case. No employee dispatcher
// or caller-supplied input can reach this endpoint.
export async function qualifyCodex(fixture: Server, signal: AbortSignal) {
  signal.throwIfAborted()
  const address = fixture instanceof Server && fixture.address()
  if (!address || typeof address !== 'object' || address.address !== '127.0.0.1')
    throw Error('Qualification requires an active loopback test fixture.')
  if (process.platform !== 'linux') throw Error('Only Linux has a Codex reference fixture.')
  const root = mkdtempSync(join(tmpdir(), 'office-codex-'))
  try {
    mkdirSync(join(root, 'data'))
    writeFileSync(join(root, 'data', 'config.toml'), config(address.port), { mode: 0o600 })
    const receipts: Receipt[] = []
    for (const actor of ['prepare', 'review', 'prepare', 'review'] as const) {
      signal.throwIfAborted()
      if (!fixture.listening) throw Error('Fixture disconnected.')
      const receipt = await turn(root, actor, signal)
      receipts.push(receipt)
      if (receipt.status === 'interrupted') break
    }
    return receipts
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

async function turn(root: string, actor: Receipt['actor'], signal: AbortSignal): Promise<Receipt> {
  const cwd = join(root, actor)
  const slot = join(root, `${actor}.id`)
  const prior = existsSync(slot) ? z.uuid().parse(readFileSync(slot, 'utf8')) : undefined
  if (!prior) mkdirSync(cwd)
  const incoming = prior ? 8 : 3
  const text = `${actor} a synthetic count. Available 23, incoming ${incoming}, target 31. Report shortfall. No tools.`
  const bin = dirname(process.execPath)
  const home = join(root, 'data')
  const child = spawn(join(bin, 'codex'), ['app-server', '--stdio', '--strict-config'], {
    shell: false,
    cwd,
    detached: true,
    stdio: ['pipe', 'pipe', 'ignore'],
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: root,
      CODEX_HOME: home,
      TMPDIR: root,
      HTTP_PROXY: 'http://127.0.0.1:1',
      HTTPS_PROXY: 'http://127.0.0.1:1',
      NO_PROXY: '127.0.0.1',
    },
  })
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()))
  const stop = () => {
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }
    }
  }
  child.on('error', stop)
  child.stdin.on('error', stop)
  let bytes = 0
  child.stdout.on('data', (chunk) => {
    bytes += chunk.length
    if (bytes > maxStreamBytes) stop()
  })
  const timeout = setTimeout(stop, deadlineMs)
  const send = (id: number | undefined, method: string, params: unknown = {}) => {
    child.stdin.write(`${JSON.stringify({ id, method, params })}\n`)
  }
  let threadId = '',
    turnId = ''
  let usage: Receipt['usage']
  let interrupted = false,
    acknowledged = false
  const cancel = () => (turnId ? send(5, 'turn/interrupt', { threadId, turnId }) : stop())
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const lines = createInterface({ input: child.stdout })
    send(1, 'initialize', {
      clientInfo: { name: 'agent_office_qa', title: 'Agent Office QA', version: '0.1.0' },
    })
    let expected = 1
    for await (const line of lines) {
      const { method, id, result, error, params } = JSON.parse(line)
      if (error || bytes > maxStreamBytes || (id !== undefined && (method || id !== expected++)))
        throw Error('Codex request denied or unexpected reply.')
      if (id === 1) {
        if (result.codexHome !== home) throw Error('Codex isolation failed.')
        send(undefined, 'initialized')
        send(2, 'account/read', { refreshToken: false })
      } else if (id === 2) {
        if (result.account !== null || result.userId !== null || result.requiresOpenaiAuth !== false)
          throw Error('Qualification cannot use an account.')
        send(3, prior ? 'thread/resume' : 'thread/start', {
          threadId: prior,
          model,
          modelProvider,
          cwd,
          approvalPolicy: 'never',
          sandbox: 'read-only',
          baseInstructions: 'Return a synthetic inventory report in JSON. Never use tools.',
        })
      } else if (id === 3) {
        threadId = z.uuid().parse(result.thread.id)
        if (
          (prior && prior !== threadId) ||
          result.thread.cliVersion !== codexRoute.version ||
          result.model !== model ||
          result.modelProvider !== modelProvider ||
          result.reasoningEffort !== 'low' ||
          result.cwd !== cwd ||
          result.thread.cwd !== cwd ||
          result.runtimeWorkspaceRoots?.length !== 1 ||
          result.runtimeWorkspaceRoots[0] !== cwd ||
          result.approvalPolicy !== 'never' ||
          result.sandbox.type !== 'readOnly' ||
          result.sandbox.networkAccess !== false ||
          result.instructionSources.length
        )
          throw Error('Unexpected Codex identity or permission scope.')
        if (!prior) writeFileSync(slot, threadId, { flag: 'wx', mode: 0o600, flush: true })
        send(4, 'turn/start', { threadId, input: [{ type: 'text', text, text_elements: [] }], outputSchema })
      } else if (id === 4) {
        turnId = z.uuid().parse(result.turn.id)
      } else if (id === 5 && signal.aborted) {
        acknowledged = true
      } else if (method === 'item/started' || method === 'item/completed') {
        if (!['agentMessage', 'userMessage', 'reasoning'].includes(params.item.type))
          throw Error('Tool denied in Codex qualification.')
      } else if (
        method === 'thread/tokenUsage/updated' &&
        params.threadId === threadId &&
        params.turnId === turnId
      ) {
        usage = usageSchema.parse(params.tokenUsage.last)
      } else if (method === 'turn/completed' && params.threadId === threadId && params.turn.id === turnId) {
        if (params.turn.status === 'interrupted' && signal.aborted) interrupted = true
        else {
          if (signal.aborted || !usage || params.turn.status !== 'completed')
            throw Error('Unverified Codex completion.')
          const [message] = z
            .array(z.object({ type: z.literal('agentMessage'), text: z.string().max(2048) }))
            .length(1)
            .parse(params.turn.items)
          const report = answer.parse(JSON.parse(message.text))
          if (
            report.incoming !== incoming ||
            report.shortfall !== Math.max(0, report.target - report.available - incoming)
          )
            throw Error('Incorrect synthetic inventory.')
          return { actor, threadId, turnId, status: 'completed', shortfall: report.shortfall, usage }
        }
      }
      if (interrupted && acknowledged) return { actor, threadId, turnId, status: 'interrupted', usage }
    }
    throw Error('Codex closed before verification.')
  } finally {
    signal.removeEventListener('abort', cancel)
    child.stdin.end()
    const fence = setTimeout(stop, 500)
    await closed
    clearTimeout(fence)
    clearTimeout(timeout)
  }
}
