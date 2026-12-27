import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claudeArgs, claudeResult } from '../src/runner/claudePlan'

test('Claude Code uses one native print turn with no session, tools or schema tool', () => {
  const args = claudeArgs('default')
  const option = (flag: string) => {
    const i = args.indexOf(flag)
    assert(i >= 0, flag)
    return args[i + 1]
  }
  for (const flag of [
    '-p',
    '--safe-mode',
    '--strict-mcp-config',
    '--no-chrome',
    '--no-session-persistence',
    '--disable-slash-commands',
  ])
    assert(args.includes(flag), flag)
  for (const flag of [
    '--bare',
    '--model',
    '--fallback-model',
    '--resume',
    '--continue',
    '--mcp-config',
    '--json-schema',
  ])
    assert(!args.includes(flag), flag)
  assert.equal(option('--output-format'), 'json')
  assert.equal(option('--max-turns'), '1')
  assert.equal(option('--tools'), '')
  assert.equal(option('--setting-sources'), '')
  assert.equal(option('--permission-mode'), 'dontAsk')
  assert.equal(option('--permission-prompts'), 'none')
  assert.equal(option('--prompt-suggestions'), 'false')
  assert.deepEqual(JSON.parse(option('--settings')), {
    disableAllHooks: true,
    enableArtifact: false,
    autoMemoryEnabled: false,
  })
  const structured = claudeArgs('claude-sonnet-4-6', { privateField: { type: 'string' } })
  assert.deepEqual(structured.slice(-2), ['--model', 'claude-sonnet-4-6'])
  assert(!structured.includes('--json-schema'))
  assert(!structured.join(' ').includes('privateField'))
  assert.match(structured[structured.indexOf('--system-prompt') + 1], /JSON object/)
  for (const model of ['', '--tools', 'foo\nbar', '../name', 'haiku --continue'])
    assert.throws(() => claudeArgs(model))
})

const model = {
  inputTokens: 9,
  cacheReadInputTokens: 31,
  cacheCreationInputTokens: 20,
  outputTokens: 12,
  webSearchRequests: 0,
}
const usage = {
  input_tokens: 9,
  cache_read_input_tokens: 31,
  cache_creation_input_tokens: 20,
  output_tokens: 12,
  cache_creation: { ephemeral_5m_input_tokens: 12, ephemeral_1h_input_tokens: 8 },
  server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 },
  output_tokens_details: { thinking_tokens: 3 },
}
const complete = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  stop_reason: 'end_turn',
  terminal_reason: 'completed',
  num_turns: 1,
  permission_denials: [],
  modelUsage: { 'claude-sonnet-4-6': model },
  usage,
  result: 'A simple reply.',
}

test('only the final result text and full metered usage leave the CLI boundary', () => {
  for (const result of ['A simple reply.', '{"status":"ready"}']) {
    const stdout = JSON.stringify({
      ...complete,
      authMethod: 'claude.ai',
      apiProvider: 'firstParty',
      result,
      session_id: 'private-session',
    })
    assert.deepEqual(claudeResult(stdout), { inputTokens: 60, outputTokens: 12, output: result })
  }
})

test('incomplete turns, tools, fallback and non-plan evidence cannot become employee output', () => {
  const secret = 'private-provider-error'
  for (const change of [
    { subtype: 'error_max_turns' },
    { is_error: true },
    { terminal_reason: 'aborted_tools' },
    { api_error_status: 401 },
    { stop_reason: 'max_tokens' },
    { stop_reason: 'refusal' },
    { stop_reason: 'tool_use' },
    { num_turns: 2 },
    { permission_denials: [{ tool_name: 'Read' }] },
    { structured_output: { status: 'ready' } },
    { local_command: 'compact' },
    { authMethod: 'api_key' },
    { apiProvider: 'bedrock' },
    { apiKeySource: 'ANTHROPIC_API_KEY' },
    { usage: { ...usage, server_tool_use: { web_fetch_requests: 1 } } },
    { usage: { ...usage, fallback_credit: {} } },
    { modelUsage: { one: model, two: model } },
    { modelUsage: { one: { ...model, webSearchRequests: 1 } } },
    { modelUsage: { one: { ...model, cacheReadInputTokens: 0 } } },
    { result: '  ' },
    { result: 'x'.repeat(6001) },
  ]) {
    const failed = claudeResult(JSON.stringify({ ...complete, result: secret, ...change }))
    assert.equal(failed.inputTokens, 60)
    assert.equal(failed.outputTokens, 12)
    assert(failed.error && !failed.error.includes(secret))
    assert.equal(failed.output, undefined)
  }
})

test('a malformed or ambiguous usage receipt fails without logging supplied text', () => {
  const raw = JSON.stringify(complete)
  for (const stdout of [
    'private stdout',
    `${raw}\n${raw}`,
    raw + ' '.repeat(131072),
    '{}',
    ...[
      undefined,
      { ...usage, output_tokens: -1 },
      { ...usage, cache_read_input_tokens: 0.5 },
      { ...usage, cache_creation_input_tokens: Number.MAX_SAFE_INTEGER },
    ].map((usage) => JSON.stringify({ ...complete, usage })),
  ])
    assert.throws(
      () => claudeResult(stdout),
      /^Error: Claude Code did not return a valid single-turn usage receipt\.$/,
    )
})
