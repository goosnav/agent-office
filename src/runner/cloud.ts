import { z } from 'zod'
import { recommendModels } from '../core/modelRecommendations'
import { check } from '../core/records'
import { taskLimits } from '../core/task'
import { writingLimits } from '../core/writing'

type Source = 'openai' | 'anthropic'
type Result = { inputTokens: number; outputTokens: number; output?: string; error?: string }

// The same allowlist applies to discovery and generation. Avoid chat-only,
// audio, realtime, search, image, fine-tuned and provider-specific tool models.
const textModel = {
  openai:
    /^(?:gpt-(?:4o|4\.1|(?:[5-9]|[1-9]\d)(?:\.\d+)?)(?:-[a-z]{2,20})?(?:-mini|-max|-nano)?|o(?:[3-9]|[1-9]\d)(?:-mini)?)(?:-\d{4}-\d{2}-\d{2})?$/,
  anthropic: /^claude-[a-z]{2,20}-(?:[4-9]|[1-9]\d)(?:-\d{1,2})?(?:-\d{8})?$/,
}
function supported(source: Source, id: string) {
  return (
    id.length <= 90 &&
    textModel[source].test(id) &&
    !/-(?:chat|audio|realtime|search|image|video|vision|embedding|tts|transcribe|tool|cyber|spark|review|moderation|preview|research|computer)/.test(
      id,
    )
  )
}

