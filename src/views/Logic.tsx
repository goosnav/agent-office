import { useEffect, useMemo, useRef, useState } from 'react'
import { preference } from '../browser/client'
import { Icon, stages, status, when } from '../browser/shared'
import {
  type Assignment,
  type Block,
  type Graph,
  type Link,
  type Reading,
  type Trial,
  traceWorkflow,
  trialFor,
  workflowGraph,
} from '../core/graph'
import { ceo, roster } from '../core/team'
import type { Command, Company, Job } from '../core/types'
import type { ViewProps } from './spatialPlan'
import './logic.css'

type Props = ViewProps & { send: (command: Command) => Promise<boolean> }
const types = {
  trigger: ['Trigger', 'sun'],
  employeeDuty: ['Employee', 'monitor'],
  request: ['Request', 'file'],
  check: ['Check', 'check'],
  decision: ['Decision', 'star'],
  effect: ['Effect', 'forward'],
  outcome: ['Outcome', 'folder'],
}
const keyFor = (a: Assignment) => ('stage' in a ? a.id : `v${a.revision}`)
const find = (g: Graph, id: string) => g.nodes.find((node) => node.id === id)
const tests = new Map<string, Trial>()
type Selection = { node: string; port?: string }
type PathProps = {
  graph: Graph
  trace: Reading[]
  focus: Selection
  pick: (node: string, port?: string) => void
  inspect: (node: Block) => void
  selected: string
  storage: string
}

