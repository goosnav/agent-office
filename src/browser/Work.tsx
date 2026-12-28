import { useEffect, useState } from 'react'
import { taskToolName } from '../core/catalog'
import { privateContent } from '../core/portable'
import { eventFor } from '../core/eventWork'
import { schedules } from '../core/schedule'
import { CalendarFields, RunTime, ScheduledTasks, useCalendar } from './Schedules'
import { file } from '../core/records'
import { citation, item, savedTarget } from '../core/targets'
import { taskFileName, validTaskFile } from '../core/taskFiles'
import { offline, roster } from '../core/team'
import type { Artifact, Command, Job } from '../core/types'
import { isOpen } from '../core/work'
import { hasWritingTurns } from '../core/writing'
import { download } from './backup'
import Catalog from './Catalog'
import Checklist from './Checklist'
import { addTool, desktop, workspace } from './client'
import { Glyph } from './Glyph'
import InventoryAssignment from './InventoryAssignment'
import { ReportLink } from './Performance'
import { bundleFiles, taskBundle } from './taskBundle'
import { TaskOrigin, TaskOutcome } from './TaskOutcome'
import {
  attempt,
  Heading,
  Icon,
  jobStatus,
  modelName,
  turnLabel,
  useDraft,
  useOffice,
  when,
  workFor,
} from './shared'

const hasContent = (f: Artifact) => f.name !== 'inventory.csv' || !!f.body

function Document({ item, label }: { item: Artifact; label: string }) {
  const { c, open, error } = useOffice()
  const [copy, setCopy] = useState<'ready' | 'adding' | 'added'>('ready')
  const tool = desktop && taskToolName(c, item)
  const name =
    item.taskFile && (!validTaskFile(item.taskFile) || item.name !== taskFileName(item.taskFile))
      ? 'output.txt'
      : item.name
  return (
    <details className="file">
      <summary>
        <Icon name="file" /> {label} · {item.id}
      </summary>
      <p>
        {c.employees.find((e) => e.id === item.author)?.name} · {when(item.at)}
      </p>
      <pre>{item.body}</pre>
      <p className="digest">SHA-256 · {item.digest}</p>
      <div className="row">
        <button type="button" onClick={() => download(name, item.body)}>
          <Icon name="download" /> Download {name}
        </button>
        {tool &&
          (copy === 'added' ? (
            <button type="button" onClick={() => open('tools')}>
              Open Supply Corner
            </button>
          ) : (
            <button
              type="button"
              disabled={copy === 'adding'}
              onClick={async () => {
                setCopy('adding')
                try {
                  await addTool(c.id, item.id, item.digest)
                  setCopy('added')
                } catch (err) {
                  setCopy('ready')
                  error(err instanceof Error ? err.message : 'Could not copy this file to Tools.')
                }
              }}
            >
              <Glyph name="add" /> {copy === 'adding' ? 'Adding…' : 'Add to Tools'}
            </button>
          ))}
      </div>
      {tool && (
        <small role="status">
          {copy === 'added'
            ? `Copied to tools/${tool}. Open its approval in Supply Corner to grant access.`
            : `Review the code before copying it to tools/${tool}. Copying grants no permissions.`}
        </small>
      )}
    </details>
  )
}
function documents(items: Artifact[], bundled: Artifact[] = []) {
  const versions = new Map<string, number>()
  return items
    .map((f) => {
      let label = f.name
      if (f.taskFile) {
        const key = `${f.work}/${f.author}/${f.taskFile}`
        const version = (versions.get(key) ?? 0) + 1
        versions.set(key, version)
        label = `${f.taskFile} · v${version}${bundled.includes(f) ? ' · in ZIP' : ''}`
      }
      return <Document item={f} label={label} key={f.id} />
    })
    .reverse()
}
function DeskFolder({ company, employee }: { company: string; employee: string }) {
  const [folder, setFolder] = useState<Awaited<ReturnType<typeof workspace>>>()
  useEffect(() => {
    let active = true
    workspace(company)
      .catch(() => ({ error: 'Desk folder unavailable. Reopen Workspace to retry.' }))
      .then((result) => {
        if (active) setFolder(result)
      })
    return () => {
      active = false
    }
  }, [company])
  if (!folder?.path) return folder?.error ? <small>{folder.error}</small> : null
  const separator = folder.path.startsWith('/') ? '/' : '\\'
  return (
    <>
      <label>
        Local desk folder
        <textarea
          aria-label="Local desk folder"
          readOnly
          rows={3}
          value={[folder.path, 'desks', employee].join(separator)}
          onFocus={(event) => event.currentTarget.select()}
          onClick={(event) => event.currentTarget.select()}
        />
      </label>
      {folder.error && <small>{folder.error}</small>}
    </>
  )
}

