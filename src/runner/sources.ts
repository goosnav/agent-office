import { createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { check } from '../core/records'
import { hostedModel, isHosted, isPlan } from '../core/source'
import type { Envelope } from '../core/types'
import { cloudInfer, cloudModels } from './cloud'
import { infer, validateModelSelection } from './ollama'
import { planInfer } from './plan'

const api = z.enum(['openai', 'anthropic'])
type Source = z.infer<typeof api>
const listing = z.strictObject({ source: api, key: z.string().min(1).max(1024).optional() })
const test = z.strictObject({
  source: z.enum(['ollama', 'openai', 'anthropic', 'codex', 'claude']),
  model: z.string().min(1).max(180),
  ticket: z
    .string()
    .regex(/^[a-f0-9]{48}$/)
    .optional(),
})
const environment = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' } as const
type Selection = {
  session: string
  source: Source
  key: string
  temporary: boolean
  models: string[]
  tested: Set<string>
}

function current(choice: Selection) {
  return choice.temporary || process.env[environment[choice.source]] === choice.key
}

// The only durable connection data is the service, credential mode, model
// name and an opaque binding. A rotated key cannot take over existing work.
function identifier(source: Source, model: string, key: string, temporary: boolean) {
  const name = `${source}+${temporary ? 'session' : 'env'}/${model}`
  const binding = createHmac('sha256', key).update(`agent-office:v1:${name}`).digest('hex')
  return `${name}@${binding}`
}

export class Sources {
  private pending = new Map<string, Selection>()
  private plans = new Map<string, number>()
  private keys = new Map<string, string>()
  private testing = false
  async list(session: string, input: unknown) {
    const parsed = listing.safeParse(input)
    check(parsed.success, 'Choose a source and a valid API key.')
    const { source, key: pasted } = parsed.data
    const key = pasted ?? process.env[environment[source]]
    check(
      key,
      `${environment[source]} is unavailable to the runner. Use a session key or restart with the variable set.`,
    )
    check(
      /^sk-[!-~]{10,1021}$/.test(key) && (source === 'anthropic') === key.startsWith('sk-ant-'),
      'Check that this is an API key for the selected provider.',
    )
    // Register before discovery so a concurrent disconnect can revoke this request too.
    const ticket = randomBytes(24).toString('hex')
    const choice: Selection = { session, source, key, models: [], temporary: !!pasted, tested: new Set() }
    if (this.pending.size >= 32) this.pending.delete(this.pending.keys().next().value ?? '')
    this.pending.set(ticket, choice)
    try {
      const models = (await cloudModels(source, key, AbortSignal.timeout(12000))).filter(
        (m) => m.length <= 90,
      )
      check(this.pending.get(ticket) === choice && current(choice), 'Connection changed. List models again.')
      check(models.length, 'No supported text models found for this account.')
      choice.models = models
      setTimeout(() => this.pending.delete(ticket), 600000).unref()
      return { ticket, models }
    } catch (error) {
      this.pending.delete(ticket)
      throw error
    }
  }
  async test(session: string, input: unknown) {
    const parsed = test.safeParse(input)
    check(parsed.success, 'Select a model before testing the connection.')
    const { source, model, ticket } = parsed.data
    check(!this.testing, 'A connection test is already running.')
    this.testing = true
    try {
      const signal = AbortSignal.timeout(60000)
      const prompt = 'Return only a JSON object with the single string field status set to "ready".'
      const schema = { status: { type: 'string', enum: ['ready'] } }
      let id = model
      let choice: Selection | undefined
      let result: Awaited<ReturnType<typeof cloudInfer>>
      if (source === 'codex' || source === 'claude') {
        check(!ticket, 'Choose a native CLI login.')
        const tested = await planInfer(source, model, prompt, signal, () => {}, 256, schema)
        id = tested.id
        result = tested.result
      } else if (source === 'ollama') {
        check(!isHosted(model) && !isPlan(model) && !ticket, 'Select an installed local model.')
        result = await infer(model, prompt, signal, () => {}, { fields: schema })
      } else {
        choice = this.pending.get(ticket ?? '')
        check(
          choice && choice.session === session && choice.source === source && choice.models.includes(model),
          'List models again for the selected provider and credential.',
        )
        check(current(choice), 'API key changed. List models again.')
        id = identifier(source, model, choice.key, choice.temporary)
        result = await cloudInfer(source, choice.key, model, prompt, signal, () => {}, 256, schema)
        check(
          this.pending.get(ticket ?? '') === choice && current(choice),
          'Connection changed during the test. Check provider usage and list models again.',
        )
      }
      const { inputTokens, outputTokens } = result
      check(
        inputTokens > 0 &&
          inputTokens <= 8192 &&
          outputTokens > 0 &&
          outputTokens <= 512 &&
          result.output &&
          !result.error,
        'The model did not complete the metered connection test. Check usage with the provider.',
      )
      let ok = false
      try {
        ok = JSON.parse(result.output).status === 'ready'
      } catch {}
      check(ok, 'The model did not return the required result. Choose another model.')
      if (isPlan(id)) {
        const grant = `${session}/${id}`
        const expiry = Date.now() + 600000
        if (this.plans.size >= 32) this.plans.delete(this.plans.keys().next().value ?? '')
        this.plans.set(grant, expiry)
      }
      choice?.tested.add(id)
      return { model: id, inputTokens, outputTokens }
    } finally {
      this.testing = false
    }
  }
  // Prepare before the owner command, publish a session key only after
  // the matching company transaction commits. No key is ever in a command.
  async prepare(session: string, { company, command }: Envelope) {
    const model = command.type === 'create' || command.type === 'bind' ? command.model : undefined
    if (model && isPlan(model)) {
      const grant = `${session}/${model}`
      if (command.type === 'bind' && !command.enabled)
        return () => {
          this.plans.delete(grant)
        }
      check((this.plans.get(grant) ?? 0) > Date.now(), 'Test this CLI and model again before connecting.')
      return
    }
    if (!model || !isHosted(model)) {
      await validateModelSelection(command)
      return
    }
    const link = `${company}/${model}`
    const api = hostedModel(model)
    check(api, 'Unknown source.')
    if (command.type === 'bind' && !command.enabled)
      return () => {
        this.keys.delete(link)
        for (const [ticket, p] of this.pending)
          if (p.session === session && identifier(p.source, api.name, p.key, p.temporary) === model)
            this.pending.delete(ticket)
      }
    const choice = [...this.pending.values()].find((p) => p.session === session && p.tested.has(model))
    check(choice && current(choice), 'Test this model with the selected account first.')
    return () => {
      if (choice.temporary) this.keys.set(link, choice.key)
    }
  }
  forget(company: string) {
    for (const link of this.keys.keys()) if (link.startsWith(`${company}/`)) this.keys.delete(link)
  }
  credentials(company: string, model: string) {
    const api = hostedModel(model)
    if (!api) return
    const key = api.session ? this.keys.get(`${company}/${model}`) : process.env[environment[api.source]]
    check(
      key && identifier(api.source, api.name, key, api.session) === model,
      'Reconnect the same API key in Server Rack or choose a new employee model.',
    )
    return { source: api.source, model: api.name, key }
  }
}
export const sources = new Sources()