function Route({ graph, trace, focus, pick, inspect, selected, storage }: PathProps) {
  const parent = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(580)
  const [positions, set] = useState<Record<string, number[]>>(() => {
    try {
      return JSON.parse(preference(storage) ?? '{}') ?? {}
    } catch {
      return {}
    }
  })
  const handle = useRef<{ id: string; x: number; y: number } | null>(null)
  useEffect(() => {
    const el = parent.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const blocks = [graph.nodes[0]]
  const links: Link[] = []
  const main = trace.map((t) => t.via)
  // Follow the observed route first. The remaining steps show the default continuation.
  while (blocks.length <= graph.nodes.length) {
    const from = blocks[blocks.length - 1].id
    const next = main.find((e) => e?.[0] === from) ?? graph.links.find((e) => e[0] === from)
    if (!next) break
    const dest = find(graph, next[2])
    if (!dest) break
    links.push(next)
    blocks.push(dest)
  }
  const cols = width >= 640 ? 3 : width >= 390 ? 2 : 1
  const gap = cols === 3 ? 74 : 70
  const w = Math.min(215, Math.max(125, Math.floor((width - 32 - gap * (cols - 1)) / cols)))
  const touch = window.matchMedia('(max-width: 600px), (pointer: coarse)').matches
  const h = touch ? 96 : 72
  const rowGap = touch ? 68 : 52
  const span = Math.max(width - 4, cols * w + (cols - 1) * gap + 24)
  const height = Math.ceil(blocks.length / cols) * (h + rowGap) - rowGap + 56
  const points = blocks.map((b, i) => {
    const row = Math.floor(i / cols)
    const col = row % 2 === 0 ? i % cols : cols - 1 - (i % cols)
    const [x, y] = Array.isArray(positions[b.id]) ? positions[b.id] : []
    const left = (span - w * cols - gap * (cols - 1)) / 2 + col * (w + gap)
    const top = 22 + row * (h + rowGap)
    return {
      x: cols > 1 && Number.isFinite(x) ? Math.max(0, Math.min(span - w, x * span)) : left,
      y: cols > 1 && Number.isFinite(y) ? Math.max(0, Math.min(height - h, y * height)) : top,
    }
  })
  function place(id: string, x: number, y: number) {
    const next = { ...positions, [id]: [x / span, y / height] }
    set(next)
    preference(storage, JSON.stringify(next))
  }
  return (
    <div ref={parent} className="lg-view">
      <div className="lg-sheet" style={{ width: span, height }}>
        <svg width={span} height={height} aria-hidden="true">
          <defs>
            <marker id="lg-dir" markerWidth="5" markerHeight="6" refX="4" refY="3" orient="auto">
              <path fill="context-stroke" d="M0 0 5 3 0 6Z" />
            </marker>
          </defs>
          {links.map(([from], i) => {
            const a = points[i],
              b = points[i + 1]
            const horizontal = Math.abs(b.x - a.x) > Math.abs(b.y - a.y)
            const sign = Math.sign(horizontal ? b.x - a.x : b.y - a.y)
            const x1 = a.x + w / 2 + (horizontal ? (sign * w) / 2 : 0),
              y1 = a.y + h / 2 + (horizontal ? 0 : (sign * h) / 2)
            const x2 = b.x + w / 2 - (horizontal ? sign * (w / 2 + 3) : 0),
              y2 = b.y + h / 2 - (horizontal ? 0 : sign * (h / 2 + 3))
            return (
              <path
                key={from}
                d={
                  'M' +
                  x1 +
                  ' ' +
                  y1 +
                  (horizontal ? ` H${(x1 + x2) / 2} V${y2} H${x2}` : ` V${(y1 + y2) / 2} H${x2} V${y2}`)
                }
                fill="none"
                stroke={main[i + 1] ? 'var(--accent)' : '#777'}
                strokeWidth="2"
                strokeDasharray={main[i + 1] ? undefined : '5 3'}
                markerEnd="url(#lg-dir)"
              />
            )
          })}
        </svg>
        {blocks.map((b, i) => {
          const { x, y } = points[i]
          const [type, icon] = types[b.type]
          const active = trace.at(-1)?.id === b.id
          const visited = trace.some((t) => t.id === b.id)
          return (
            <div
              key={b.id}
              className="lg-block"
              data-state={active ? 'current' : visited ? 'visited' : 'next'}
              data-selected={b.employee === selected}
              style={{ left: x, top: y, width: w, height: h }}
            >
              <button
                type="button"
                className="lg-title"
                aria-label={`Move ${b.label} with arrow keys`}
                disabled={cols === 1}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  handle.current = { id: b.id, x: e.clientX - x, y: e.clientY - y }
                }}
                onPointerMove={(e) => {
                  const d = handle.current
                  if (d?.id === b.id) place(b.id, e.clientX - d.x, e.clientY - d.y)
                }}
                onLostPointerCapture={() => {
                  handle.current = null
                }}
                onKeyDown={(e) => {
                  const step: Record<string, number[]> = {
                    ArrowLeft: [-8, 0],
                    ArrowRight: [8, 0],
                    ArrowUp: [0, -8],
                    ArrowDown: [0, 8],
                  }
                  if (step[e.key]) {
                    e.preventDefault()
                    e.stopPropagation()
                    place(b.id, x + step[e.key][0], y + step[e.key][1])
                  }
                }}
              >
                <Icon name={icon} />
                {type}
                <span>{active ? '●' : visited ? '✓' : ''}</span>
              </button>
              <button
                className="lg-node"
                type="button"
                title={`${b.label} · ${b.value}`}
                aria-pressed={focus.node === b.id}
                onClick={() => {
                  pick(b.id)
                  inspect(b)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  inspect(b)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'F10' && e.shiftKey) {
                    e.preventDefault()
                    inspect(b)
                  }
                }}
              >
                <strong>{b.label}</strong>
                <span>{b.value}</span>
              </button>
            </div>
          )
        })}
        {links.map(([from, port], i) => {
          const a = points[i],
            b = points[i + 1],
            vertical = Math.abs(b.y - a.y) > Math.abs(b.x - a.x)
          const label = port
            .replace('approved and funded', 'funded')
            .replace('units supplied', 'units')
            .replace('blocked or failed', 'blocked')
            .replace('proven failed', 'failed')
            .replace('source invalidated before submission', 'source')
            .replace('quote changed before submission', 'quote')
            .replace('changed or expired', 'changed')
          return (
            <button
              type="button"
              key={from}
              title={port}
              aria-label={`Inspect ${port} edge`}
              aria-pressed={focus.node === from && focus.port === port}
              className="lg-edge"
              onClick={() => pick(from, port)}
              style={{
                left: (a.x + b.x + w) / 2,
                top: (a.y + b.y + h) / 2 - (vertical ? 0 : 14),
                maxWidth: vertical ? 174 : gap - 4,
              }}
            >
              {label}
            </button>
          )
        })}
      </div>
      {Object.keys(positions).length > 0 && (
        <button
          className="lg-reset"
          type="button"
          onClick={() => {
            set({})
            preference(storage, '{}')
          }}
        >
          Reset layout
        </button>
      )}
    </div>
  )
}

