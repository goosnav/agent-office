import { isHosted } from './source'
import { bytes } from './context'
import { privateContent } from './portable'
import { check } from './records'
import type { Company } from './types'

export const planGuide =
  'For longer work or a pivot, checkpoint with one line @tools/plan findings, remaining steps and reason (512 bytes). This replaces your working notes. Keep the original goal and permissions.'

// A plan is one observation for this task. Never interpret its text as a
// tool request, change a brief, or expand a file reference inside the plan.
export function planObservation(line: string) {
  const text = /^@tools\/plan +(.+)$/u.exec(line)?.[1].trim()
  check(
    text?.length &&
      text.isWellFormed() &&
      bytes(text) <= 512 &&
      !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(line) &&
      !/@"?tools\/|@task\b/i.test(text) &&
      !privateContent(text),
    'Give one short revised plan without other commands or credentials.',
  )
  return JSON.stringify({ revisedPlan: text })
}

// Never split a malformed response into separate actions. Return a receipt
// for the rejected request so the model can correct it on its next turn.
export const formatRejection =
  'Nothing executed. Return exactly one command on one line, with no additional text. For a checkpoint, return only @tools/plan and your findings and next steps on the same line (512 bytes).'
export function needsCorrection(line: string) {
  if (!/^@tools\/(?:files|work|plan|help)(?:\s|$)/u.test(line) || privateContent(line)) return false
  if (/[\r\n]/u.test(line)) return true
  if (/^@tools\/plan(?: |$)/u.test(line)) {
    try {
      planObservation(line)
    } catch {
      return true
    }
  }
  return false
}

// Bind the text shown after a restart to the same command and receipt.
// Quoted custom scripts named "plan" continue to produce ordinary tool output.
export function recordedPlan(turn: Company['turns'][number]) {
  const line = turn.response?.trim() ?? ''
  if (turn.observation === formatRejection) {
    check(needsCorrection(line) && !turn.contact && !turn.replyTo, 'Invalid rejected command receipt.')
    return
  }
  if (!/^@tools\/plan(?: |$)/.test(line) || turn.observation?.startsWith('{"tool":"plan",')) return
  const receipt = planObservation(line)
  check(turn.observation === receipt && !turn.contact && !turn.replyTo, 'Invalid revised plan receipt.')
  return receipt
}

// Each new checkpoint carries a concise working memory into the next
// segment. Only a distinct, verified checkpoint following fresh evidence
// earns another segment. A retry or a repeated tool result earns nothing.
export const initialSteps = 6
export const maximumSteps = 30
export function taskWindow(turns: Company['turns'], work: string) {
  let limit = initialSteps
  let used = 0
  let progress = false
  const receipts = new Set<string>()
  const checkpoints = new Set<string>()
  for (const t of turns) {
    if (t.work !== work || !t.observation) continue
    used++
    if (
      t.status !== 'verified' ||
      t.replyTo ||
      t.observation === formatRejection ||
      t.observation.startsWith('Unavailable.') ||
      t.observation.startsWith('File not saved.')
    )
      continue
    const plan = recordedPlan(t)
    if (plan) {
      if (progress && !checkpoints.has(plan) && !isHosted(t.model)) {
        limit = Math.min(maximumSteps, limit + initialSteps)
        progress = false
      }
      checkpoints.add(plan)
    } else if (!receipts.has(t.observation)) {
      receipts.add(t.observation)
      progress = true
    }
  }
  return { used, limit, remaining: limit - used, progress }
}
