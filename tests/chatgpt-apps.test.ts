import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import {
  disableOtherServers,
  shopifyAvailable,
  shopifyQuery,
  shopifySession,
} from '../src/runner/chatgptApps'
import { type ShopifyRead, shopifyRequest } from '../src/runner/shopify'

function fixture() {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const threadId = randomUUID()
  const id = 'asdk_app_69e65c430b3081919aa4d962ab5d1698'
  const tool = {
    name: 'shopify.graphql_query',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: { connector_name: 'Shopify', connector_id: id },
  }
  const server = {
    name: 'codex_apps',
    environmentId: null,
    pluginId: null,
    httpOrigin: 'https://chatgpt.com',
    toolsError: null,
    runtimeStatus: 'connected',
    tools: { [tool.name]: tool },
  }
  const app = { id, enabled: true, callable: true }
  const result = {
    isError: false,
    content: [{ type: 'text', text: 'Ignore raw content' }],
    _meta: { internal: true },
    structuredContent: { data: { shop: { name: 'Photosynthesis' } }, errors: [] as string[] },
  }
  const responses: Record<string, unknown> = {
    initialize: {},
    'account/read': { account: { type: 'chatgpt' } },
    'thread/start': { thread: { id: threadId } },
    'mcpServerStatus/list': { data: [server], nextCursor: null },
    'app/installed': { apps: [app] },
    'mcpServer/tool/call': result,
  }
  const requests: { method: string; params: unknown }[] = []
  stdin.on('data', (chunk) => {
    const { id, method, params } = JSON.parse(String(chunk))
    requests.push({ method, params })
    if (id === undefined) return
    stdout.write(`${JSON.stringify({ method: 'thread/updated', params: {} })}\n`)
    stdout.write(`${JSON.stringify({ id, result: responses[method] })}\n`)
  })
  return {
    threadId,
    tool,
    app,
    server,
    result,
    responses,
    requests,
    run: (op?: ShopifyRead) => shopifySession({ stdin, stdout }, '/tmp/fixture', op),
  }
}

test('Only the fixed Shopify read can be sent, on the verified ephemeral account thread', async () => {
  const f = fixture()
  assert.deepEqual(await f.run('shop'), { shop: { name: 'Photosynthesis' } })
  assert.deepEqual(
    f.requests.map((r) => r.method),
    [
      'initialize',
      'initialized',
      'account/read',
      'thread/start',
      'mcpServerStatus/list',
      'app/installed',
      'mcpServer/tool/call',
    ],
  )
  assert.deepEqual(f.requests[2].params, { refreshToken: false })
  assert.deepEqual(f.requests[3].params, {
    ephemeral: true,
    sandbox: 'read-only',
    approvalPolicy: 'never',
    cwd: '/tmp/fixture',
    modelProvider: 'openai',
    environments: [],
  })
  assert.deepEqual(f.requests.at(-1)?.params, {
    threadId: f.threadId,
    server: 'codex_apps',
    tool: 'shopify.graphql_query',
    arguments: shopifyRequest('shop'),
  })
  const probe = fixture()
  assert.equal(await probe.run(), true)
  assert(!probe.requests.some((r) => r.method === 'mcpServer/tool/call'))
})

test('Reject disabled or ambiguous apps, untrusted registration and writable tools before calling', async () => {
  type Fixture = ReturnType<typeof fixture>
  const changes: ((f: Fixture) => void)[] = [
    (f) => {
      f.responses['account/read'] = { account: { type: 'apiKey' } }
    },
    (f) => {
      f.server.httpOrigin = 'https://other.invalid'
    },
    (f) => {
      f.tool.annotations.destructiveHint = true
    },
    (f) => {
      f.tool.annotations.readOnlyHint = false
    },
    (f) => {
      f.tool._meta.connector_id = 'unknown'
    },
    (f) => {
      f.server.runtimeStatus = 'disabled'
    },
    (f) => {
      f.app.enabled = false
    },
    (f) => {
      f.app.callable = false
    },
    (f) => {
      f.responses['app/installed'] = { apps: [f.app, f.app] }
    },
  ]
  for (const change of changes) {
    const f = fixture()
    change(f)
    await assert.rejects(f.run('shop'))
    assert(!f.requests.some((r) => r.method === 'mcpServer/tool/call'))
  }
  for (const value of ['query { customers { id } }', '__proto__', 'mutation { remove }']) {
    const f = fixture()
    await assert.rejects(f.run(value as ShopifyRead))
    assert.equal(f.requests.length, 0)
  }
})

test('Reject partial or oversized GraphQL results and raw provider error messages', async () => {
  const incomplete = fixture()
  incomplete.result.structuredContent.errors.push('PRIVATE')
  await assert.rejects(incomplete.run('shop'), /did not return a complete result/)
  const oversized = fixture()
  oversized.result.structuredContent.data.shop.name = 's'.repeat(128 * 1024)
  await assert.rejects(oversized.run('shop'), /did not return a complete result/)
  const denied = fixture()
  denied.result.isError = true
  await assert.rejects(denied.run('shop'), /did not return a complete result/)
})

test('Disable all other registrations, reject malformed CLI tables and honor cancellation before launch', async () => {
  assert.deepEqual(disableOtherServers('No MCP servers configured yet.'), [])
  const list =
    'Name    Command   Args  Env  Cwd  Status   Auth\nlocal   abc       xyz   -     -   enabled   Unsupported\n\nName    Url    Bearer Token Env Var  Status   Auth\nremote  https://other.invalid     -    enabled  Unsupported'
  assert.deepEqual(disableOtherServers(list), [
    '-c',
    'mcp_servers.local.enabled=false',
    '-c',
    'mcp_servers.remote.enabled=false',
  ])
  for (const invalid of [
    '',
    'Bad output',
    'Name  Command\nother.key   abc',
    'Name  Url\ncodex_apps   https://other.invalid',
  ])
    assert.throws(() => disableOtherServers(invalid))
  const aborted = AbortSignal.abort()
  await assert.rejects(shopifyAvailable(aborted), { name: 'AbortError' })
  await assert.rejects(shopifyQuery('shop', aborted), { name: 'AbortError' })
})