export function Files() {
  const { c, e, section } = useOffice()
  const list = (
    section === 'files'
      ? c.files
      : c.files.filter(
          (f) =>
            f.author === e.id || workFor(c, e.id).some((j) => [j.source, j.report, j.result].includes(f.id)),
        )
  ).filter(hasContent)
  return (
    <>
      <Heading>{section === 'files' ? 'File Room' : `${e.name} · Files`}</Heading>
      <section>
        {section === 'workspace' && desktop && !c.example && !c.reviewOnly && (
          <>
            <DeskFolder key={c.id} company={c.id} employee={e.id} />
            <Catalog root="desk" />
            <strong>Assignment files</strong>
          </>
        )}
        {list.length === 0 ? 'No files yet.' : documents(list)}
      </section>
    </>
  )
}
function Decision({ j }: { j: Job }) {
  const { c, send } = useOffice()
  return (
    <>
      <Heading>Review purchase · Simulation</Heading>
      <section>
        <p>{c.name} · Sample Packaging · Q-33</p>
        <p>4 × CARTON-1 at $12.00 to West. Shipping, tax and fees $0.00. Example balance.</p>
        <p>
          <strong>USD 48.00</strong> · $27.00 left of $75.00
        </p>
        <p>Sample clock 09:12 PST · Quote expires 09:30 on Dec 28, 2026. No real order or payment.</p>
        <div className="row">
          {(['approve', 'reject', 'change'] as const).map((decision, i) => (
            <button type="button" key={decision} onClick={() => send({ type: 'decide', id: j.id, decision })}>
              {['Simulate approval', 'Reject', 'Request changes'][i]}
            </button>
          ))}
        </div>
      </section>
    </>
  )
}
function Report({ j }: { j: Job }) {
  const { c, send, open, error } = useOffice()
  const [target, set] = useDraft(`${j.id}/target`)
  const source = file(c, j.source)
  const incoming = eventFor(c, j)
  const result = j.kind === 'task' && j.report ? file(c, j.report) : undefined
  const outputs = bundleFiles(c, j)
  const [csv, change] = useState(source.body)
  const [remember, saveDefault] = useState(false)
  const [observed, confirmCount] = useState(false)
  const scope = j.stage === 'target' && !savedTarget(c, source.body) ? item(source.body) : undefined
  const workflow = j.awaitingSource && c.workflows.find((w) => w.revision === j.workflow)
  return (
    <>
      <Heading>
        {j.id} · {j.title}
      </Heading>
      <section>
        <p>
          <strong>{jobStatus(j)}</strong> · {when(j.updated)}
        </p>
        <RunTime job={j} />
        {j.origin && <TaskOrigin origin={j.origin} />}
        {j.kind === 'task' && <TaskOutcome work={j.id} />}
        {incoming && (
          <details>
            <summary>
              Event · {incoming.receipt.source} · {incoming.receipt.payload.topic}
            </summary>
            <small>
              {incoming.receipt.payload.id} · {incoming.delivery.id}
            </small>
            <pre>{incoming.receipt.payload.text}</pre>
          </details>
        )}
        <p>{j.reason}</p>
        {!result && (
          <p>
            {c.employees.find((p) => p.id === j.owner)?.name}
            {j.kind !== 'task' && <> → {c.employees.find((p) => p.id === j.reviewer)?.name}</>}
            {j.workflow ? ` · Workflow v${j.workflow}` : ''}
          </p>
        )}
        {j.targetVersion && (
          <p>
            {citation(c, j)}{' '}
            <button type="button" onClick={() => open('library')}>
              View defaults
            </button>
          </p>
        )}
        {result && (
          <>
            <pre>{result.body}</pre>
            <div className="row">
              <button type="button" onClick={() => download(result.name, result.body)}>
                <Icon name="download" /> Download {result.name}
              </button>
              {!!outputs.length && (
                <button
                  type="button"
                  onClick={() => attempt(async () => download(`${j.id}-files.zip`, taskBundle(c, j)), error)}
                >
                  <Icon name="download" /> Download files (.zip)
                </button>
              )}
            </div>
            {!!outputs.length && (
              <small>
                {outputs.length} {outputs.length === 1 ? 'file' : 'files'} · Review before running any code.
              </small>
            )}
          </>
        )}
        {!j.kind && j.report && file(c, j.report).name === 'stock.csv' && (
          <dl>
            {['Item', 'Location', 'Available', 'Incoming', 'Target', 'Shortfall'].map((label, i) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{file(c, j.report).body.split('\n')[1]?.split(',')[i]}</dd>
              </div>
            ))}
          </dl>
        )}
        {documents(
          c.files.filter(
            (f) => hasContent(f) && f.id !== result?.id && (f.work === j.id || f.id === j.source),
          ),
          outputs,
        )}
        {j.stage === 'target' && (
          <form
            onSubmit={(ev) => {
              ev.preventDefault()
              send({ type: 'reply', id: j.id, target: Number(target), remember: !!scope && remember })
            }}
          >
            <label>
              Target units
              <input
                type="number"
                required
                min={0}
                max={999999999}
                value={target}
                onChange={(ev) => set(ev.target.value)}
              />
            </label>
            {scope && (
              <label>
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(ev) => saveDefault(ev.currentTarget.checked)}
                />{' '}
                Save for {scope.sku} at {scope.location} in Library
              </label>
            )}
            <button type="submit" className="primary">
              Submit target
            </button>
          </form>
        )}
        {j.stage === 'blocked' && j.kind === 'writing' && hasWritingTurns(c, j) && (
          <button type="button" onClick={() => send({ type: 'retryWriting', id: j.id })}>
            Retry writing
          </button>
        )}
        {j.stage === 'blocked' && j.kind === 'task' && !j.report && !c.reviewOnly && (
          <button type="button" onClick={() => send({ type: 'retryTask', id: j.id })}>
            Retry task
          </button>
        )}
        {j.stage === 'blocked' && !j.kind && (
          <>
            {workflow && (
              <p>
                {desktop && !c.reviewOnly && !workflow.detached && workflow === c.workflows.at(-1)
                  ? `The runner rechecks library/${workflow.library} while the company is active. You can also supply a count below.`
                  : 'Supply a count below for this assignment.'}
              </p>
            )}
            <label>
              Correct source
              <textarea rows={5} value={csv} onChange={(ev) => change(ev.target.value)} />
            </label>
            <input
              type="file"
              accept=".csv,.txt"
              aria-label="Corrected source"
              onChange={(ev) => {
                const f = ev.target.files?.[0]
                if (f) attempt(async () => change(await f.text()), error)
              }}
            />
            {Date.now() - source.at > 86400000 && (
              <label>
                <input
                  type="checkbox"
                  checked={observed}
                  onChange={(ev) => confirmCount(ev.currentTarget.checked)}
                />{' '}
                I checked these counts against a fresh observation.
              </label>
            )}
            <button
              type="button"
              disabled={!csv.trim()}
              onClick={() => send({ type: 'repair', id: j.id, csv, observed })}
            >
              Retry with this source
            </button>
          </>
        )}
        {isOpen(j) && j.stage !== 'approval' && (
          <button
            type="button"
            onClick={() => {
              const reason = prompt('Stop this assignment? Enter a reason for the veto.')
              if (reason) send({ type: 'veto', id: j.id, reason })
            }}
          >
            Veto…
          </button>
        )}
        {c.turns
          .filter((t) => t.work === j.id)
          .map((t) => (
            <details key={t.lease}>
              <summary>
                {t.employee} · {modelName(t.model)} · {turnLabel(t)}
              </summary>
              <p>
                {t.model === offline
                  ? 'No inference'
                  : t.input === undefined
                    ? 'Usage unconfirmed'
                    : `${t.input} input / ${t.output} output tokens`}{' '}
                · {t.ended ? `${((t.ended - t.started) / 1000).toFixed(1)} s` : 'In progress'}
              </p>
              {t.response && (
                <>
                  <p>Model output{!j.kind && ' · only figures are checked'}</p>
                  <pre>{t.response}</pre>
                </>
              )}
              {t.observation && (
                <>
                  <p>Tool result</p>
                  <pre>{t.observation}</pre>
                </>
              )}
            </details>
          ))}
        {j.stage === 'approval' && (
          <button className="primary" type="button" onClick={() => open('decision')}>
            Review purchase…
          </button>
        )}
      </section>
    </>
  )
}
export function JobDetail() {
  const { section, c, open } = useOffice()
  const job = c.jobs.find((j) => section === `assignment:${j.id}`)
  return (
    <>
      <button type="button" onClick={() => open('performance')}>
        Team reports
      </button>
      {job ? <Report j={job} /> : <p>Assignment unavailable.</p>}
    </>
  )
}
export function Progress() {
  const { c, e, section, open, send } = useOffice()
  if (section === 'work')
    return (
      <Checklist>{(job) => (job.stage === 'approval' ? <Decision j={job} /> : <Report j={job} />)}</Checklist>
    )
  const planned = schedules(c).filter((s) => section === 'history' || s.owner === e.id)
  const jobs = section === 'history' ? [...c.jobs].reverse() : workFor(c, e.id)
  if (section === 'decision') {
    const j = c.jobs.find((j) => j.stage === 'approval')
    return j ? (
      <Decision j={j} />
    ) : (
      <section>
        Decision recorded.{' '}
        <button type="button" onClick={() => open('progress')}>
          View result
        </button>
      </section>
    )
  }
  return (
    <>
      {section !== 'history' && (
        <section>
          <p>{e.charter}</p>
          {e.kind === 'ai' && <ReportLink />}
          <details>
            <summary>Personality and access</summary>
            <p>{e.personality}</p>
            <p>{e.kind === 'human' ? 'Account owner' : modelName(e.model, c.models)}</p>
          </details>
          {e.kind === 'ai' && (
            <button type="button" onClick={() => send({ type: 'pause', id: e.id, value: !e.paused })}>
              <Glyph name={e.paused ? 'resume' : 'pause'} /> {e.paused ? 'Resume' : 'Pause'} employee
            </button>
          )}
        </section>
      )}
      <ScheduledTasks items={planned} />
      {jobs.length ? (
        jobs.map((j) => <Report key={j.id} j={j} />)
      ) : planned.length ? null : (
        <section>
          No assignments yet.
          <p>
            <button type="button" onClick={() => open('assign')}>
              Assign work…
            </button>
          </p>
        </section>
      )}
    </>
  )
}

