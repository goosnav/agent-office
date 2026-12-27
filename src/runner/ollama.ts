import { z } from 'zod'
import { check, file, readEvidence } from '../core/inventory'
import { person } from '../core/team'
import type { Company, Job } from '../core/types'
import { assignee } from '../core/work'

const endpoint = 'http://127.0.0.1:11434/api/'
async function api(path: string, signal: AbortSignal, body?: unknown) {
  const res = await fetch(endpoint + path, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal,
  })
  check(res.ok, 'Local Ollama unavailable. Start Ollama and check the installed model.')
  return res.json()
}
export async function models(signal = AbortSignal.timeout(3000)) {
  const result = z
    .object({
      models: z.array(
        z.object({
          name: z.string(),
          digest: z.string(),
          remote_host: z.string().optional(),
          size: z.number(),
        }),
      ),
    })
    .parse(await api('tags', signal))
  return result.models
    .filter((m) => !m.remote_host && !/cloud/i.test(m.name) && m.size > 10000000)
    .map((m) => ({ model: `${m.name}@${m.digest}`, bytes: m.size }))
}
const numberField = { type: 'integer', minimum: 0 }
const fields = {
  available: numberField,
  incoming: numberField,
  target: numberField,
  shortfall: numberField,
  note: { type: 'string' },
}
export async function infer(model: string, prompt: string, signal: AbortSignal) {
  check(
    (await models(signal)).some((m) => m.model === model),
    'This exact model is no longer installed. Rebind in Server Rack.',
  )
  const body = {
    model: model.split('@')[0],
    stream: false,
    format: {
      type: 'object',
      properties: fields,
      required: Object.keys(fields),
      additionalProperties: false,
    },
    options: { temperature: 0, num_predict: 200, num_ctx: 2048 },
    prompt,
  }
  const res = z
    .object({
      done: z.literal(true),
      response: z.string().max(6000),
      prompt_eval_count: z.int().nonnegative(),
      eval_count: z.int().nonnegative(),
    })
    .parse(await api('generate', signal, body))
  return { inputTokens: res.prompt_eval_count, outputTokens: res.eval_count, output: res.response }
}
export function prompt(c: Company, j: Job, at: number) {
  const e = person(c, assignee(j))
  const f = readEvidence(c, j, at)
  return [
    `You are ${e.name}, ${e.roles.join(', ')}. ${e.personality.slice(0, 300)}`,
    e.charter.slice(0, 300),
    'Read this inventory observation. No orders or other actions are permitted.',
    'Available = ' +
      f.stock +
      '. Incoming (distinct orders) = ' +
      f.incoming +
      '. Target = ' +
      f.target +
      '.',
    `Stock calculator: max(0, target - available - incoming) gives shortfall = ${f.shortage}.`,
    j.report
      ? `Check this CSV against the observation and explain the exception: ${file(c, j.report).body}`
      : 'Prepare the figures and recommend the next check.',
    'Return JSON with available, incoming, target, shortfall and note. In note suggest one concrete follow-up check for a warehouse worker. Do not speculate or repeat numbers. No external actions.',
  ].join('\n')
}
