import { z } from 'zod'
import { check, file, readEvidence } from '../core/inventory'
import { checkIn, moodField } from '../core/mood'
import { person } from '../core/team'
import type { Command, Company, Job } from '../core/types'
import { assignee } from '../core/work'
import { writingLimits } from '../core/writing'
import { reviewFields, writingPrompt } from './writing'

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
export async function validateModelSelection(command: Command) {
  const selected =
    command.type === 'create' || (command.type === 'bind' && command.enabled) ? command.model : undefined
  if (selected)
    check(
      (await models()).some((m) => m.model === selected),
      'Install the selected model in Ollama first.',
    )
}

const numberField = { type: 'integer', minimum: 0 }
export const stockFields = {
  available: numberField,
  incoming: numberField,
  target: numberField,
  shortfall: numberField,
  note: { type: 'string' },
  mood: moodField,
}
export async function infer(
  model: string,
  prompt: string,
  signal: AbortSignal,
  beginGeneration: () => void,
  writing?: Job['stage'],
  structure?: Record<string, unknown>,
  drafting = false,
  window?: { context: number; output: number },
) {
  check(
    (await models(signal)).some((m) => m.model === model),
    'This exact model is no longer installed. Rebind in Server Rack.',
  )
  const properties = structure ?? (writing === 'review' ? reviewFields : stockFields)
  const body = {
    model: model.split('@')[0],
    stream: false,
    think: false,
    format:
      !structure && writing === 'prepare'
        ? undefined
        : {
            type: 'object',
            properties,
            required: Object.keys(properties),
            additionalProperties: false,
          },
    options: {
      temperature: 0,
      num_predict: window?.output ?? (writing ? writingLimits.output : 200),
      num_ctx: window?.context ?? (writing ? writingLimits.context : 2048),
    },
    prompt,
  }
  // From this boundary onward even a transport failure can hide real usage.
  signal.throwIfAborted()
  beginGeneration()
  const res = z
    .object({
      done: z.literal(true),
      response: z.string(),
      done_reason: z.string().optional(),
      prompt_eval_count: z.int().nonnegative(),
      eval_count: z.int().nonnegative(),
    })
    .parse(await api('generate', signal, body))
  const receipt = { inputTokens: res.prompt_eval_count, outputTokens: res.eval_count }
  if (res.response.length > 6000 || res.done_reason === 'length')
    return {
      ...receipt,
      error: 'Model output exceeded the turn limit. Shorten the brief or select another model.',
    }
  // A provider refusal is a billed attempt, never an artifact for the editor to approve.
  if (
    drafting &&
    /^\s*(?:(?:sorry|i(?:'m| am) sorry)[,.!]\s*)?i (?:cannot|can['’]t|am unable to) (?:fulfill|comply|assist|provide|help|complete|write|create)\b/i.test(
      res.response,
    )
  )
    return {
      ...receipt,
      error: 'The model declined the writing request. Review the brief and employee profile.',
    }
  return { ...receipt, output: res.response }
}
export function prompt(c: Company, j: Job, at: number, background = '') {
  if (j.kind === 'writing') return writingPrompt(c, j, background)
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
    checkIn,
  ].join('\n')
}
