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
      /^Error: Claude Code did not return a valid usage receipt for the requested permissions\.$/,
    )
})

test('native Claude permits only sandboxed Bash in a read-only company', () => {
  const w = {
    root: '/data/work area/company-001',
    employee: 'E-101',
    denyRead: ['/', '/data/work area/company-001/permissions'],
  }
  const args = claudeArgs('default', undefined, w)
  const option = (flag: string) => args[args.indexOf(flag) + 1]
  assert.equal(option('--permission-mode'), 'dontAsk')
  assert.equal(option('--permission-prompts'), 'none')
  assert.equal(option('--setting-sources'), '')
  assert.equal(option('--tools'), 'Bash')
  assert.equal(option('--output-format'), 'stream-json')
  assert(
    args.includes('--safe-mode') && args.includes('--restricted') && args.includes('--strict-mcp-config'),
  )
  assert(!args.includes('--dangerously-skip-permissions'))
  assert(option('--system-prompt').includes(`cd '${w.root}'`))
  const { disableAllHooks, sandbox } = JSON.parse(option('--settings'))
  assert(disableAllHooks && sandbox.enabled && sandbox.failIfUnavailable)
  assert.equal(sandbox.allowUnsandboxedCommands, false)
  assert.deepEqual(sandbox.network, { strictAllowlist: true, allowedDomains: [] })
  assert.deepEqual(sandbox.filesystem.denyRead, w.denyRead)
  assert(sandbox.filesystem.allowRead.includes(w.root))
  assert.equal(sandbox.filesystem.allowWrite, undefined)
})

test('native Claude requires matching Bash receipts, a final text event and measured usage', () => {
  const init = {
    type: 'system',
    subtype: 'init',
    permissionMode: 'dontAsk',
    tools: ['Bash'],
    mcp_servers: [],
  }
  const tool = { type: 'tool_use', name: 'Bash', id: 'one', input: { command: 'cat library/brief.md' } }
  const assistant = (block: object) => ({ type: 'assistant', message: { content: [block] } })
  const done = {
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: 'one', is_error: false }] },
  }
  const answer = assistant({ type: 'text', text: complete.result })
  const finish = { ...complete, num_turns: 2 }
  const run = (events: object[]) => claudeResult(events.map((e) => JSON.stringify(e)).join('\n'), 6000, true)
  const ok = [init, assistant(tool), done, answer, finish]
  assert.deepEqual(run(ok), {
    inputTokens: 60,
    outputTokens: 12,
    output: complete.result,
    nativeSteps: 1,
    workspaceActivity: 'library',
  })
  assert.equal(run([init, answer, complete]).nativeSteps, 0)
  for (const events of [
    [{ ...init, apiKeySource: 'ANTHROPIC_API_KEY' }, ...ok.slice(1)],
    [{ ...init, tools: ['Read'] }, ...ok.slice(1)],
    [{ ...init, permissionMode: 'bypassPermissions' }, ...ok.slice(1)],
    [init, assistant({ ...tool, name: 'WebFetch' }), done, answer, finish],
    [init, assistant(tool), answer, finish],
    [init, assistant(tool), done, finish],
    [init, answer, finish],
    [init, done, answer, finish],
    [...ok.slice(0, -1), { ...finish, num_turns: 9 }],
  ]) {
    const result = run(events)
    assert(result.error && !result.output)
    assert.equal(result.inputTokens, 60)
    assert.equal(result.outputTokens, 12)
  }
})
