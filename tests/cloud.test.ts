import assert from 'node:assert/strict'
import { type TestContext, test } from 'node:test'
import { managementActions } from '../src/core/managementTypes'
import { cloudInfer, cloudModels } from '../src/runner/cloud'
import { reviewFields } from '../src/runner/writing'

const key = 'synthetic-credential'
const prompt = 'Check the supplied work.'
const openai = 'gpt-4.1-mini'
const claude = 'claude-sonnet-4-5-20250929'
const signal = new AbortController().signal
const usage = { input_tokens: 70, output_tokens: 25 }
const text = 'A confirmed reply.'
const message = {
  type: 'message',
  role: 'assistant',
  status: 'completed',
  content: [{ type: 'output_text', text }],
}
const result = { status: 'completed', output: [message], usage }
const reply = {
  type: 'message',
  role: 'assistant',
  stop_reason: 'end_turn',
  content: [{ type: 'text', text }],
  usage,
}

// Intercept the entire transport before invoking either adapter, including negative cases.
function intercept(t: TestContext, respond: () => Response) {
  const calls: Request[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push(new Request(url, options))
    return respond()
  })
  return calls
}

test('discovery only returns supported text models for the selected provider', async (t) => {
  const calls = intercept(t, () =>
    Response.json({
      data: [
        { id: openai },
        { id: 'gpt-4o-mini-2024-07-18' },
        { id: 'gpt-5-mini' },
        { id: openai },
        { id: claude },
        { id: 'claude-opus-4-6' },
        { id: 'claude-sonnet-4-6', capabilities: { structured_outputs: { supported: false } } },
        { id: 'gpt-4o-realtime-preview' },
        { id: 'gpt-4o-audio-preview' },
        { id: 'gpt-4o-search-preview' },
        { id: 'gpt-5-codex' },
        { id: 'gpt-5.1-codex-max' },
        { id: 'gpt-5.3-codex' },
        { id: 'gpt-5.3-codex-spark' },
        { id: 'gpt-6.3-astra' },
        { id: 'gpt-6.2-sol' },
        { id: 'gpt-6.2-cyber' },
        { id: 'claude-haiku-5-5' },
        { id: 'claude-fable-5-2' },
        { id: 'claude-sonnet-5-6' },
        { id: 'claude-opus-5-6' },
        { id: 'text-embedding-3-small' },
        { id: 'claude-test' },
        { id: 'https://untrusted.invalid/' },
        { id: key },
      ],
    }),
  )
  assert.deepEqual(await cloudModels('openai', key, signal), [
    openai,
    'gpt-4o-mini-2024-07-18',
    'gpt-5-mini',
    'gpt-5-codex',
    'gpt-5.1-codex-max',
    'gpt-5.3-codex',
    'gpt-6.3-astra',
    'gpt-6.2-sol',
  ])
  assert.deepEqual(await cloudModels('anthropic', key, signal), [
    claude,
    'claude-opus-4-6',
    'claude-haiku-5-5',
    'claude-fable-5-2',
    'claude-sonnet-5-6',
    'claude-opus-5-6',
  ])
  assert.deepEqual(
    calls.map((r) => r.url),
    ['https://api.openai.com/v1/models', 'https://api.anthropic.com/v1/models?limit=1000'],
  )
  assert(calls.every((r) => r.method === 'GET' && r.redirect === 'error' && r.body === null))
})

test('Responses sends one scoped input and keeps reasoning and cached tokens within totals', async (t) => {
  const calls = intercept(t, () =>
    Response.json({
      ...result,
      output: [{ type: 'reasoning', summary: [{ text: 'Private' }] }, message],
      usage: {
        ...usage,
        input_tokens_details: { cached_tokens: 48 },
        output_tokens_details: { reasoning_tokens: 15 },
      },
    }),
  )
  let started = 0
  const answer = await cloudInfer(
    'openai',
    key,
    openai,
    prompt,
    signal,
    () => {
      started = calls.length + 1
    },
    512,
  )
  assert.deepEqual(answer, { inputTokens: 70, outputTokens: 25, output: text })
  assert.equal(started, 1)
  assert.equal(calls.length, 1)
  const [request] = calls
  assert.equal(request.url, 'https://api.openai.com/v1/responses')
  assert.equal(request.headers.get('authorization'), `Bearer ${key}`)
  assert.equal(request.headers.get('x-api-key'), null)
  assert.equal(request.redirect, 'error')
  assert.equal(request.credentials, 'omit')
  assert.deepEqual(await request.json(), {
    model: openai,
    input: prompt,
    max_output_tokens: 512,
    store: false,
  })
})

