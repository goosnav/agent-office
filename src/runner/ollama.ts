import { z } from 'zod'
import { localBinding } from '../core/planWait'
import { check } from '../core/records'
import type { Command } from '../core/types'
import { writingLimits } from '../core/writing'

const endpoint = 'http://127.0.0.1:11434/api/'
type Preview = (text: string) => void

// /generate streams newline-delimited JSON. Only expose response text. The
// one terminal frame must pass the same receipt checks as an ordinary reply.
async function readReply(res: Response, signal: AbortSignal, preview: Preview) {
  const invalid = 'Incomplete local model reply. Check the model and try again.'
  check(res.body, invalid)
  const reader = res.body.getReader()
  const cancel = () => {
    preview('')
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = ''
  let text = ''
  let bytes = 0
  let receipt: unknown
  function frame(line: string) {
    if (!line.trim()) return
    const part = JSON.parse(line)
    check(
      !receipt && typeof part?.response === 'string' && typeof part.done === 'boolean' && !part.error,
      invalid,
    )
    // Keep reading through a long reply for the usage receipt, but never show
    // more than a message can hold or retain the provider's context array.
    text = (text + part.response).slice(0, 6001)
    if (part.done) receipt = { ...part, response: text }
    else if (part.response && text.length <= 4000) preview(text)
  }
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      check(bytes <= 512 * 1024, invalid)
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) frame(line)
    }
    signal.throwIfAborted()
    frame(pending + decoder.decode())
    check(receipt, invalid)
    return receipt
  } catch {
    cancel()
    signal.throwIfAborted()
    throw Error(invalid)
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

async function api(path: string, signal: AbortSignal, body?: unknown, preview?: Preview) {
  const unavailable = 'Local Ollama unavailable. Start Ollama and check the installed model.'
  try {
    const res = await fetch(endpoint + path, {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal,
    })
    check(res.ok, unavailable)
    return await (preview ? readReply(res, signal, preview) : res.json())
  } catch (error) {
    if (signal.reason?.name === 'TimeoutError' || (error instanceof Error && error.name === 'TimeoutError'))
      throw Error(
        body
          ? 'Local model timed out. Try a shorter question or a smaller model.'
          : 'Ollama model lookup timed out. Check the local service and try again.',
      )
    if (error instanceof TypeError) throw Error(unavailable)
    throw error
  }
}
export async function models(signal = AbortSignal.timeout(3000)) {
  const result = z
    .object({
      models: z.array(
        z.object({
          name: z.string(),
          digest: z.string(),
          remote_host: z.string().optional(),
          size: z.number(),
        }),
      ),
    })
    .parse(await api('tags', signal))
  return result.models
    .filter((m) => !m.remote_host && !/cloud/i.test(m.name) && m.size > 10000000)
    .map((m) => ({ model: `${m.name}@${m.digest}`, bytes: m.size }))
}
export async function validateModelSelection(command: Command) {
  const selected =
    command.type === 'create' || (command.type === 'bind' && command.enabled) ? command.model : undefined
  if (selected)
    check(
      (await models()).some((m) => m.model === selected),
      'Install the selected model in Ollama first.',
    )
}

type Options = {
  fields?: Record<string, unknown>
  system?: string
  drafting?: boolean
  assessment?: boolean
  window?: { context: number; output: number; characters?: number }
  preview?: Preview
}

// Only a metadata lookup runs before the durable claim. Distinguish an
// unavailable endpoint from a healthy installation with a changed tag.
export async function prepareOllama(model: string, signal: AbortSignal) {
  let installed: Awaited<ReturnType<typeof models>>
  try {
    installed = await models(AbortSignal.any([signal, AbortSignal.timeout(5000)]))
  } catch {
    return { ready: false, reason: 'ollama', matches: localBinding } as const
  }
  if (!installed.some((m) => m.model === model))
    return { ready: false, reason: 'missingModel', matches: (id: string) => id === model } as const
  let used = false
  return {
    ready: true,
    localInfer: (prompt: string, turn: AbortSignal, begin: () => void, options: Options = {}) => {
      signal.throwIfAborted()
      check(!used, 'Model check already used.')
      used = true
      return generate(model, prompt, turn, begin, options)
    },
  } as const
}

export async function infer(
  model: string,
  prompt: string,
  signal: AbortSignal,
  beginGeneration: () => void,
  options: Options = {},
) {
  const checkModel = await prepareOllama(model, signal)
  signal.throwIfAborted()
  if (!checkModel.ready)
    throw Error(
      checkModel.reason === 'missingModel'
        ? 'This exact model is no longer installed. Rebind in Server Rack.'
        : 'Local Ollama unavailable. Start Ollama and check the installed model.',
    )
  return checkModel.localInfer(prompt, signal, beginGeneration, options)
}

const decision = z.strictObject({ action: z.enum(['pass', 'task']), brief: z.string().max(1600) })
const decisionFields = {
  action: { type: 'string', enum: decision.shape.action.options },
  brief: { type: 'string' },
}

// The local model chooses only whether to propose work for itself. The normal
// task parser and authorization checks still decide whether to create a job.
function readDecision(response: string) {
  try {
    const { action, brief } = decision.parse(JSON.parse(response))
    if (action === 'pass') return 'PASS'
    if (!brief.trim() || /[\p{Cc}\p{Zl}\p{Zp}]|@(?:task|hire|dismiss|"?tools\/)/iu.test(brief)) return
    return `@task self ${brief.trim()}`
  } catch {
    return
  }
}

async function generate(
  model: string,
  prompt: string,
  signal: AbortSignal,
  beginGeneration: () => void,
  { fields, system, drafting, assessment, window = writingLimits, preview }: Options,
) {
  if (assessment) fields = decisionFields
  const body = {
    model: model.split('@')[0],
    stream: !!preview,
    system,
    think: false,
    format: fields
      ? {
          type: 'object',
          properties: fields,
          required: Object.keys(fields),
          additionalProperties: false,
        }
      : undefined,
    options: {
      temperature: 0,
      num_predict: window.output,
      num_ctx: window.context,
    },
    prompt,
  }
  // From this boundary onward even a transport failure can hide real usage.
  signal.throwIfAborted()
  beginGeneration()
  const parsed = z
    .object({
      done: z.literal(true),
      response: z.string(),
      done_reason: z.string().optional(),
      prompt_eval_count: z.int().nonnegative(),
      eval_count: z.int().nonnegative(),
    })
    .safeParse(await api('generate', signal, body, preview))
  check(parsed.success, 'Invalid local model response or usage receipt. Check Ollama and retry.')
  const res = parsed.data
  const receipt = { inputTokens: res.prompt_eval_count, outputTokens: res.eval_count }
  if (res.response.length > (window.characters ?? 6000) || res.done_reason === 'length')
    return {
      ...receipt,
      error: 'Model output exceeded the turn limit. Shorten the brief or select another model.',
    }
  // A provider refusal is a billed attempt, never an artifact for the editor to approve.
  if (
    drafting &&
    /^\s*(?:(?:sorry|i(?:'m| am) sorry)[,.!]\s*)?i (?:cannot|can['’]t|am unable to) (?:fulfill|comply|assist|provide|help|complete|write|create)\b/i.test(
      res.response,
    )
  )
    return {
      ...receipt,
      error: 'The model declined the writing request. Review the brief and employee profile.',
    }
  if (assessment) {
    const output = readDecision(res.response)
    return output
      ? { ...receipt, output }
      : { ...receipt, error: 'Invalid private meeting decision. No task was created.' }
  }
  return { ...receipt, output: res.response }
}
