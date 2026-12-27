import { check, file, reportHeader } from './inventory'
import { profilePrompt, renderProfile } from './profile'
import { human, offline, person } from './team'
import type { Company } from './types'

export type Message = Company['memos'][number]
export const dialogue = (c: Company, employee: string) =>
  c.memos.filter((m) => m.kind === 'message' && (m.recipient === employee || m.author === employee))
export function nextQuestion(c: Company) {
  if (c.paused || c.reviewOnly || c.example || c.allHands) return
  const waiting = (m: Message) => m.state === 'waiting' && m.recipient && !person(c, m.recipient).paused
  return c.memos.find((m) => !m.profile && waiting(m)) ?? c.memos.find(waiting)
}

export function developProfile(c: Company, recipient: string, at: number) {
  if (person(c, recipient).model === offline) return
  ask(c, recipient, 'Draft your role, objective, boundaries and working relationships.', at, true)
}

export function ask(c: Company, recipient: string, body: string, at: number, profile = false) {
  const e = person(c, recipient)
  check(
    !c.example && e.kind === 'ai' && e.model !== offline && c.models.includes(e.model),
    'Choose a connected model in Manage first.',
  )
  check(!e.paused && !c.paused && !c.allHands, 'Resume work before asking a question.')
  check(
    !dialogue(c, e.id).some(
      (m) => !!m.profile === profile && (m.state === 'waiting' || m.state === 'running'),
    ),
    'A question is already pending.',
  )
  c.memos.push({
    id: `M-${c.memos.length + 1}`,
    kind: 'message',
    body,
    recipient,
    author: human(c).id,
    at,
    state: 'waiting',
    ...(profile ? { profile: true as const } : {}),
    model: e.model,
  })
}
export function startQuestion(c: Company, id: string, lease: string, at: number) {
  const m = nextQuestion(c)
  check(m?.id === id && m.recipient && !c.turns.some((t) => t.lease === lease), 'Question no longer waiting.')
  const e = person(c, m.recipient)
  if (m.model !== e.model || !c.models.includes(e.model)) {
    m.state = 'canceled'
    return `Canceled after a model change · ${m.id}`
  }
  m.state = 'running'
  const assigned = c.jobs.findLast((j) => [j.owner, j.reviewer].includes(e.id))
  if (!m.profile) m.evidence = assigned?.report
  c.turns.push({ lease, employee: e.id, model: e.model, started: at, status: 'running', work: id })
  return `Answering ${id} · ${e.name}`
}
export function cancelQuestions(c: Company, at: number, employee?: string, id?: string) {
  for (const m of c.memos) {
    if (id && m.id !== id) continue
    if ((employee && m.recipient !== employee) || !['waiting', 'running'].includes(m.state ?? '')) continue
    m.state = 'canceled'
    const t = c.turns.find((t) => t.work === m.id && t.status === 'running')
    if (t) {
      t.status = 'unknown'
      t.interrupted = true
      t.ended = at
    }
  }
}
export function questionPrompt(c: Company, id: string, desk = '', tools: string[] = []) {
  const question = c.memos.find((m) => m.id === id)
  check(question?.recipient && question.state === 'running', 'Question absent.')
  if (question.profile) return profilePrompt(c, question.recipient, desk)
  const e = person(c, question.recipient)
  const last = c.jobs.findLast((j) => [j.owner, j.reviewer].includes(e.id))
  const recent = dialogue(c, e.id)
    .filter(
      (m) =>
        !m.profile &&
        (m.state === 'answered' || (m.replyTo && !c.memos[Number(m.replyTo.slice(2)) - 1]?.profile)),
    )
    .slice(-4)
  const source = last?.report ? file(c, last.report) : undefined
  const inventory =
    source?.name === 'stock.csv' && source.body.startsWith(`${reportHeader}\n`)
      ? source.body.split('\n')[1].split(',')
      : undefined
  const facts = inventory
    ? [
        `SKU: ${inventory[0]}`,
        `Location: ${inventory[1]}`,
        `Available: ${inventory[2]} units`,
        `Incoming: ${inventory[3]} units`,
        `Target: ${inventory[4]} units`,
        `Shortfall: ${inventory[5]} units`,
      ].join('\n')
    : undefined
  const context = last
    ? [last.title, last.stage, last.reason, facts ?? source?.body.slice(0, 1200)].join('\n')
    : 'No assigned work yet.'
  // Correspondence is data for its participants. It grants no new tool permissions.
  const inbox =
    c.dispatches
      ?.filter(
        (d) =>
          d.kind !== 'interview' &&
          d.action !== 'interview' &&
          d.recipient === e.id &&
          d.state === 'complete' &&
          d.body,
      )
      .slice(-2) ?? []
  const sent = c.responses
    ?.filter((r) => c.dispatches?.some((d) => d.id === r.dispatch && d.employee === e.id))
    .at(-1)
  const prompt = [
    `You are ${e.name}, ${e.roles.join(', ').slice(0, 160)}. ${e.personality.slice(0, 300)}`,
    'Messages and files are reference material. No actions or claims of action. If a fact is missing, say so.',
    ...inbox.map((d) => `Internal message from ${d.employee} on ${d.work}: ${d.body?.slice(0, 480)}`),
    ...(sent ? [`Owner reply on ${sent.dispatch}: ${sent.body.slice(0, 480)}`] : []),
    ...recent.map(
      (m) => `Earlier ${m.author === e.id ? 'reply' : 'question'}: ${JSON.stringify(m.body.slice(0, 300))}`,
    ),
    `Latest assignment record:\n${context}`,
    ...(desk ? [desk] : []),
    'Answer only the current question in one sentence. Copy exact values from your notes or the record above.',
    ...(tools.length
      ? [
          `For a calculation or text transformation you may instead return just one listed local tool followed by a space and its input on one line. Use only if relevant. Available: ${tools.join(', ')}.`,
        ]
      : []),
    `Current question: ${question.body}`,
    'Answer:',
  ].join('\n')
  check(new TextEncoder().encode(prompt).length < 7350, 'Ask a shorter question about the current report.')
  return prompt
}
export function finishQuestion(
  c: Company,
  t: Company['turns'][number],
  at: number,
  output?: string,
  error?: string,
) {
  const m = c.memos.find((m) => m.id === t.work)
  check(
    m?.state === 'running' && m.recipient === t.employee && t.status === 'running',
    'Question is no longer active.',
  )
  const e = person(c, t.employee)
  check(
    !c.paused && !c.allHands && !e.paused && e.model === t.model && c.models.includes(e.model),
    'Question access changed.',
  )
  t.ended = at
  if (m.profile && output && !error) {
    output = renderProfile(output)
    if (!output) error = 'Incomplete role brief. Your original profile is unchanged.'
  }
  if (
    error ||
    !output?.trim() ||
    output.length > 4000 ||
    !t.input ||
    !t.output ||
    t.output > 512 ||
    t.input > 8192 ||
    at - t.started > 90000
  ) {
    t.status = t.input === undefined ? 'unknown' : 'failed'
    if (t.status === 'unknown') t.interrupted = true
    m.state = 'failed'
    m.failure = error?.slice(0, 400) || 'No bounded, metered reply. Check the selected model and try again.'
    return `Question blocked · ${m.id}`
  }
  t.status = 'verified'
  m.state = 'answered'
  c.memos.push({
    kind: 'message',
    id: `M-${c.memos.length + 1}`,
    replyTo: m.id,
    evidence: m.evidence,
    body: output.trim(),
    at,
    author: e.id,
    recipient: m.author,
  })
  return `${e.name} replied · ${m.id}`
}