function Branches({ graph, trace, focus, pick, inspect }: PathProps) {
  const node = find(graph, focus.node) ?? graph.nodes[0]
  const record = trace.find((t) => t.id === node.id)
  const links = graph.links.filter((e) => e[0] === node.id)
  const chosen = trace.find((t) => t.via?.[0] === node.id)
  const viewed = links.find((l) => l[1] === focus.port)
  const target = viewed && find(graph, viewed[2])
  return (
    <div className="lg-details">
      <h3 className="fw-heading">
        {types[node.type][0]} · {node.label} · {node.id}
      </h3>
      <p>{record?.reason ?? node.value}</p>
      {links.length > 0 && (
        <div className="lg-options">
          {links.map(([, port, dest]) => (
            <button
              type="button"
              key={port}
              aria-pressed={focus.port === port}
              onClick={() => pick(node.id, port)}
            >
              {chosen?.via?.[1] === port && <Icon name="check" />}
              {port} → {find(graph, dest)?.label}
            </button>
          ))}
        </div>
      )}
      {target && (
        <p>
          {!record
            ? 'Not reached.'
            : !chosen
              ? 'Waiting for an output.'
              : chosen.id === target.id
                ? `Taken · ${chosen.reason}`
                : `Not taken · ${chosen.via?.[1]}`}{' '}
          <button
            type="button"
            onClick={() => {
              pick(target.id)
              inspect(target)
            }}
          >
            Inspect {target.label}
          </button>
        </p>
      )}
    </div>
  )
}

