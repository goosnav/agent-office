import { createPublicKey, verify } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { z } from 'zod'
import { EventPayload, type EventSource, eventSlug } from '../core/events'
import type { Store } from './store'

const companyId = z.uuid().lowercase()
const limit = 16_384
const json = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i
const denied = { status: 403, body: {} }

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  const timeout = setTimeout(() => req.destroy(), 10_000).unref()
  try {
    // Keep the socket open for a 413 response if a chunk crosses the limit.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      if (size > limit) {
        req.resume()
        return
      }
      chunks.push(chunk)
    }
    return Buffer.concat(chunks, size)
  } finally {
    clearTimeout(timeout)
  }
}

export async function receiveEvent(
  req: IncomingMessage,
  store: Pick<Store, 'eventSource' | 'acceptEvent'>,
  now?: number,
): Promise<{ status: number; body: unknown }> {
  if (req.method !== 'POST') return { status: 405, body: {} }
  const path = /^\/api\/events\/([^/]+)\/([^/]+)$/.exec(req.url ?? '')
  if (!path || !companyId.safeParse(path[1]).success || !eventSlug.safeParse(path[2]).success)
    return { status: 404, body: {} }

  // Node's merged headers can silently discard duplicate Host and Content-Type fields.
  const fields = req.headersDistinct
  if (
    req.rawHeaders.length > 256 ||
    fields.origin ||
    fields.authorization ||
    fields['proxy-authorization'] ||
    fields.cookie ||
    Object.keys(fields).some((name) => name.startsWith('sec-fetch-')) ||
    [
      'host',
      'content-type',
      'content-length',
      'transfer-encoding',
      'x-office-timestamp',
      'x-office-signature',
    ].some((name) => (fields[name]?.length ?? 0) > 1)
  )
    return denied
  if (
    fields['content-encoding'] ||
    (fields['transfer-encoding'] && req.headers['transfer-encoding']?.toLowerCase() !== 'chunked') ||
    !json.test(req.headers['content-type'] ?? '')
  )
    return { status: 415, body: {} }
  const timestamp = fields['x-office-timestamp']?.[0] ?? ''
  const fresh = (at: number) => Math.abs(Math.floor(at / 1000) - Number(timestamp)) <= 300
  if (!/^(?:0|[1-9]\d{0,11})$/.test(timestamp) || !fresh(now ?? Date.now())) return denied
  const encoded = fields['x-office-signature']?.[0] ?? ''
  if (encoded.length !== 88) return denied
  const signature = Buffer.from(encoded, 'base64')
  if (signature.length !== 64 || signature.toString('base64') !== encoded) return denied
  if (Number(req.headers['content-length']) > limit) return { status: 413, body: {} }
  let raw: Buffer | undefined
  try {
    raw = await readBody(req)
  } catch {
    return { status: 400, body: {} }
  }
  if (!raw) return { status: 413, body: {} }
  const receivedAt = now ?? Date.now()
  if (req.rawTrailers.length || !fresh(receivedAt)) return denied

  // Resolve permissions after reading the request. No awaits between lookup and durable acceptance.
  const [, company, source] = path
  let config: EventSource | undefined
  try {
    config = store.eventSource(company, source)
    if (!config || config.company !== company || config.source !== source) return denied
    const key = createPublicKey({ key: Buffer.from(config.publicKey, 'base64'), type: 'spki', format: 'der' })
    if (
      key.asymmetricKeyType !== 'ed25519' ||
      key.export({ type: 'spki', format: 'der' }).toString('base64') !== config.publicKey
    )
      return denied
    const prefix = Buffer.from(`agent-office-event-v1\n${req.url}\n${timestamp}\n`)
    if (!verify(null, Buffer.concat([prefix, raw]), key, signature)) return denied
  } catch {
    return denied
  }

  let envelope: unknown
  try {
    envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    return { status: 400, body: {} }
  }
  const payload = EventPayload.safeParse(envelope)
  if (!payload.success) return { status: 400, body: {} }
  try {
    return store.acceptEvent(config, payload.data, receivedAt)
  } catch {
    return { status: 503, body: {} }
  }
}
