import { check } from './inventory'
import type { Company } from './types'

// One answer from the relevant employee on an internal assignment. Nothing
// in this record grants authority or changes staffing, readiness or routing.
const tone = ['positive', 'mixed', 'negative', 'neutral', 'unknown'] as const
const axes = {
  task: tone,
  relationships: tone,
  conflict: ['none', 'task', 'process', 'relationship', 'unknown'],
  approach: ['constructive', 'destructive', 'mixed', 'unknown'],
  impact: tone,
  expression: ['active', 'passive', 'mixed', 'unknown'],
  ability: ['able', 'learning', 'unknown'],
  willingness: ['willing', 'unsure', 'unwilling', 'unknown'],
  team: ['forming', 'storming', 'norming', 'performing', 'adjourning', 'unknown'],
  change: ['awareness', 'desire', 'knowledge', 'ability', 'reinforcement', 'none', 'unknown'],
} as const
type Answer = { -readonly [K in keyof typeof axes]: (typeof axes)[K][number] }
export type Interview = Answer & { body: string }
export const interviewFields = {
  body: { type: 'string' },
  ...Object.fromEntries(
    Object.entries(axes).map(([name, values]) => [name, { type: 'string', enum: values }]),
  ),
}
export function interviewRequest(question: string) {
  return [
    `Your manager asks: ${question}`,
    'Speak only for yourself on this assignment. Answer in body in two plain sentences. State what helped or got in the way.',
    'Use unknown wherever evidence is missing. Separate task and relationship feelings. For a specific disagreement, describe its subject, your behavior and impact. Never invent conflict or judge people.',
    'Self-report your ability and willingness for this task. Team is your impression of this group. Change means which adoption need you see, if any. Return JSON.',
  ].join('\n')
}

export function readInterview(raw: string): Interview {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Expected an interview response.')
  }
  check(
    typeof data?.body === 'string' &&
      data.body.trim() &&
      data.body.length <= 2000 &&
      /\p{L}/u.test(data.body) &&
      !data.body.includes('\0'),
    'The employee did not supply a usable answer.',
  )
  // An absent or unfamiliar category never erases a useful explanation.
  const fields = Object.fromEntries(
    Object.entries(axes).map(([name, options]) => {
      const value = data[name]
      return [
        name,
        typeof value === 'string' && (options as readonly string[]).includes(value) ? value : 'unknown',
      ]
    }),
  ) as Answer
  if (fields.conflict === 'none' || fields.conflict === 'unknown') {
    fields.approach = 'unknown'
    fields.impact = 'unknown'
    fields.expression = 'unknown'
  }
  return { ...fields, body: data.body.trim() }
}

// Task-specific reference points, offered as possibilities, never commands.
export const approaches = {
  telling: {
    name: 'Telling',
    structure: 'High',
    support: 'Low',
    suggestion: 'Clarify the next step, limits and what a good result looks like. Check understanding.',
  },
  selling: {
    name: 'Selling',
    structure: 'High',
    support: 'High',
    suggestion: 'Explain why the task matters, demonstrate the difficult part and invite questions.',
  },
  participating: {
    name: 'Participating',
    structure: 'Low',
    support: 'High',
    suggestion: 'Listen for concerns, discuss options and let the employee shape the plan.',
  },
  delegating: {
    name: 'Delegating',
    structure: 'Low',
    support: 'Low',
    suggestion: 'Agree on the outcome and check it at completion. Leave the method to the employee.',
  },
}
export function leadership({ ability, willingness }: Pick<Answer, 'ability' | 'willingness'>) {
  if (ability === 'unknown' || willingness === 'unknown') return
  if (ability === 'able') return willingness === 'willing' ? approaches.delegating : approaches.participating
  return willingness === 'willing' ? approaches.selling : approaches.telling
}
export const teamGuide = {
  forming: 'Clarify roles and what the group is trying to achieve.',
  storming: 'Surface competing ideas and make room for disagreement.',
  norming: 'Agree on shared expectations for the next handoff.',
  performing: 'Protect the team’s independence and review outcomes.',
  adjourning: 'Close outstanding work and preserve what the group learned.',
  unknown: '',
}
export const changeGuide = {
  awareness: 'Explain what is changing and why.',
  desire: 'Listen to concerns and what would make the change worthwhile.',
  knowledge: 'Offer examples or training for the new method.',
  ability: 'Make room to practice with real feedback.',
  reinforcement: 'Check whether the new way is helping and keep what works.',
  none: '',
  unknown: '',
}
export function interviewBrief(raw: string) {
  const a = readInterview(raw),
    option = leadership(a)
  return [
    a.body.slice(0, 320),
    `Earlier task only. Ability ${a.ability}, willingness ${a.willingness}. Task ${a.task}, relationships ${a.relationships}.`,
    ...(option
      ? [
          `Possible approach, use your judgment: ${option.name} (${option.structure} direction, ${option.support} support).`,
        ]
      : []),
    ...(a.conflict !== 'none' && a.conflict !== 'unknown'
      ? [`Reported ${a.conflict} conflict, ${a.approach}, ${a.impact} impact, ${a.expression}.`]
      : []),
    ...(teamGuide[a.team] ? [`Team impression: ${a.team}.`] : []),
    ...(changeGuide[a.change] ? [`Change need: ${a.change}.`] : []),
  ].join(' ')
}
export function interviews(c: Company, employee?: string) {
  const replies = new Map((c.dispatches ?? []).map((d) => [d.id, d]))
  return c.turns
    .flatMap((t) => {
      if (
        !t.work.startsWith('D-') ||
        !t.response ||
        t.status !== 'verified' ||
        t.interrupted ||
        t.ended === undefined
      )
        return []
      const d = replies.get(t.work)
      if (
        d?.kind !== 'interview' ||
        d.state !== 'complete' ||
        d.employee !== t.employee ||
        (employee && employee !== d.employee)
      )
        return []
      const parent = d.parent ? replies.get(d.parent) : undefined
      if (
        parent?.action !== 'interview' ||
        parent.recipient !== t.employee ||
        parent.work !== d.work ||
        !parent.body
      )
        return []
      const answer = readInterview(t.response)
      if (d.body !== answer.body) return []
      return [
        {
          id: d.id,
          work: d.work,
          employee: t.employee,
          at: t.ended,
          manager: parent.employee,
          question: parent.body,
          answer,
        },
      ]
    })
    .reverse()
}
