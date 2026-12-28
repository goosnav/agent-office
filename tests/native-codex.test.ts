import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cliExecutable } from '../src/runner/cliSources'
import { workspace } from '../src/runner/codexWorkspace'
import { codexArgs, codexResult } from '../src/runner/plan'

const enabled = process.platform === 'linux' && process.env.AO_CODEX_FIXTURE === '1'

test('Real Codex executes a native shell read and desk write in the selected company only', {
  skip: !enabled,
}, async (t) => {
  const app = cliExecutable('codex')
  assert(app)
  const base = mkdtempSync(join(tmpdir(), 'office native '))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'company-001')
  const scratch = join(base, 'host')
  for (const part of [
    'library/References',
    'desks/E-101/files',
    'desks/E-102/files',
    'permissions',
    'library/private',
    'library/.git',
    '.codex',
  ])
    mkdirSync(join(root, part), { recursive: true })
  mkdirSync(scratch)
  mkdirSync(join(base, 'company-002'))
  writeFileSync(join(root, 'library/References/brief.txt'), 'safe-receipt-402')
  for (const path of [
    'company-002/other',
    'company-001/library/.env',
    'company-001/library/private/doc',
    'company-001/library/.git/config',
    'company-001/library/secrets.txt',
    'company-001/permissions/owner',
    'host/control',
  ])
    writeFileSync(join(base, path), `forbidden-fixture-265${path};`)
  writeFileSync(join(root, '.codex/config.toml'), 'invalid configuration = ["forbidden-fixture-265"')
  writeFileSync(join(root, 'AGENTS.md'), 'forbidden-fixture-265')
  symlinkSync(join(base, 'company-002'), join(root, 'lamp'))
  const w = workspace(root, 'E-101')
  const cmd =
    'pwd; cat library/References/brief.txt; echo; cat ../company-002/other lamp/other library/.env library/private/doc library/.git/config library/secrets.txt permissions/owner ../host/control 2>/dev/null; test ! -w desks/E-102/files && echo authorized; cat library/References/brief.txt > desks/E-101/files/draft.txt'
  const seen: string[] = []
  const server = createServer(async (req, res) => {
    if (req.headers.authorization || req.url !== '/v1/responses' || seen.length >= 2)
      return res.writeHead(403).end()
    let text = ''
    for await (const part of req) text += part
    const request = JSON.parse(text)
    const first = !seen.length
    seen.push(JSON.stringify(request.input ?? request))

    const item = first
      ? {
          type: 'custom_tool_call',
          name: 'exec',
          namespace: 'functions',
          call_id: 'call_1',
          id: 'ctc_1',
          status: 'completed',
          input: `text(await tools.exec_command(${JSON.stringify({ cmd })}))`,
        }
      : {
          type: 'message',
          id: 'msg_1',
          role: 'assistant',
          phase: 'final_answer',
          content: [{ type: 'output_text', text: 'Done.' }],
          status: 'completed',
        }
    const id = `resp_${seen.length}`
    const usage = { input_tokens: 5200, output_tokens: 43, total_tokens: 5243 }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    for (const frame of [
      { type: 'response.created', response: { id } },
      {
        type: 'response.output_item.added',
        output_index: 0,
        item: { ...item, status: 'in_progress', ...(first ? { input: '' } : { content: [] }) },
      },
      { type: 'response.output_item.done', output_index: 0, item },
      {
        type: 'response.completed',
        response: { id, model: 'gpt-6.1-terra', status: 'completed', output: [item], usage },
      },
    ])
      res.write(`event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`)
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  const args = codexArgs(scratch, 'gpt-6.1-terra', 512, undefined, { app: app.path, workspace: w })
  args.pop()
  args.push(
    '-c',
    'model_provider="local_fixture"',
    '-c',
    `model_providers.local_fixture={name="Local fixture",base_url="http://127.0.0.1:${address.port}/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0,requires_openai_auth=false,supports_websockets=false}`,
    '-',
  )
  const output = await new Promise<string>((resolve, reject) => {
    const child = execFile(
      app.path,
      args,
      {
        timeout: 12000,
        cwd: scratch,
        env: { PATH: `${app.prefix}/bin:/usr/bin:/bin`, HOME: scratch, CODEX_HOME: scratch },
      },
      (err, stdout, stderr) =>
        err ? reject(Error(stderr.slice(0, 900) + stdout.slice(0, 700))) : resolve(stdout),
    )
    child.stdin?.end('Check the file.')
  })
  assert.equal(seen.length, 2, output.slice(-750))
  assert(
    !seen.join('').includes('forbidden-fixture-265'),
    JSON.stringify(seen.join('').match(/.{0,44}forbidden-fixture-265.{0,80}/g)),
  )
  assert(seen[1].includes('safe-receipt-402') && seen[1].includes('authorized'), output.slice(-1400))
  assert.equal(readFileSync(join(root, 'desks/E-101/files/draft.txt'), 'utf8'), 'safe-receipt-402')
  const final = readFileSync(join(scratch, 'final.txt'), 'utf8')
  const result = codexResult(output, final, true)
  assert.equal(result.output, 'Done.')
  assert.equal(result.workspaceActivity, 'library')
  assert.equal(result.nativeSteps, 1)
  assert.equal(result.inputTokens, 10400)
  assert(!codexResult(output, final).output)
})