test('Messages sums distinct cache totals once and never returns hidden thinking', async (t) => {
  const calls = intercept(t, () =>
    Response.json({
      ...reply,
      content: [{ type: 'thinking', thinking: 'Private' }, ...reply.content],
      usage: {
        ...usage,
        cache_creation_input_tokens: 35,
        cache_read_input_tokens: 95,
        cache_creation: { ephemeral_5m_input_tokens: 35 },
      },
    }),
  )
  const answer = await cloudInfer('anthropic', key, claude, prompt, signal, () => {}, 200)
  assert.deepEqual(answer, { inputTokens: 200, outputTokens: 25, output: text })
  assert.equal(calls.length, 1)
  const [request] = calls
  assert.equal(request.url, 'https://api.anthropic.com/v1/messages')
  assert.equal(request.headers.get('x-api-key'), key)
  assert.equal(request.headers.get('authorization'), null)
  assert.equal(request.headers.get('anthropic-version'), '2026-10-21')
  assert.equal(request.redirect, 'error')
  assert.deepEqual(await request.json(), {
    model: claude,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 200,
  })
})

test('structured fields are required and locally checked even when the wire format omits minimum', async (t) => {
  const fields = { ...reviewFields, target: { type: 'integer', minimum: 0 } }
  const valid = { decision: 'accept', reason: 'The facts match.', mood: 'steady', target: 14 }
  const output = JSON.stringify(valid)
  const attempts = [
    output,
    output,
    'bad json',
    '{}',
    ...[
      { ...valid, target: -1 },
      { ...valid, extra: true },
      { ...valid, decision: 'release' },
    ].map((v) => JSON.stringify(v)),
  ]
  let count = 0
  const calls = intercept(t, () => {
    const text = attempts[count++]
    return Response.json(
      count === 2
        ? { ...reply, content: [{ type: 'text', text }] }
        : { ...result, output: [{ ...message, content: [{ type: 'output_text', text }] }] },
    )
  })
  const ask = () => cloudInfer('openai', key, openai, prompt, signal, () => {}, 200, fields)
  assert.equal((await ask()).output, output)
  assert.equal(
    (await cloudInfer('anthropic', key, claude, prompt, signal, () => {}, 200, fields)).output,
    output,
  )
  const schema = {
    type: 'object',
    properties: { ...reviewFields, target: { type: 'integer' } },
    required: Object.keys(fields),
    additionalProperties: false,
  }
  assert.deepEqual((await calls[0].json()).text.format, {
    type: 'json_schema',
    name: 'office',
    strict: true,
    schema,
  })
  assert.deepEqual((await calls[1].json()).output_config.format, { type: 'json_schema', schema })
  for (const _ of attempts.slice(2)) {
    const failed = await ask()
    assert(failed.error && !failed.output && failed.inputTokens === 70 && failed.outputTokens === 25)
  }
})

test('incomplete, refused, malformed and unexpected tool replies keep usage but cannot become work', async (t) => {
  const open = [
    { ...result, status: 'incomplete' },
    { ...result, status: 'failed', error: { message: key } },
    { ...result, output: [{ ...message, status: 'incomplete' }] },
    { ...result, output: [{ ...message, content: [...message.content, { type: 'refusal', refusal: key }] }] },
    { ...result, output: [message, { type: 'function_call' }] },
    { ...result, output: [], output_text: text },
    ...[key, 'I cannot write this.', 'x'.repeat(6001)].map((text) => ({
      ...result,
      output: [{ ...message, content: [{ type: 'output_text', text }] }],
    })),
  ]
  const anthropic = [
    ...['refusal', 'max_tokens', 'tool_use', 'pause_turn'].map((stop_reason) => ({ ...reply, stop_reason })),
    { ...reply, content: [...reply.content, { type: 'tool_use' }] },
  ]
  const cases = [...open, ...anthropic]
  let i = 0
  const calls = intercept(t, () => Response.json(cases[i++]))
  for (const [index] of cases.entries()) {
    const first = index < open.length
    const failed = await cloudInfer(
      first ? 'openai' : 'anthropic',
      key,
      first ? openai : claude,
      prompt,
      signal,
      () => {},
      200,
    )
    assert(failed.error && !failed.output && !failed.error.includes(key))
    assert.equal(failed.inputTokens, 70)
    assert.equal(failed.outputTokens, 25)
  }
  assert.equal(calls.length, cases.length)
})

