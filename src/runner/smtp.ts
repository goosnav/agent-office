import { createHash, createHmac, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { createTransport } from 'nodemailer'
import { z } from 'zod'
import { check } from '../core/inventory'

const address = z
  .email()
  .max(254)
  .refine((value) => {
    const [local, domain] = value.split('@')
    return local.length <= 64 && z.hostname().safeParse(domain).success
  })
const singleLine = (s: string) => s.isWellFormed() && !!s.trim() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s)
export const SMTPInput = z.strictObject({
  to: address,
  subject: z
    .string()
    .min(1)
    .max(180)
    .refine(singleLine)
    .transform((s) => s.trim()),
  body: z
    .string()
    .min(1)
    .max(4000)
    .refine((s) => s.isWellFormed() && !!s.trim() && !/\p{Cc}/u.test(s.replace(/\r\n|[\n\t]/g, ''))),
})
type Mail = z.infer<typeof SMTPInput> & { from: string }
type Approval = {
  company: string
  session: string
  binding: string
  expires: number
  mail: Mail
}

function account(company: string) {
  const {
    AO_SMTP_COMPANY: owner,
    AO_SMTP_HOST: host,
    AO_SMTP_PORT: port,
    AO_SMTP_USER: user,
    AO_SMTP_PASS: pass,
    AO_SMTP_FROM: from,
  } = process.env
  if (
    company !== owner ||
    !z.guid().safeParse(company).success ||
    !host ||
    (!isIP(host) && !z.hostname().safeParse(host).success) ||
    (port !== '465' && port !== '587') ||
    !user ||
    !singleLine(user) ||
    !pass ||
    !singleLine(pass) ||
    !from ||
    !address.safeParse(from).success
  )
    return null
  // A durable rule may follow a password rotation. A pending attempt may not.
  const login = createHash('sha256').update(user).digest('hex')
  const service = `${host}:${port} / ${login}`
  const binding = createHmac('sha256', pass)
    .update(JSON.stringify([company, service, from]))
    .digest('hex')
  return { host, port: Number(port), user, pass, from, service, binding }
}

const invalid = 'This email approval is unavailable or expired. Review the message again.'
export class SMTP {
  #pending = new Map<string, Approval>()

  status(companyId: string) {
    const config = account(companyId)
    return config && { from: config.from, service: config.service }
  }

  prepare(companyId: string, session: string, input: unknown) {
    const config = account(companyId)
    check(config && session, 'Email delivery is not configured for this company.')
    const parsed = SMTPInput.safeParse(input)
    check(parsed.success, 'Enter one email address, a single-line subject and a plain text message.')
    const now = Date.now()
    for (const [id, item] of this.#pending) if (item.expires <= now) this.#pending.delete(id)
    check(this.#pending.size < 64, 'Too many pending messages. Wait for earlier approvals to expire.')
    const token = randomBytes(32).toString('hex')
    const mail = { from: config.from, ...parsed.data }
    this.#pending.set(token, {
      company: companyId,
      session,
      binding: config.binding,
      expires: now + 300_000,
      mail,
    })
    return { token, service: config.service, ...mail }
  }

  async send(companyId: string, session: string, token: string, beforeAttempt?: (mail: Mail) => void) {
    const item = this.#pending.get(token)
    this.#pending.delete(token)
    const config = account(companyId)
    check(
      item &&
        config &&
        item.company === companyId &&
        item.session === session &&
        item.expires > Date.now() &&
        item.binding === config.binding,
      invalid,
    )
    // Consume before any callback or I/O. The audit hook receives a copy and
    // must succeed before the transport can make even its first connection.
    const { from, to, subject, body } = item.mail
    if (beforeAttempt) await beforeAttempt({ from, to, subject, body })
    try {
      const transporter = createTransport({
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        requireTLS: true,
        tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
        auth: { user: config.user, pass: config.pass },
        forceAuth: true,
        pool: false,
        logger: false,
        debug: false,
        disableFileAccess: true,
        disableUrlAccess: true,
        connectionTimeout: 6000,
        greetingTimeout: 5000,
        socketTimeout: 7000,
      })
      const result = await transporter.sendMail({
        from,
        to,
        subject,
        text: body,
        encoding: 'base64',
        envelope: { from, to: [to] },
        signal: AbortSignal.timeout(12000),
      })
      check(result.accepted.length === 1 && result.rejected.length === 0, 'Not accepted.')
    } catch {
      // A lost reply can follow successful DATA. Do not retry or expose server text.
      throw Error('Email delivery unconfirmed. Check the sending account before approving another attempt.')
    }
  }
}