export function Assignment() {
  const { c, section, group } = useOffice()
  if (section === 'assign' && !c.example) return <TaskAssignment key={group.join(',')} />
  return <InventoryAssignment />
}

function TaskAssignment() {
  const { c, e, send, select, group, open } = useOffice()
  const staff = roster(c).filter((p) => p.kind === 'ai')
  const [owner, choose] = useState(group[0] ?? (e.kind === 'ai' ? e.id : (staff[0]?.id ?? '')))
  const [brief, edit] = useDraft('assign/task')
  const [review, request] = useState(false)
  const [reviewer, check] = useState('')
  const [sending, busy] = useState(false)
  const many = group.length > 1
  const recipients = many ? group : review && reviewer ? [owner, reviewer] : [owner]
  const people = recipients.map((id) => staff.find((p) => p.id === id))
  const missing = people.some((p) => !p)
  const offlineEmployee = people.find((p) => p && (p.model === offline || !c.models.includes(p.model)))
  const [profile, repeat] = useState<number>()
  const repeating = !many && !review && profile !== undefined
  const timing = useCalendar(c.zone, repeating)
  const changed = repeating && profile !== people[0]?.revision
  const invalid =
    repeating && (changed || timing.next === undefined || privateContent(brief) || people[0]?.paused)
  const ready = !invalid && !missing && !offlineEmployee && (!review || !!reviewer)
  if (c.reviewOnly) return <section>This backup is read-only.</section>
  if (!staff.length)
    return (
      <section>
        <p>Hire an employee to assign work.</p>
        <button type="button" onClick={() => open('hire')}>
          <Glyph name="add" /> Hire employee…
        </button>
      </section>
    )
  const choices = (exclude?: string) =>
    staff
      .filter((p) => p.id !== exclude)
      .map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} · {p.roles[0]} · {p.id}
        </option>
      ))
  return (
    <>
      <Heading>Assign work</Heading>
      <form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (!desktop || !ready || sending || !brief.trim()) return
          const command: Command =
            repeating && timing.next !== undefined
              ? { type: 'scheduleTask', owner, profile, brief, calendar: timing.calendar, next: timing.next }
              : review
                ? {
                    type: 'write',
                    owner,
                    reviewer,
                    brief,
                    title: brief
                      .trim()
                      .replace(/^@save\/[^\n]+\n/, '')
                      .trim()
                      .split(/\r?\n/)[0]
                      .slice(0, 96)
                      .toWellFormed(),
                  }
                : { type: 'task', owner, brief, ...(many && { others: group.slice(1) }) }
          busy(true)
          try {
            if (await send(command)) {
              edit('')
              select(owner, 'progress')
            }
          } finally {
            busy(false)
          }
        }}
      >
        {many ? (
          <p>
            <strong>Assign to</strong>{' '}
            {people.map((p) => (p ? `${p.name} (${p.id})` : 'Unavailable')).join(', ')} · One task each
          </p>
        ) : (
          <label>
            Assign to
            <select
              aria-label="Assign to"
              value={owner}
              required
              onChange={(ev) => {
                choose(ev.target.value)
                repeat(undefined)
                check('')
              }}
            >
              {!people[0] && (
                <option value={owner} disabled>
                  Choose an employee
                </option>
              )}
              {choices()}
            </select>
          </label>
        )}
        <label>
          Task
          <textarea
            rows={7}
            required
            maxLength={4000}
            value={brief}
            onChange={(ev) => edit(ev.target.value)}
          />
        </label>
        {desktop && !many && !review && (
          <label>
            <input
              type="checkbox"
              checked={repeating}
              disabled={!people[0]}
              onChange={(ev) => repeat(ev.target.checked ? people[0]?.revision : undefined)}
            />{' '}
            Repeat
          </label>
        )}
        {repeating && (
          <>
            <CalendarFields value={timing} />
            {changed && (
              <p role="alert">The employee changed. Check their profile and select Repeat again.</p>
            )}
            {people[0]?.paused && <p>Resume this employee before scheduling.</p>}
            {privateContent(brief) && <p role="alert">Remove credentials before scheduling.</p>}
          </>
        )}
        {!many && !repeating && (staff.length > 1 || review) && (
          <>
            <label>
              <input
                type="checkbox"
                checked={review}
                onChange={(ev) => {
                  request(ev.target.checked)
                  check('')
                }}
              />{' '}
              Request a review
            </label>
            {review && (
              <label>
                Reviewer
                <select
                  aria-label="Reviewer"
                  required
                  value={people[1] ? reviewer : ''}
                  onChange={(ev) => check(ev.target.value)}
                >
                  <option disabled value="">
                    Choose a reviewer
                  </option>
                  {choices(owner)}
                </select>
              </label>
            )}
          </>
        )}
        {!desktop ? (
          <p>Open the desktop app to connect a model and assign work.</p>
        ) : missing ? (
          <p>Select an active employee.</p>
        ) : (
          offlineEmployee && (
            <div>
              <p>{offlineEmployee.name} needs a model to work on this task.</p>
              {c.models.length ? (
                <button type="button" onClick={() => select(offlineEmployee.id, 'manage')}>
                  Manage {offlineEmployee.name}…
                </button>
              ) : (
                <button type="button" onClick={() => open('connections')}>
                  Server Rack…
                </button>
              )}
            </div>
          )
        )}
        <button type="submit" className="primary" disabled={!desktop || !ready || !brief.trim() || sending}>
          <Glyph name={repeating ? 'refresh' : 'assign'} /> {repeating ? 'Schedule task' : 'Assign now'}
        </button>
      </form>
    </>
  )
}
