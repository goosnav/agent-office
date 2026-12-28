import { useEffect, useRef, useState } from 'react'
import { file, inventory, sample } from '../core/inventory'
import { inventoryPath } from '../core/portable'
import { citation, item, savedTarget } from '../core/targets'
import { offline, person, roster } from '../core/team'
import type { Artifact, Command, Job } from '../core/types'
import { isOpen } from '../core/work'
import { download } from './backup'
import Catalog from './Catalog'
import Checklist from './Checklist'
import { catalog, desktop, workspace } from './client'
import { Glyph } from './Glyph'
import { ReportLink } from './Performance'
import { attempt, Heading, Icon, modelName, stages, useDraft, useOffice, when, workFor } from './shared'

const hasContent = (f: Artifact) => f.name !== 'inventory.csv' || !!f.body

function Document({ item }: { item: Artifact }) {
  const { c } = useOffice()
  return (
    <details className="file">
      <summary>
        <Icon name="file" /> {item.name} · {item.id}
      </summary>
      <p>
        {c.employees.find((e) => e.id === item.author)?.name} · {when(item.at)}
      </p>
      <pre>{item.body}</pre>
      <p className="digest">SHA-256 · {item.digest}</p>
      <button type="button" onClick={() => download(item.name, item.body)}>
        <Icon name="download" /> Download {item.name}
      </button>
    </details>
  )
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
        {list.length === 0
          ? 'No files yet.'
          : list
              .slice()
              .reverse()
              .map((f) => <Document item={f} key={f.id} />)}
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
          <strong>
            {j.lease
              ? 'Working'
              : j.kind === 'writing' && j.stage === 'complete'
                ? 'Draft accepted by AI'
                : stages[j.stage]}
          </strong>{' '}
          · {when(j.updated)}
        </p>
        <p>{j.reason}</p>
        <p>
          {c.employees.find((p) => p.id === j.owner)?.name} →{' '}
          {c.employees.find((p) => p.id === j.reviewer)?.name}
          {j.workflow ? ` · Workflow v${j.workflow}` : ''}
        </p>
        {j.targetVersion && (
          <p>
            {citation(c, j)}{' '}
            <button type="button" onClick={() => open('library')}>
              View defaults
            </button>
          </p>
        )}
        {j.report && file(c, j.report).name === 'stock.csv' && (
          <dl>
            {['Item', 'Location', 'Available', 'Incoming', 'Target', 'Shortfall'].map((label, i) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{file(c, j.report).body.split('\n')[1]?.split(',')[i]}</dd>
              </div>
            ))}
          </dl>
        )}
        {c.files
          .filter((f) => hasContent(f) && (f.work === j.id || f.id === j.source))
          .reverse()
          .map((f) => (
            <Document key={f.id} item={f} />
          ))}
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
        {j.stage === 'blocked' &&
          j.kind === 'writing' &&
          !j.result &&
          c.turns.filter((t) => t.work === j.id).length <= (j.report ? 3 : 2) && (
            <button type="button" onClick={() => send({ type: 'retryWriting', id: j.id })}>
              Retry writing
            </button>
          )}
        {j.stage === 'blocked' && j.kind !== 'writing' && (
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
              const reason = prompt('Stop this request and its handoff? Enter a reason for the veto.')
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
                {t.employee} · {modelName(t.model)} · {t.status}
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
                  <p>Model output · only figures are checked</p>
                  <pre>{t.response}</pre>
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
            <p>
              {e.kind === 'human'
                ? 'Account owner'
                : `${modelName(e.model)} · Assigned sources only. No external writes.`}
            </p>
          </details>
          {e.kind === 'ai' && (
            <button type="button" onClick={() => send({ type: 'pause', id: e.id, value: !e.paused })}>
              <Glyph name={e.paused ? 'resume' : 'pause'} /> {e.paused ? 'Resume' : 'Pause'} employee
            </button>
          )}
        </section>
      )}
      {jobs.length ? (
        jobs.map((j) => <Report key={j.id} j={j} />)
      ) : (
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
  const { c, e, section, send, select, error, group, copies, open } = useOffice()
  const publish = section === 'publish'
  const w = publish ? c.workflows.at(-1) : undefined
  const staff = roster(c).filter((p) => p.kind === 'ai')
  const [mode, choose] = useState('stock')
  const [owner, O] = useState(w?.owner ?? group[0] ?? (e.kind === 'ai' ? e.id : staff[0]?.id))
  const [reviewer, R] = useState(
    w?.reviewer ??
      staff.find((p) => p.id !== owner && !group.includes(p.id))?.id ??
      staff.find((p) => p.id !== owner)?.id ??
      '',
  )
  const [csv, C] = useDraft(
    `${section}/csv`,
    w && !w.library ? file(c, w.source).body : c.example ? sample : '',
  )
  const [target, T] = useDraft(`${section}/units`, String(w?.target ?? (c.example ? 12 : '')))
  const [title, N] = useDraft(`${section}/title`, w?.title ?? 'Stock check')
  const [brief, B] = useDraft(`${section}/brief`)
  const [time, H] = useState(w?.time ?? '09:00')
  const [weekdays, W] = useState(w?.weekdays ?? false)
  const canLink = publish && desktop && !c.example && !c.reviewOnly
  const [linked, link] = useState(canLink && !!w?.library)
  const [path, setPath] = useState(w?.library ?? '')
  const [trial, setTrial] = useState<{ revision: number; csv: string; message: string }>()
  const [reading, setReading] = useState(false)
  const request = useRef(0)
  const preview = trial?.revision === c.revision ? trial : undefined
  // An earlier file read must not reinstate a preview after a form edit or a company switch.
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  function invalidate() {
    request.current++
    setTrial(undefined)
    setReading(false)
  }
  if (staff.length < 2)
    return (
      <section>
        <p>Choose a preparer and a separate reviewer. Start by hiring two colleagues.</p>
        <button type="button" onClick={() => open('hire')}>
          <Glyph name="add" /> Hire employees…
        </button>
      </section>
    )
  const rows = linked ? (preview?.csv ?? '') : csv
  const field = { owner, reviewer, title, csv: rows, target: target === '' ? undefined : Number(target) }
  const inherited = target === '' && rows ? savedTarget(c, rows) : undefined
  const writing = mode === 'write'
  const participants = copies ? group.filter((id) => id !== reviewer) : [owner]
  const models = [...participants, reviewer].map((id) => person(c, id).model)
  const turns = models.filter((m) => m !== offline).length
  const options = staff.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name} · {p.id} · {modelName(p.model)}
    </option>
  ))
  const command: Command = publish
    ? { type: 'publish', ...field, time, weekdays, ...(linked && { library: path }) }
    : writing
      ? { type: 'write', title, owner, reviewer, brief }
      : { type: 'assign', ...field, collaborators: group, copies }
  async function dryRun() {
    const token = ++request.current
    error('')
    try {
      let text = csv
      if (linked) {
        if (!inventoryPath.safeParse(path).success)
          throw Error('Enter a CSV path relative to Library, such as reference/stock.csv.')
        setReading(true)
        const result = await catalog(c.id, 'library', path.split('/'))
        if (token !== request.current) return
        if (result.text === undefined) throw Error(result.error || 'Choose a CSV file in Library.')
        text = result.text
      }
      const units = field.target ?? savedTarget(c, text)?.units
      const f = inventory(text, units ?? 0)
      const counts = `${f.sku} at ${f.location} · ${f.stock} available · ${f.incoming} incoming`
      const decision =
        units === undefined
          ? 'Request missing target in My work.'
          : `${units} target · ${f.shortage} units short.`
      setTrial({ revision: c.revision, csv: text, message: `${counts} · ${decision}` })
    } catch (err) {
      if (token === request.current) error((err as Error).message)
    } finally {
      if (token === request.current) setReading(false)
    }
  }
  return (
    <>
      <Heading>{publish ? 'Publish workflow' : 'Assign work'}</Heading>
      <form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (reading) return
          if (publish && !preview) {
            await dryRun()
            return
          }
          if (await send(command)) {
            if (publish) open('history')
            else select(owner)
          } else invalidate()
        }}
        onChangeCapture={invalidate}
      >
        {!publish && desktop && !c.example && (
          <label>
            Deliverable
            <select
              value={mode}
              onChange={(ev) => {
                choose(ev.target.value)
                N(ev.target.value === 'write' ? 'Written brief' : 'Stock check')
              }}
            >
              <option value="stock">Stock report · CSV</option>
              <option value="write">AI writing · Text</option>
            </select>
          </label>
        )}
        <label>
          Assignment
          <input required value={title} onChange={(ev) => N(ev.target.value)} />
        </label>
        <label>
          Prepare
          <select value={owner} onChange={(ev) => O(ev.target.value)}>
            {options}
          </select>
        </label>
        <label>
          Check
          <select value={reviewer} onChange={(ev) => R(ev.target.value)}>
            {options}
          </select>
        </label>
        {writing ? (
          <>
            <label>
              Brief and acceptance criteria
              <textarea
                required
                maxLength={4000}
                value={brief}
                rows={7}
                onChange={(ev) => B(ev.target.value)}
              />
            </label>
            <p>Both colleagues need connected models. Review the draft before relying on it.</p>
          </>
        ) : (
          <>
            {canLink && (
              <label>
                <input type="checkbox" checked={linked} onChange={(ev) => link(ev.target.checked)} /> Read
                from Library on each run
              </label>
            )}
            {linked ? (
              <>
                {w?.detached && <p>Preview and publish again to reconnect the CSV on this computer.</p>}
                <label>
                  Library CSV path
                  <input
                    required
                    placeholder="reference/stock.csv"
                    value={path}
                    onChange={(ev) => setPath(ev.target.value)}
                  />
                </label>
                <small>
                  Use a path inside this company’s library folder. Preview reads the current file.
                </small>
              </>
            ) : (
              <label>
                Read-only inventory CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(ev) => {
                    const f = ev.target.files?.[0]
                    if (!f) return
                    const token = request.current
                    attempt(async () => {
                      if (f.size > 200000) throw Error('Use a CSV under 200 KB.')
                      const text = await f.text()
                      if (token === request.current) C(text)
                    }, error)
                  }}
                />
              </label>
            )}
            {(!linked || preview) && (
              <label>
                Source rows
                <textarea
                  aria-label="Source rows"
                  required={!linked}
                  readOnly={linked}
                  value={rows}
                  rows={5}
                  placeholder={sample}
                  onChange={(ev) => C(ev.target.value)}
                />
              </label>
            )}
            <button type="button" onClick={() => download('inventory.csv', sample)}>
              Download CSV example
            </button>
            <p>
              One item and location per file. Repeat the count for each distinct order. Counts expire after 24
              hours.
            </p>
            <label>
              Target units
              <input
                type="number"
                value={target}
                onChange={(ev) => T(ev.target.value)}
                min={0}
                max={999999999}
                placeholder={inherited ? `Use saved target · ${inherited.units}` : 'Ask me in My work'}
              />
            </label>
            {inherited && (
              <p>
                Using {inherited.units} units for {inherited.sku} at {inherited.location} · Library v
                {inherited.version}. Enter a number to override it{publish ? ' for this workflow' : ' once'}.
              </p>
            )}
            {publish && (
              <>
                <label>
                  <input
                    type="checkbox"
                    disabled={!desktop || c.example}
                    checked={weekdays}
                    onChange={(ev) => W(ev.target.checked)}
                  />{' '}
                  Weekdays
                </label>
                <label>
                  Time · {c.zone}
                  <input type="time" required value={time} onChange={(ev) => H(ev.target.value)} />
                </label>
              </>
            )}
          </>
        )}
        {group.length > 1 && (
          <p>{copies ? `${participants.length} copies` : `One job with ${group.length} participants`}</p>
        )}
        <p>{turns ? `${turns} model steps per pass` : 'Local rules only · no AI'} · No purchases</p>
        {preview && (
          <p>
            Dry run · {preview.message} Publishing creates a new version. Existing jobs keep their version.
          </p>
        )}
        <button type="submit" className="primary" disabled={reading || owner === reviewer}>
          {!publish && <Glyph name="assign" />}{' '}
          {publish ? (preview ? 'Publish' : 'Preview workflow') : 'Assign now'}
        </button>
        {owner === reviewer && <p>Choose a separate reviewer.</p>}
      </form>
    </>
  )
}
