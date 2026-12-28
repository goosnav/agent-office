import { check, file, inventory, report } from './inventory'
import { savedTarget } from './targets'
import { human } from './team'
import type { Company, Job } from './types'

export type Workflow = Company['workflows'][number]
export type Assignment = Workflow | Job
export type NodeKind = 'trigger' | 'employeeDuty' | 'request' | 'check' | 'decision' | 'effect' | 'outcome'
export interface Block {
  id: string
  type: NodeKind
  label: string
  value: string
  employee?: string
}
export type Link = [from: string, when: string, to: string]
export type Graph = { nodes: Block[]; links: Link[]; sample: boolean; writing?: boolean; task?: boolean }
export interface Reading {
  id: string
  reason: string
  via?: Link
}
export interface Trial {
  source: string
  target: string
  report: string
  decision?: string
  effect?: string
}

const sampleLinks: Link[] = [
  ['N-1', 'due', 'N-17'],
  ['N-17', 'report', 'N-3'],
  ['N-17', 'blocked or failed', 'N-8'],
  ['N-3', 'pass', 'N-4'],
  ['N-3', 'fail', 'N-6'],
  ['N-3', 'unknown', 'N-8'],
  ['N-4', 'approved and funded', 'N-5'],
  ['N-4', 'rejected', 'N-10'],
  ['N-4', 'changed or expired', 'N-11'],
  ['N-4', 'unfunded', 'N-12'],
  ['N-5', 'verified', 'N-7'],
  ['N-5', 'proven failed', 'N-13'],
  ['N-5', 'source invalidated before submission', 'N-8'],
  ['N-5', 'quote changed before submission', 'N-11'],
  ['N-5', 'unknown', 'N-9'],
]

const reviewLinks: Link[] = [
  ['N-1', 'due', 'target'],
  ['target', 'missing source', 'repair'],
  ['target', 'units supplied', 'prepare'],
  ['target', 'veto', 'veto'],
  ['prepare', 'report', 'check'],
  ['prepare', 'blocked or failed', 'repair'],
  ['prepare', 'veto', 'veto'],
  ['check', 'verified', 'review'],
  ['check', 'unknown', 'repair'],
  ['review', 'accepted', 'done'],
  ['review', 'blocked or failed', 'repair'],
  ['review', 'veto', 'veto'],
]

const taskLinks: Link[] = [
  ['N-1', 'assigned', 'work'],
  ['work', 'result', 'done'],
  ['work', 'blocked', 'blocked'],
  ['work', 'veto', 'veto'],
]

const writingLinks: Link[] = [
  ['N-1', 'brief', 'write'],
  ['write', 'draft', 'edit'],
  ['edit', 'accept', 'done'],
  ['edit', 'revise', 'rewrite'],
  ['rewrite', 'draft', 'recheck'],
  ['recheck', 'accept', 'done'],
  ...['write', 'edit', 'rewrite', 'recheck'].flatMap<Link>((id) => [
    [id, 'blocked', 'blocked'],
    [id, 'veto', 'veto'],
  ]),
]