test('preflight rejects invalid scope, bounds and cancellation before generation', async (t) => {
  const calls = intercept(t, () => Response.json(result))
  let begun = 0
  const draft = (
    model = openai,
    text = prompt,
    limit = 512,
    token = key,
    abort = signal,
    fields?: Record<string, unknown>,
  ) =>
    cloudInfer(
      'openai',
      token,
      model,
      text,
      abort,
      () => {
        begun++
      },
      limit,
      fields,
    )
  for (const denied of [
    () => draft(claude),
    () => draft(openai, '💡'.repeat(2049)),
    () => draft(openai, prompt, 513),
    () => draft(openai, key),
    () => draft(openai, prompt, 512, `${key}\r\n`),
    () => draft(openai, prompt, 512, key, AbortSignal.abort(Error(key))),
    () => draft(openai, prompt, 512, key, signal, { note: { type: 'string', description: key } }),
  ])
    await assert.rejects(denied, (error: Error) => !error.message.includes(key))
  assert.equal(begun, 0)
  assert.equal(calls.length, 0)
})

test('transport failures, malformed receipts and oversized replies never expose keys or retry', async (t) => {
  const failures = [
    () => {
      throw Error(key)
    },
    () => new Response(key, { status: 401, statusText: key }),
    () => new Response(key, { status: 429 }),
    () => new Response(`not JSON ${key}`),
    () => Response.json({ ...reply, padded: 'x'.repeat(65536) }),
    ...[
      {},
      { ...usage, output_tokens: -1 },
      { ...usage, cache_read_input_tokens: key },
      { ...usage, cache_creation_input_tokens: Number.MAX_SAFE_INTEGER },
    ].map((usage) => () => Response.json({ ...reply, usage })),
  ]
  let i = 0
  let begun = 0
  const calls = intercept(t, () => failures[i++]())
  for (const _ of failures) {
    await assert.rejects(
      cloudInfer(
        'anthropic',
        key,
        claude,
        prompt,
        signal,
        () => {
          begun++
        },
        512,
      ),
      (error: Error) => !error.message.includes(key),
    )
  }
  assert.equal(calls.length, failures.length)
  assert.equal(begun, failures.length)
})

test('aborting a pending stream stops reading without submitting a second request', async (t) => {
  const controller = new AbortController()
  let canceled = false
  const calls = intercept(
    t,
    () =>
      new Response(
        new ReadableStream({
          pull() {
            controller.abort(Error(key))
          },
          cancel() {
            canceled = true
          },
        }),
      ),
  )
  await assert.rejects(cloudModels('openai', key, controller.signal), /canceled/)
  assert(canceled)
  assert.equal(calls.length, 1)
})

test('Codex accepts a full management schema through Responses with no tool access', async (t) => {
  const fields = {
    action: { type: 'string', enum: managementActions },
    recipient: {
      type: 'string',
      enum: ['', 'E-01', ...Array.from({ length: 62 }, (_, i) => `E-${101 + i}`), 'team'],
    },
    body: { type: 'string' },
    observation: { type: 'string' },
  }
  const output = JSON.stringify({
    action: 'hold',
    recipient: '',
    body: 'No changes needed.',
    observation: '',
  })
  const calls = intercept(t, () =>
    Response.json({
      ...result,
      output: [{ ...message, content: [{ type: 'output_text', text: output }] }],
    }),
  )
  const answer = await cloudInfer('openai', key, 'gpt-5.3-codex', prompt, signal, () => {}, 512, fields)
  assert.equal(answer.output, output)
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses')
  const request = await calls[0].json()
  assert.equal(request.model, 'gpt-5.3-codex')
  assert.equal(request.tools, undefined)
  assert.deepEqual(request.text.format.schema.properties, fields)
})
