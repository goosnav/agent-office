import type { Recommendations } from './modelRecommendations'

// Keep the Ollama name@digest format intact. The plus sign reserves a
// separate namespace for hosted connections and avoids name collisions.
export function hostedModel(value: string) {
  const match = /^(openai|anthropic)\+(env|session)\/([a-zA-Z0-9_.:-]{1,90})@[0-9a-f]{64}$/.exec(value)
  if (!match) return
  return {
    source: match[1] as 'openai' | 'anthropic',
    session: match[2] === 'session',
    name: match[3],
  }
}
export const isHosted = (value: string) => !!hostedModel(value)

export type PlanSource = 'codex' | 'claude'
export function planModel(value: string) {
  const match = /^(codex|claude)\+plan\/([a-zA-Z0-9][a-zA-Z0-9_.-]{0,89})@[0-9a-f]{64}$/.exec(value)
  if (match) return { source: match[1] as PlanSource, name: match[2] }
}
export const isPlan = (value: string) => !!planModel(value)
export const callType = (value: string) =>
  isPlan(value) ? 'CLI plan' : isHosted(value) ? 'billed API' : 'local'

export type CLIStatus = {
  installed: boolean
  signedIn: boolean | null
  plan?: boolean
  version?: string
  detail: string
  models?: string[]
  catalog?: 'cache' | 'bundled' | 'cli'
  recommendations?: Recommendations
}