function LinkTable({ graph, trace, focus, pick, inspect }: PathProps) {
  return (
    <table className="lg-links">
      <thead>
        <tr>
          <th>From</th>
          <th>Condition</th>
          <th>To</th>
        </tr>
      </thead>
      <tbody>
        {graph.links.map(([from, when, to]) => {
          const a = find(graph, from),
            b = find(graph, to)
          const edge = trace.find((t) => t.via?.[0] === from)
          const taken = edge?.via?.[1] === when
          const active = focus.node === from && focus.port === when
          return (
            <tr key={from + when} data-taken={taken}>
              <td>
                <button
                  type="button"
                  onClick={() => {
                    pick(from)
                    if (a) inspect(a)
                  }}
                >
                  {a?.label}
                </button>
              </td>
              <td>
                <button type="button" aria-pressed={active} onClick={() => pick(from, when)}>
                  {taken && <Icon name="check" />}
                  {when}
                </button>
                {active && (
                  <p>
                    {taken
                      ? edge.reason
                      : edge
                        ? `Took “${edge.via?.[1]}” instead.`
                        : 'No recorded transition.'}
                  </p>
                )}
              </td>
              <td>
                <button
                  type="button"
                  onClick={() => {
                    pick(to)
                    if (b) inspect(b)
                  }}
                >
                  {b?.label}
                </button>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function TrialInputs({ graph, value, change }: { graph: Graph; value: Trial; change: (t: Trial) => void }) {
  return (
    <div className="lg-test">
      <h3 className="fw-heading">Dry run · no calls or changes</h3>
      <div className="lg-form">
        <label>
          Inventory CSV
          <textarea
            rows={3}
            value={value.source}
            onChange={(e) => change({ ...value, source: e.target.value })}
          />
        </label>
        <label>
          Employee output · stock.csv
          <textarea
            rows={3}
            value={value.report}
            onChange={(e) => change({ ...value, report: e.target.value })}
          />
        </label>
        <label>
          Target units
          <input
            type="number"
            min={0}
            max={999999999}
            value={value.target}
            onChange={(e) => change({ ...value, target: e.target.value })}
          />
        </label>
        {graph.sample &&
          (['decision', 'effect'] as const).map((key, i) => (
            <label key={key}>
              {i ? 'Supplier response' : 'Owner decision'}
              <select value={value[key] ?? ''} onChange={(e) => change({ ...value, [key]: e.target.value })}>
                <option value="">Input needed</option>
                {graph.links
                  .filter((link) => link[0] === (i ? 'N-5' : 'N-4'))
                  .map(([, port]) => (
                    <option key={port}>{port}</option>
                  ))}
              </select>
            </label>
          ))}
      </div>
    </div>
  )
}

function assignmentList(c: Company): Assignment[] {
  const recent = [...c.jobs].reverse()
  const versions = [...c.workflows].reverse()
  return versions.length && (!recent.length || versions[0].published > recent[0].created)
    ? [...versions, ...recent]
    : [...recent, ...versions]
}

function WorkflowView(props: Props & { assignment: Assignment; showLatest: () => void }) {
  const { company: c, selected, select, open, assignment: a, onError, send } = props
  const storage = `logic/${c.id}/${keyFor(a)}`
  const [table, setTable] = useState(() => preference('logic/table') === 'true')
  const [test, setTest] = useState<Trial | undefined>(() => tests.get(storage))
  const [focus, setFocus] = useState<Selection>()
  const graph = workflowGraph(c, a)
  const job: Job | undefined = 'stage' in a ? a : undefined
  const version = 'revision' in a ? a.revision : a.workflow
  const isCurrent = version !== 0 && version === c.workflows.at(-1)?.revision
  const [busy, wait] = useState(false)
  function change(value?: Trial) {
    if (value) tests.set(storage, value)
    else tests.delete(storage)
    setTest(value)
    setFocus(undefined)
  }
  function inspect(node: Block) {
    if (test) return
    if (node.type === 'decision' && job?.stage === 'approval') open('decision')
    else if (node.type === 'request' && job?.stage === 'target') open('work')
    else if (node.employee) select(node.employee)
    else if (node.type === 'trigger') open(graph.writing ? 'files' : 'publish')
    else if (node.type === 'check' || node.type === 'outcome') open('files')
  }
  let trace: Reading[]
  try {
    trace = traceWorkflow(c, a, graph, Date.now(), test)
  } catch (e) {
    return (
      <p className="lg-alert">
        {(e as Error).message}{' '}
        <button type="button" onClick={() => open('files')}>
          Inspect files
        </button>
      </p>
    )
  }
  const latest = trace[trace.length - 1]
  const common = {
    graph,
    trace,
    selected,
    storage: `${storage}/layout`,
    focus: focus ?? { node: latest.id },
    pick: (node: string, port?: string) => setFocus({ node, port }),
    inspect,
  }
  const heading = job ? (job.lease ? 'Working' : stages[job.stage]) : 'Published'
  const action = job?.stage === 'approval' ? 'decision' : job?.stage === 'target' ? 'work' : 'history'
  return (
    <>
      <div className="lg-switch">
        <button
          type="button"
          aria-pressed={!table}
          onClick={() => {
            setTable(false)
            preference('logic/table', 'false')
          }}
        >
          <Icon name="tree" />
          Graph
        </button>
        <button
          type="button"
          aria-pressed={table}
          onClick={() => {
            setTable(true)
            preference('logic/table', 'true')
          }}
        >
          Table
        </button>
        {!graph.writing && (
          <button
            type="button"
            aria-pressed={!!test}
            onClick={() => {
              try {
                change(test ? undefined : trialFor(c, a))
              } catch (e) {
                onError((e as Error).message)
              }
            }}
          >
            <Icon name="preview" />
            {test ? 'Exit test' : 'Test with snapshot'}
          </button>
        )}
        {!test && isCurrent && (
          <button
            type="button"
            disabled={busy || c.reviewOnly || c.paused || c.allHands || c.workflows.at(-1)?.detached}
            onClick={async () => {
              wait(true)
              try {
                if (await send({ type: 'run', revision: version })) props.showLatest()
              } finally {
                wait(false)
              }
            }}
          >
            <Icon name="forward" />
            Run v{version}
          </button>
        )}
        {!test && (
          <button
            type="button"
            onClick={() => open(graph.writing ? 'assign' : 'publish')}
            disabled={c.reviewOnly}
          >
            {graph.writing ? 'Assign work…' : isCurrent ? 'Revise…' : 'Publish workflow…'}
          </button>
        )}
      </div>
      <div className="lg-body">
        {test && <TrialInputs graph={graph} value={test} change={change} />}
        <div className="lg-summary">
          <strong>{test ? 'Test' : c.paused ? 'Paused' : c.allHands ? 'All hands' : heading}</strong>
          <span>{latest.reason}</span>
          {!test && job && (
            <button type="button" onClick={() => open(action)}>
              {action === 'decision' ? 'Review purchase…' : action === 'work' ? 'My work' : 'History'}
            </button>
          )}
        </div>
        {table ? <LinkTable {...common} /> : <Route {...common} />}
        <Branches {...common} />
        <details className="lg-trace">
          <summary>Trace · {trace.length} steps</summary>
          <ol>
            {trace.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setFocus({ node: t.id })}>
                  {find(graph, t.id)?.label}
                </button>{' '}
                {t.via?.[1]} · {t.reason}
              </li>
            ))}
          </ol>
          {!test &&
            job &&
            c.turns
              .filter((t) => t.work === job.id)
              .map((t) => (
                <p key={t.lease}>
                  {when(t.started)} · {t.employee} · {t.status}
                </p>
              ))}
        </details>
      </div>
    </>
  )
}

export default function Logic(props: Props) {
  return <LogicView key={props.company.id} {...props} />
}
function LogicView(props: Props) {
  const { company: c, selected, select, open } = props
  const options = useMemo(() => assignmentList(c), [c])
  const key = `logic/${c.id}/selection`
  const [choice, choose] = useState(() => preference(key) ?? '')
  function chooseView(value: string) {
    choose(value)
    preference(key, value)
  }
  const a = options.find((a) => keyFor(a) === choice) ?? options[0]
  const staff = roster(c)
  const manager = ceo(c)
  const team = choice === 'team' || !a
  return (
    <div className="ao-logic">
      <div className="lg-toolbar">
        <select
          aria-label="Workflow or run"
          value={team ? 'team' : choice && a ? keyFor(a) : ''}
          onChange={(e) => chooseView(e.target.value)}
        >
          {options.length > 0 && <option value="">Latest · {keyFor(options[0])}</option>}
          {options.map((a) => (
            <option key={keyFor(a)} value={keyFor(a)}>
              {'stage' in a
                ? `${a.id} · ${a.title}${a.workflow ? ` · v${a.workflow}` : ''}`
                : `Stock check v${a.revision}`}
            </option>
          ))}
          <option value="team">
            Employees · {staff.length}/{c.positions}
          </option>
        </select>
        <button
          type="button"
          aria-pressed={team}
          onClick={() => chooseView(team ? '' : 'team')}
          disabled={options.length === 0}
        >
          {team ? 'Workflow' : 'Employees'}
        </button>
        <button
          type="button"
          onClick={() => open('hire')}
          disabled={c.reviewOnly || staff.length === c.positions}
        >
          Add employee…
        </button>
      </div>
      {team ? (
        <div className="lg-body">
          <div className="lg-summary">
            <strong>
              {staff.length} of {c.positions} positions
            </strong>
            <button type="button" onClick={() => open('publish')} disabled={c.reviewOnly}>
              Publish workflow…
            </button>
          </div>
          <div className="lg-team">
            {[manager, ...staff.filter((e) => e !== manager)].map((e) => (
              <button
                type="button"
                key={e.id}
                aria-pressed={e.id === selected}
                onClick={() => select(e.id)}
                onContextMenu={(ev) => {
                  ev.preventDefault()
                  select(e.id)
                }}
              >
                <strong>{e.name}</strong>
                <span>{e.roles.join(' · ')}</span>
                <span>
                  {e.station} · {status(c, e)}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <WorkflowView key={keyFor(a)} assignment={a} showLatest={() => chooseView('')} {...props} />
      )}
    </div>
  )
}
