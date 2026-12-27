import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { codexRoute, qualifyCodex } from '../src/runner/codex'

test('Codex cannot receive a live job, remote endpoint or unbound server', async () => {
  assert.equal(codexRoute.enabled, false)
  assert.match(codexRoute.reason, /output token/i)
  const controller = new AbortController()
  await assert.rejects(qualifyCodex(createServer(), controller.signal), /loopback/)
  controller.abort()
  await assert.rejects(qualifyCodex(createServer(), controller.signal), { name: 'AbortError' })
})

const cli = { skip: process.env.AO_CODEX_FIXTURE !== '1', timeout: 45_000 }
test('pinned CLI rejects candidate hard controls under strict startup validation', cli, (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'office-codex-config-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const bin = dirname(process.execPath)
  for (const setting of [
    'max_output_tokens=200',
    'model_max_output_tokens=200',
    'max_turns=1',
    'tools.allowlist=[]',
    'model_providers.openai.request_max_retries=0',
    'model_providers.openai.stream_max_retries=0',
  ]) {
    writeFileSync(join(cwd, 'config.toml'), setting)
    const result = spawnSync(
      join(bin, 'codex'),
      ['app-server', '--strict-config', '--print-startup-config'],
      {
        env: { PATH: `${bin}:/usr/bin:/bin`, HOME: cwd, CODEX_HOME: cwd },
        shell: false,
        cwd,
        timeout: 4000,
        maxBuffer: 8192,
        encoding: 'utf8',
      },
    )
    assert.equal(result.status, 1, setting)
    assert.match(
      result.stdout + result.stderr,
      setting.startsWith('model_providers.') ? /reserved built-in provider/ : /unknown configuration/,
      setting,
    )
  }
})

function reply(res: ServerResponse, seq: number) {
  const incoming = seq === 3 ? 8 : 3
  const text = JSON.stringify({
    available: 23,
    incoming,
    target: 31,
    shortfall: 8 - incoming,
    note: 'Confirm the receiving slip before release.',
  })
  const item = {
    id: `msg_${seq}`,
    type: 'message',
    role: 'assistant',
    phase: 'final_answer',
    content: [{ type: 'output_text', text }],
    status: 'completed',
  }
  const usage = {
    input_tokens: 101,
    input_tokens_details: { cached_tokens: 9 },
    output_tokens: 36,
    output_tokens_details: { reasoning_tokens: 7 },
    total_tokens: 137,
  }
  const id = `resp_${seq}`
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const e of [
    { type: 'response.created', response: { id } },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, status: 'in_progress', content: [] },
    },
    { type: 'response.output_item.done', output_index: 0, item },
    {
      type: 'response.completed',
      response: { id, status: 'completed', model: 'office-synthetic', output: [item], usage },
    },
  ])
    res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  res.end()
}

test(
  'real Codex stdio, separate native IDs, resume, exact event metering, interrupted fourth turn',
  cli,
  async (t) => {
    const stop = new AbortController()
    const evidence: {
      schema: boolean
      capped: boolean
      credential: boolean
      tools: string[]
      stock: boolean
    }[] = []
    let disconnected = false
    const fixture = createServer(async (req, res) => {
      if (req.url !== '/v1/responses' || req.method !== 'POST' || evidence.length >= 4)
        return res.writeHead(403).end()
      let raw = ''
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 65536) return res.writeHead(413).end()
      }
      const body = JSON.parse(raw)
      evidence.push({
        schema:
          body.text?.format?.type === 'json_schema' && body.text.format.schema.additionalProperties === false,
        capped: 'max_output_tokens' in body,
        credential: Boolean(req.headers.authorization || req.headers.cookie),
        tools: body.tools.map((tool: { name?: string; type: string }) => tool.name ?? tool.type),
        stock: JSON.stringify(body.input.at(-1)).includes(evidence.length < 2 ? 'incoming 3' : 'incoming 8'),
      })
      if (evidence.length === 4) {
        res.on('close', () => {
          disconnected = true
        })
        stop.abort()
        return
      }
      reply(res, evidence.length)
    })
    t.after(() => {
      fixture.closeAllConnections()
      fixture.close()
    })
    await new Promise<void>((resolve) => fixture.listen(0, '127.0.0.1', resolve))
    const receipts = await qualifyCodex(fixture, stop.signal)
    assert.deepEqual(
      evidence,
      Array(4).fill({
        schema: true,
        capped: false,
        credential: false,
        tools: ['request_user_input'],
        stock: true,
      }),
    )
    assert.deepEqual(
      receipts.map((r) => r.actor),
      ['prepare', 'review', 'prepare', 'review'],
    )
    assert.notEqual(receipts[0].threadId, receipts[1].threadId)
    assert.equal(receipts[0].threadId, receipts[2].threadId)
    assert.equal(receipts[1].threadId, receipts[3].threadId)
    assert.equal(new Set(receipts.map((r) => r.turnId)).size, 4)
    assert.deepEqual(
      receipts.map((r) => r.shortfall),
      [5, 5, 0, undefined],
    )
    for (const receipt of receipts.slice(0, 3)) {
      assert.equal(receipt.status, 'completed')
      assert.deepEqual(receipt.usage, {
        inputTokens: 101,
        outputTokens: 36,
        cachedInputTokens: 9,
        reasoningOutputTokens: 7,
        cacheWriteInputTokens: 0,
        totalTokens: 137,
      })
    }
    assert.equal(receipts[3].status, 'interrupted')
    assert.equal(receipts[3].usage, undefined)
    assert.ok(disconnected)
  },
)