async function request(
  source: Source,
  key: string,
  caller: AbortSignal,
  body?: string,
  beginGeneration?: () => void,
): Promise<unknown> {
  check(source === 'openai' || source === 'anthropic', 'Choose a supported provider.')
  check(typeof key === 'string' && /^[!-~]{1,1024}$/.test(key), 'Check the provider API key.')
  const openai = source === 'openai'
  const url = openai
    ? `https://api.openai.com/v1/${body ? 'responses' : 'models'}`
    : `https://api.anthropic.com/v1/${body ? 'messages' : 'models?limit=1000'}`
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (openai) headers.set('Authorization', `Bearer ${key}`)
  else {
    headers.set('x-api-key', key)
    headers.set('anthropic-version', '2026-10-21')
  }
  const signal = AbortSignal.any([caller, AbortSignal.timeout(body ? 90000 : 10000)])
  const canceled = 'Provider request canceled or timed out.'
  check(!signal.aborted, canceled)
  // Do not include provider text, transport exceptions or abort reasons in the ledger.
  beginGeneration?.()
  let response: Response
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers,
      body,
      signal,
      redirect: 'error',
      credentials: 'omit',
    })
  } catch {
    throw Error(signal.aborted ? canceled : 'Unable to reach the provider.')
  }
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {})
    throw Error(`Provider request failed (HTTP ${response.status}). Check access and model support.`)
  }
  const reader = response.body.getReader()
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const maximum = body ? 65536 : 1048576
    let bytes = 0
    let text = ''
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > maximum) throw Error()
      text += decoder.decode(value, { stream: true })
    }
    if (signal.aborted) throw Error()
    return JSON.parse(text + decoder.decode())
  } catch {
    cancel()
    throw Error(signal.aborted ? canceled : 'Provider returned an unreadable or oversized response.')
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

const listing = z.object({
  data: z
    .array(
      z.object({
        id: z.string(),
        description: z.string().nullish(),
        created: z.number().nullish(),
        capabilities: z
          .object({ structured_outputs: z.object({ supported: z.boolean() }).nullish() })
          .nullish(),
        lifecycle: z.string().optional(),
      }),
    )
    .max(5000),
})
export async function cloudCatalog(source: Source, key: string, signal: AbortSignal) {
  const reply = listing.safeParse(await request(source, key, signal))
  check(reply.success, 'Unable to read the provider model list.')
  const available = reply.data.data.filter(
    (m) =>
      supported(source, m.id) &&
      !m.id.includes(key) &&
      m.lifecycle !== 'retired' &&
      m.capabilities?.structured_outputs?.supported !== false,
  )
  const models = [...new Set(available.map(({ id }) => id))]
  const ordered = available.sort(
    (a, b) => (b.created ?? 0) - (a.created ?? 0) || b.id.localeCompare(a.id, 'en', { numeric: true }),
  )
  return {
    models,
    recommendations: recommendModels(
      ordered.map(({ id, description }) => ({ id, description: description ?? undefined })),
    ),
  }
}
export async function cloudModels(source: Source, key: string, signal: AbortSignal): Promise<string[]> {
  return (await cloudCatalog(source, key, signal)).models
}

// Only the flat property maps used by the office cross the API boundary.
// Both dialects support these fields. Enforce numeric constraints locally.
const fields = z.record(
  z.string().regex(/^[a-zA-Z]{1,40}$/),
  z.union([
    z.strictObject({
      type: z.literal('string'),
      enum: z.array(z.string().max(80)).min(1).max(80).optional(),
    }),
    z.strictObject({ type: z.literal('integer'), minimum: z.literal(0).optional() }),
  ]),
)
export function format(structure: Record<string, unknown>) {
  const parsed = fields.safeParse(structure)
  check(parsed.success, 'Unsupported response format.')
  const required = Object.keys(parsed.data)
  check(required.length && required.length <= 16, 'Check the response fields.')
  const properties = Object.fromEntries(
    Object.entries(parsed.data).map(([name, field]) => [
      name,
      field.type === 'integer' ? { type: 'integer' } : field,
    ]),
  )
  const validate = z.strictObject(
    Object.fromEntries(
      Object.entries(parsed.data).map(([name, field]) => [
        name,
        field.type === 'integer' ? z.int().nonnegative() : field.enum ? z.enum(field.enum) : z.string(),
      ]),
    ),
  )
  return { schema: { type: 'object', properties, required, additionalProperties: false }, validate }
}

const count = z.int().nonnegative()
const usage = z.object({
  input_tokens: count,
  output_tokens: count,
  cache_creation_input_tokens: count.default(0),
  cache_read_input_tokens: count.default(0),
})
function receipt(source: Source, value: unknown) {
  const parsed = z.object({ usage }).safeParse(value)
  check(parsed.success, 'Provider returned no valid token receipt.')
  const u = parsed.data.usage
  // OpenAI totals already include cached input and reasoning output.
  const inputTokens =
    u.input_tokens + (source === 'anthropic' ? u.cache_read_input_tokens + u.cache_creation_input_tokens : 0)
  check(
    inputTokens > 0 && Number.isSafeInteger(inputTokens + u.output_tokens),
    'Invalid provider token counts.',
  )
  return { inputTokens, outputTokens: u.output_tokens }
}

const complete = z.literal('completed')
const responses = z.object({
  status: complete,
  incomplete_details: z.null().optional(),
  error: z.null().optional(),
  output: z.array(
    z.union([
      z.object({ type: z.literal('reasoning'), status: complete.optional() }),
      z.object({
        type: z.literal('message'),
        role: z.literal('assistant'),
        status: complete,
        content: z.array(z.object({ type: z.literal('output_text'), text: z.string() })).min(1),
      }),
    ]),
  ),
})
const messages = z.object({
  type: z.literal('message'),
  role: z.literal('assistant'),
  stop_reason: z.literal('end_turn'),
  error: z.null().optional(),
  content: z.array(
    z.union([
      z.object({ type: z.enum(['thinking', 'redacted_thinking']) }),
      z.object({ type: z.literal('text'), text: z.string() }),
    ]),
  ),
})
function answer(source: Source, value: unknown) {
  if (source === 'openai') {
    const reply = responses.safeParse(value)
    if (!reply.success) return ''
    const items = reply.data.output.filter((x) => x.type === 'message')
    if (items.length !== 1) return ''
    return items[0].content.map((part) => part.text).join('')
  }
  const reply = messages.safeParse(value)
  if (!reply.success) return ''
  return reply.data.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
}

export async function cloudInfer(
  source: Source,
  key: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
  beginGeneration: () => void,
  limit: number,
  structure?: Record<string, unknown>,
  directTask = false,
): Promise<Result> {
  check(
    (source === 'openai' || source === 'anthropic') && supported(source, model),
    'Choose a supported provider text model.',
  )
  check(
    prompt.trim() &&
      Buffer.byteLength(prompt) <= writingLimits.context &&
      Number.isInteger(limit) &&
      limit >= 16 &&
      limit <= (directTask ? taskLimits.output : writingLimits.output),
    'Check the provider turn limits.',
  )
  const structured = structure && format(structure)
  const body = JSON.stringify(
    source === 'openai'
      ? {
          model,
          input: prompt,
          store: false,
          max_output_tokens: limit,
          reasoning: model.startsWith('gpt-6') || model.includes('-codex') ? { effort: 'low' } : undefined,
          text: structured && {
            format: { type: 'json_schema', name: 'office', strict: true, schema: structured.schema },
          },
        }
      : {
          model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: limit,
          output_config: structured && { format: { type: 'json_schema', schema: structured.schema } },
        },
  )
  check(Buffer.byteLength(body) <= 65536 && !body.includes(key), 'Check the provider request content.')
  const value = await request(source, key, signal, body, beginGeneration)
  const tokens = receipt(source, value)
  const output = answer(source, value)
  if (
    !output.trim() ||
    output.length > (directTask ? taskLimits.characters : 6000) ||
    output.includes(key) ||
    !tokens.outputTokens ||
    tokens.outputTokens > limit ||
    /^\s*(?:(?:sorry|i(?:'m| am) sorry)[,.!]\s*)?i (?:cannot|can['’]t|am unable to) (?:fulfill|comply|assist|provide|help|complete|write|create)\b/i.test(
      output,
    )
  )
    return { ...tokens, error: 'Provider declined or did not complete a usable response.' }
  if (structured) {
    try {
      if (!structured.validate.safeParse(JSON.parse(output)).success) throw Error()
    } catch {
      return { ...tokens, error: 'Provider returned an invalid structured response.' }
    }
  }
  return { ...tokens, output }
}