/** The first Northstar occurrence has its own decision. Subsequent runs use the read-only contract. */
export function workflowGraph(c: Company, assignment: Assignment): Graph {
  const job = 'stage' in assignment ? assignment : undefined
  const version =
    'revision' in assignment ? assignment : c.workflows.find((w) => w.revision === assignment.workflow)
  const schedule = version?.weekdays ? `Weekdays · ${version.time}` : 'Manual'
  const label = (id: string) => c.employees.find((e) => e.id === id)?.name ?? 'Missing employee'
  const trigger: Block = {
    id: 'N-1',
    type: 'trigger',
    label: schedule,
    value: version?.weekdays ? c.zone : 'Run on demand',
  }
  const owner = human(c)
  const outcome = (id: string, title: string, value: string): Block => ({
    id,
    type: 'outcome',
    label: title,
    value,
  })
  if (job?.kind === 'task') {
    return {
      sample: false,
      task: true,
      links: structuredClone(taskLinks),
      nodes: [
        { ...trigger, label: 'Task', value: job.title },
        {
          id: 'work',
          type: 'employeeDuty',
          label: label(job.owner),
          employee: job.owner,
          value: 'Work on task',
        },
        outcome('done', 'Result returned', 'result.md'),
        outcome('blocked', 'Blocked', 'Inspect the last attempt'),
        outcome('veto', 'Vetoed', 'No further work'),
      ],
    }
  }
  if (job?.kind === 'writing') {
    const duty = (id: string, employee: string, value: string): Block => ({
      id,
      type: 'employeeDuty',
      employee,
      label: label(employee),
      value,
    })
    return {
      sample: false,
      writing: true,
      links: structuredClone(writingLinks),
      nodes: [
        { ...trigger, label: 'Written brief', value: job.title },
        duty('write', job.owner, 'Write draft'),
        duty('edit', job.reviewer, 'Review draft'),
        duty('rewrite', job.owner, 'Revise once'),
        duty('recheck', job.reviewer, 'Review revision'),
        outcome('done', 'Accepted', 'review.txt'),
        outcome('blocked', 'Blocked', 'Inspect the last attempt'),
        outcome('veto', 'Vetoed', 'No further work'),
      ],
    }
  }
  const units = effectiveTarget(c, assignment)
  if (c.example && job?.id === 'W-42')
    return {
      sample: true,
      links: structuredClone(sampleLinks),
      nodes: [
        trigger,
        {
          id: 'N-17',
          type: 'employeeDuty',
          label: label(job.owner),
          employee: job.owner,
          value: 'Prepare stock.csv',
        },
        { id: 'N-3', type: 'check', label: 'Shortfall > 0?', value: 'Distinct orders only' },
        {
          id: 'N-4',
          type: 'decision',
          label: 'Review purchase',
          employee: owner.id,
          value: `USD 48.00 · ${owner.name}`,
        },
        { id: 'N-5', type: 'effect', label: 'Sample order', value: 'Sample Packaging' },
        outcome('N-7', 'Ordered', 'Awaiting delivery'),
        outcome('N-6', 'No order needed', 'Stock covers target'),
        outcome('N-8', 'Repair source', 'Evidence required'),
        outcome('N-9', 'Reconcile', 'Retain the hold'),
        outcome('N-10', 'Declined', 'No order placed'),
        outcome('N-11', 'Refresh quote', 'New decision needed'),
        outcome('N-12', 'Insufficient funds', 'Limit exceeded'),
        outcome('N-13', 'Confirmed failure', 'No order placed'),
      ],
    }
  return {
    sample: false,
    links: structuredClone(reviewLinks),
    nodes: [
      trigger,
      {
        id: 'target',
        type: 'request',
        label: 'Inventory target',
        value: units === undefined ? `Ask ${owner.name}` : `${units} units`,
        employee: owner.id,
      },
      {
        id: 'prepare',
        type: 'employeeDuty',
        label: label(assignment.owner),
        employee: assignment.owner,
        value: 'Prepare stock.csv',
      },
      { id: 'check', type: 'check', label: 'Match evidence', value: 'Recompute units' },
      {
        id: 'review',
        type: 'employeeDuty',
        label: label(assignment.reviewer),
        employee: assignment.reviewer,
        value: 'Independent review',
      },
      outcome('done', 'Figures checked', 'review.txt'),
      outcome('repair', 'Repair evidence', 'Check the source'),
      outcome('veto', 'Vetoed', 'No further work'),
    ],
  }
}

export function validateGraph(graph: Graph) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  check(byId.size === graph.nodes.length, 'Duplicate block.')
  const seen = new Set<string>()
  const pending = new Set<string>()
  function visit(id: string) {
    check(!pending.has(id), `Unbounded cycle at ${id}`)
    if (seen.has(id)) return
    const block = byId.get(id)
    check(block, `Missing block ${id}`)
    pending.add(id)
    const edges = graph.links.filter((link) => link[0] === id)
    const ports = new Set(edges.map((e) => e[1]))
    check(ports.size === edges.length, `Ambiguous branch at ${id}`)
    check(block.type === 'outcome' ? edges.length === 0 : edges.length > 0, `Invalid exit at ${id}`)
    for (const [, , target] of edges) visit(target)
    pending.delete(id)
    seen.add(id)
  }
  visit('N-1')
  const expected = graph.sample
    ? sampleLinks
    : graph.task
      ? taskLinks
      : graph.writing
        ? writingLinks
        : reviewLinks
  for (const [from, port, to] of expected) {
    check(
      graph.links.some((e) => e[0] === from && e[1] === port && e[2] === to),
      `Reconnect ${from} · ${port} to ${to}`,
    )
  }
  check(
    graph.links.length === expected.length && seen.size === byId.size,
    'Orphaned block or unsupported output.',
  )
}

