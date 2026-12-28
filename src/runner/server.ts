import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { extname, join, sep } from 'node:path'
import { check } from '../core/records'
import { EnvelopeSchema } from '../core/types'
import { receiveEvent } from './eventReceiver'
import { availableCLI } from './cliSources'
import { models } from './ollama'
import { openLibraryFolder } from './openLibrary'
import { pendingMessage } from './pendingTurn'
import { localNativeAccess } from './nativeAccess'
import { Scheduler } from './scheduler'
import { sources } from './sources'
import { Store } from './store'

const port = Number(process.env.AO_PORT ?? 43851)
const host = `127.0.0.1:${port}`,
  origin = `http://${host}`
const root = realpathSync(process.env.AO_WEB ?? 'dist')
const home = process.env.AO_HOME ?? join(homedir(), '.agent-office')
const token = () => randomBytes(32).toString('hex')
const key = process.env.AO_LAUNCH_KEY ?? token()
const runner = createHash('sha256').update(readFileSync(__filename)).digest('hex')
const challenges = new Map<string, number>(),
  tickets = new Map<string, number>(),
  sessions = new Map<string, number>()
const mime: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.txt': 'text/plain',
  '.ico': 'image/x-icon',
}
let store: Store, scheduler: Scheduler, timer: NodeJS.Timeout
function issue(map: Map<string, number>, lifetime: number) {
  const id = token()
  map.set(id, Date.now() + lifetime)
  return id
}
function valid(map: Map<string, number>, id: string, once = true) {
  const ok = (map.get(id) ?? 0) > Date.now()
  if (once) map.delete(id)
  return ok
}
function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}
async function body(req: IncomingMessage, limit = 32000000) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= limit, 'Request too large.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
function sourceInput(req: IncomingMessage) {
  return body(req, 4096).catch(() => {
    throw Error('Check the source settings.')
  })
}
function control(action: string, res: ServerResponse) {
  if (action === 'stop') scheduler.stopAll()
  if (action === 'quit') {
    clearInterval(timer)
    store.cancelReviews()
    try {
      scheduler.shutdown()
    } finally {
      server.close()
      setTimeout(() => process.exit(), 300).unref()
    }
  }
  json(res, { active: store.all().filter((c) => !c.paused && !c.allHands && !c.reviewOnly).length })
}
async function route(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; worker-src 'self' blob:; connect-src 'self' data: blob:",
  )
  if (req.headers.host !== host || !req.url?.startsWith('/') || req.url.startsWith('//'))
    return json(res, {}, 403)
  const { pathname: path, searchParams: q } = new URL(req.url, origin)
  const bearer = req.headers.authorization ?? ''
  const nonce = q.get('nonce') ?? ''
  const action = q.get('action') ?? ''
  const post = req.method === 'POST'
  if (!path.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, {}, 405)
    const name = path === '/' ? '/index.html' : path
    const type = mime[extname(name)]
    if (!type || !/^\/[\w./-]+$/.test(name) || name.includes('..')) return json(res, {}, 404)
    let target: string
    try {
      target = realpathSync(join(root, name))
    } catch {
      return json(res, {}, 404)
    }
    if (!target.startsWith(root + sep) || !statSync(target).isFile()) return json(res, {}, 404)
    res.writeHead(200, { 'Content-Type': type })
    res.end(req.method === 'GET' ? readFileSync(target) : undefined)
    return
  }
  for (const map of [challenges, tickets, sessions])
    for (const [id, expiry] of map) if (expiry <= Date.now()) map.delete(id)
  if (path === '/api/events' || path.startsWith('/api/events/')) {
    const result = await receiveEvent(req, store)
    return json(res, result.body, result.status)
  }
  if (path === '/api/ready' && req.method === 'GET') {
    const info = { product: 'agent-office', protocol: 2, runner }
    if (!nonce) return json(res, info)
    if (!/^[a-f0-9]{64}$/.test(nonce)) return json(res, {}, 400)
    if (challenges.size >= 1024) return json(res, {}, 429)
    // A fresh server salt makes any old proof useless even if a launcher
    // repeats a nonce after the challenge expires or the runner restarts.
    const salt = token()
    challenges.set(`${nonce}:${salt}`, Date.now() + 60000)
    const challenge = createHmac('sha256', key).update(`ready:${nonce}:${salt}:${runner}`).digest('hex')
    return json(res, { ...info, salt, challenge })
  }
  if (post && (path === '/api/launch' || path === '/api/control') && !req.headers.origin) {
    const launch = path === '/api/launch'
    if (!launch && !['status', 'stop', 'quit'].includes(action)) return json(res, {}, 400)
    const pair = `${nonce}:${q.get('salt') ?? ''}`
    if (!challenges.has(pair)) return json(res, {}, 403)
    const proof = createHmac('sha256', key)
      .update((launch ? 'launch:' : `control:${action}:`) + pair)
      .digest()
    if (
      !/^Bearer [a-f0-9]{64}$/.test(bearer) ||
      !timingSafeEqual(proof, Buffer.from(bearer.slice(7), 'hex')) ||
      !valid(challenges, pair)
    )
      return json(res, {}, 403)
    if (launch) return json(res, { ticket: issue(tickets, 60000) })
    return control(action, res)
  }
  if (!post || req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')
    return json(res, {}, 403)
  if (path === '/api/session') {
    if (!valid(tickets, (await body(req)).ticket))
      return json(res, { error: 'Open Agent Office again from its launcher.' }, 403)
    return json(res, { session: issue(sessions, 86400000) })
  }
  if (!bearer.startsWith('Bearer ') || !valid(sessions, bearer.slice(7), false))
    return json(res, { error: 'Open the launcher to reconnect.' }, 403)
  switch (path) {
    case '/api/stop':
    case '/api/quit':
      return control(path.slice(5), res)
    case '/api/source-missing': {
      const c = store.get(q.get('company') ?? '')
      return json(
        res,
        c.models.filter((m) => {
          try {
            sources.credentials(c.id, m)
            return false
          } catch {
            return true
          }
        }),
      )
    }
    case '/api/source-status': {
      const { source } = await body(req, 1024)
      check(source === 'codex' || source === 'claude', 'Select Codex or Claude Code.')
      return json(res, await availableCLI(source))
    }
    case '/api/source-models':
      return json(res, await sources.list(bearer.slice(7), await sourceInput(req)))
    case '/api/source-test':
      return json(res, await sources.test(bearer.slice(7), await sourceInput(req)))
    case '/api/models':
      return json(res, await models())
    case '/api/issues':
      return json(res, store.issues())
    case '/api/git-review':
      return json(res, await store.pushReview(await body(req, 4096)))
    case '/api/catalog': {
      const input = await body(req)
      return json(res, store.catalog(q.get('company') ?? '', input?.root, input?.parts))
    }
    case '/api/add-tool': {
      const input = await body(req, 512)
      check(
        typeof input?.artifact === 'string' &&
          typeof input.digest === 'string' &&
          Object.keys(input).length === 2,
        'Choose a reviewed assignment file.',
      )
      store.addTool(q.get('company') ?? '', input.artifact, input.digest)
      return json(res, null)
    }
    case '/api/approval-info':
      return json(res, scheduler.approvals.info(q.get('company') ?? ''))
    case '/api/approval-preview':
      return json(res, scheduler.approvals.preview(q.get('company') ?? '', await body(req, 32000)))
    case '/api/approval-request':
      return json(res, scheduler.approvals.submit(q.get('company') ?? '', await body(req, 32000)))
    case '/api/approval-decide':
      scheduler.approvals.decide(q.get('company') ?? '', await body(req, 1024))
      scheduler.fence()
      return json(res, null)
    case '/api/portable':
      return json(res, store.portable(q.get('company') ?? '', Number(q.get('revision'))))
    case '/api/open-library':
      await openLibraryFolder(store, q.get('company') ?? '', await body(req, 16384))
      return json(res, null)
    case '/api/metrics':
      return json(res, store.metrics(q.get('company') ?? ''))
    case '/api/workspace': {
      const company = q.get('company') ?? ''
      return json(res, {
        ...store.workspace(company),
        ...(store.machineAccess(company) && { machineAccess: true }),
      })
    }
    case '/api/delete': {
      const { company, expected } = await body(req, 1024)
      check(typeof company === 'string' && Number.isSafeInteger(expected), 'Choose a company to delete.')
      check(
        !scheduler.isBusy(company),
        'The company is paused. Wait for the active turn to stop and try again.',
      )
      const message = store.remove(company, expected)
      sources.forget(company)
      return json(res, message)
    }
    case '/api/reply-draft': {
      const { company, message } = await body(req, 1024)
      check(typeof company === 'string' && typeof message === 'string', 'Choose a message.')
      return json(res, scheduler.draft(company, message))
    }
    case '/api/list':
      return json(res, store.list())
    case '/api/snapshot': {
      const c = store.get(q.get('company') ?? '')
      scheduler.visit(c.id)
      const saved = Number(q.get('revision') ?? -1) === c.revision ? null : c
      if (q.get('status') === '1' && store.pendingResult(c.id))
        return json(res, { saved, pendingSave: pendingMessage })
      return json(res, saved)
    }
    case '/api/command': {
      const parsed = EnvelopeSchema.safeParse(await body(req))
      check(parsed.success, 'Invalid command. Check required fields, file size and values.')
      const replay = store.replay(parsed.data)
      if (replay) return json(res, replay)
      const publish = await sources.prepare(bearer.slice(7), parsed.data)
      const result = store.apply(parsed.data)
      if (!result.replay) publish?.()
      const cmd = parsed.data.command
      scheduler.visit(result.snapshot.id, (cmd.type === 'create' || cmd.type === 'hire') && !!cmd.develop)
      scheduler.fence()
      if ((cmd.type === 'ask' || cmd.type === 'task') && !result.replay)
        void scheduler.tick().catch(() => console.error('Could not start the reply. Check local storage.'))
      return json(res, result)
    }
    default:
      return json(res, {}, 404)
  }
}
const server = createServer((req, res) => {
  route(req, res).catch((err) => {
    const message =
      err instanceof Error && !('code' in err)
        ? err.message
        : 'Local operation failed. Check disk space and the runner.'
    json(res, { error: message.slice(0, 500) }, 400)
  })
})
server.on('close', () => store?.close())
server.listen(port, '127.0.0.1', () => {
  store = new Store(join(home, 'companies'), localNativeAccess(home))
  scheduler = new Scheduler(store)
  timer = setInterval(
    () =>
      scheduler
        .tick()
        .catch(() => console.error('Could not checkpoint the current job. Check local storage.')),
    350,
  )
  if (!process.env.AO_LAUNCH_KEY)
    console.log('Open within one minute', `${origin}/#ticket=${issue(tickets, 60000)}`)
})