function effectiveTarget(c: Company, a: Assignment) {
  return a.target ?? ('stage' in a ? undefined : savedTarget(c, file(c, a.source).body)?.units)
}

export function trialFor(c: Company, a: Assignment): Trial {
  check(!('stage' in a && a.kind), 'Snapshots are only available for inventory workflows.')
  return {
    source: file(c, a.source).body,
    target: effectiveTarget(c, a)?.toString() ?? '',
    report: 'report' in a && a.report ? file(c, a.report).body : '',
  }
}

/** Replay immutable records, or use a supplied fixture, with no dispatch or writes. */
export function traceWorkflow(c: Company, assignment: Assignment, graph: Graph, at: number, trial?: Trial) {
  validateGraph(graph)
  const job = 'stage' in assignment ? assignment : undefined
  const trace: Reading[] = [
    { id: 'N-1', reason: job?.occurrence ?? 'Published workflow. No occurrence selected.' },
  ]
  function follow(port: string, reason: string) {
    const current = trace.at(-1)?.id
    const link = graph.links.find(([id, when]) => current === id && port === when)
    check(link, `Unknown transition ${current} · ${port}`)
    trace.push({ id: link[2], via: link, reason })
  }
  function stop(reason: string) {
    trace[trace.length - 1].reason = reason
    return trace
  }
  if (!job && !trial) {
    if ('revision' in assignment && assignment.library)
      return stop(
        assignment.detached
          ? 'Publish this Library source again on this computer.'
          : `Recheck library/${assignment.library} on each run.`,
      )
    return trace
  }
  const source = file(c, assignment.source)
  if (graph.task) {
    check(
      job?.kind === 'task' &&
        !trial &&
        source.work === job.id &&
        source.author === (job.origin?.by ?? human(c).id) &&
        source.name === 'task.txt',
      'Missing or unrelated task.',
    )
    follow('assigned', `${source.name} · ${source.id}`)
    if (job.stage === 'complete') {
      check(job.report, 'Missing task result.')
      const output = file(c, job.report)
      check(
        output.author === job.owner && output.work === job.id && output.name === 'result.md',
        'Missing or unrelated result.',
      )
      follow('result', `${output.name} · ${output.id}`)
    } else if (job.stage === 'blocked') follow('blocked', job.reason)
    else if (job.stage === 'vetoed') follow('veto', job.reason)
    return trace
  }
  if (graph.writing && job) {
    check(source.work === job.id && source.author === human(c).id, 'Missing or unrelated brief.')
    follow('brief', `${source.name} · ${source.id}`)
    function proof(id: string, author: string, ref?: string) {
      const f = file(c, id)
      check(f.author === author && f.work === assignmentId, 'Wrong author or work ID.')
      if (ref)
        check(f.body.includes(ref) && f.body.includes(source.digest), 'Review must cite the draft and brief.')
      return f
    }
    const assignmentId = job.id
    if (job.firstDraft) {
      const draft = proof(job.firstDraft, job.owner)
      follow('draft', `${draft.name} · ${draft.id}`)
      check(job.feedback, 'Missing correction request.')
      const feedback = proof(job.feedback, job.reviewer, draft.digest)
      follow('revise', `${feedback.name} · ${feedback.id}`)
    }
    if (job.report) {
      const draft = proof(job.report, job.owner)
      follow('draft', `${draft.name} · ${draft.id}`)
      if (job.result) proof(job.result, job.reviewer, draft.digest)
    }
    if (job.stage === 'vetoed') follow('veto', job.reason)
    else if (job.stage === 'blocked') follow('blocked', job.reason)
    else if (job.stage === 'complete') {
      check(job.report && job.result && job.owner !== job.reviewer, 'Independent review required.')
      follow('accept', job.reason)
    }
    return trace
  }
  const input = trial ?? trialFor(c, assignment)
  follow('due', `${source.name} · ${source.id}`)
  if (!trial && job?.awaitingSource) {
    follow(job.stage === 'vetoed' ? 'veto' : 'missing source', job.reason)
    return trace
  }
  if (!graph.sample) {
    if (!input.target.trim()) {
      if (!trial && job?.stage === 'vetoed') follow('veto', job.reason)
      else return stop('Input needed · Supply the inventory target in My work.')
      return trace
    }
    if (!/^\d+$/.test(input.target) || !Number.isSafeInteger(Number(input.target)))
      return stop('Use a whole number of units.')
    follow('units supplied', `${input.target} units`)
  }
  if (!trial && !job?.report) {
    if (job?.stage === 'vetoed' || job?.stage === 'blocked')
      follow(job.stage === 'vetoed' ? 'veto' : 'blocked or failed', job.reason)
    else return stop(job?.reason || 'Waiting for stock.csv.')
    return trace
  }
  let facts: ReturnType<typeof inventory>
  try {
    check(
      input.target.trim() && /^\d+$/.test(input.target) && Number.isSafeInteger(Number(input.target)),
      'Input needed · Supply the target.',
    )
    const observed = graph.sample ? source.at : trial ? at : (job?.updated ?? at)
    check(
      input.source !== source.body || observed - source.at <= 86_400_000,
      'Inventory is over 24 hours old. Supply a fresh count.',
    )
    // An approved example purchase affects later counts, never a completed review.
    const order =
      c.example && !graph.sample ? c.jobs.find((j) => j.id === 'W-42' && j.stage === 'ordered') : undefined
    const historical = order && job?.stage === 'complete' && job.updated <= order.updated
    facts = inventory(input.source, Number(input.target), order ? c.incoming : 0)
    if (historical) {
      const beforeOrder = inventory(input.source, Number(input.target))
      if (job.updated < order.updated || (job.report && file(c, job.report).body === report(beforeOrder)))
        facts = beforeOrder
    }

    if (!trial && job?.report) {
      const f = file(c, job.report)
      check(f.work === job.id && f.author === job.owner, 'Report belongs to another author or run.')
    }
  } catch (err) {
    follow('blocked or failed', (err as Error).message)
    return trace
  }
  if (!input.report.trim()) return stop('Input needed · Supply stock.csv from the assigned employee.')
  follow(
    'report',
    input.report === report(facts)
      ? `${facts.target} target − ${facts.stock} available − ${facts.incoming} incoming → ${facts.shortage} short.`
      : 'Report received.',
  )
  if (input.report !== report(facts)) {
    follow('unknown', 'Report does not match the inventory, target or distinct incoming orders.')
    return trace
  }
  if (graph.sample) {
    if (!facts.shortage) {
      follow('fail', 'Zero shortfall. No order needed.')
      return trace
    }
    follow('pass', `${facts.shortage} units short.`)
    if (facts.shortage !== 4 || facts.sku !== 'CARTON-1' || facts.location !== 'West')
      return stop('Input needed · The example quote covers four cartons in West only.')
    if (!trial && job?.stage === 'vetoed') return stop(`Vetoed · ${job.reason}`)
    const decision = trial
      ? trial.decision
      : job?.stage === 'ordered'
        ? 'approved and funded'
        : job?.stage === 'declined'
          ? job.reason === 'Declined'
            ? 'rejected'
            : 'changed or expired'
          : undefined
    if (!decision) return stop('Four cartons × USD 12.00. Waiting for the owner to review USD 48.00.')
    follow(decision, decision)
    if (decision === 'approved and funded') {
      const outcome = trial ? trial.effect : 'verified'
      if (!outcome) return stop('Input needed · Choose a sample supplier response.')
      follow(outcome, trial ? `Sample supplier · ${outcome}` : (job?.reason ?? outcome))
    }
    return trace
  }
  follow('verified', 'Report matches the inventory. Independent review required.')
  if (!trial && (job?.stage === 'vetoed' || job?.stage === 'blocked')) {
    follow(job.stage === 'vetoed' ? 'veto' : 'blocked or failed', job.reason)
    return trace
  }
  if (!job?.result || input.report !== trialFor(c, assignment).report || input.source !== source.body) {
    return stop(trial ? 'Input needed · No recorded review for these inputs.' : 'Waiting for review.txt.')
  }
  const review = file(c, job.result)
  check(
    review.work === job.id &&
      review.author === assignment.reviewer &&
      review.author !== assignment.owner &&
      review.body.includes(source.digest) &&
      job.report &&
      review.body.includes(file(c, job.report).digest),
    'Independent reviewer evidence required.',
  )
  follow('accepted', job.reason)
  return trace
}
