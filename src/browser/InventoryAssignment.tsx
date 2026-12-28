import { useEffect, useRef, useState } from 'react'
import { file, inventory, sample } from '../core/inventory'
import { inventoryPath } from '../core/portable'
import { savedTarget } from '../core/targets'
import { offline, roster } from '../core/team'
import type { Command } from '../core/types'
import { download } from './backup'
import { catalog, desktop } from './client'
import { Glyph } from './Glyph'
import { attempt, Heading, modelName, useDraft, useOffice } from './shared'

export default function InventoryAssignment() {
  const { c, e, section, send, select, error, group: selected, copies: duplicate, open } = useOffice()
  const group = section === 'assign' ? selected : []
  const copies = section === 'assign' && duplicate
  const publish = section === 'publish'
  const w = publish ? c.workflows.at(-1) : undefined
  const staff = roster(c).filter((p) => p.kind === 'ai')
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
  const participants = copies ? group.filter((id) => id !== reviewer) : [owner]
  const models = [...participants, reviewer].map((id) => staff.find((p) => p.id === id)?.model)
  const unavailable = models.includes(undefined)
  const turns = models.filter((m) => m && m !== offline).length
  const options = staff.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name} · {p.id} · {modelName(p.model)}
    </option>
  ))
  const command: Command = publish
    ? { type: 'publish', ...field, time, weekdays, ...(linked && { library: path }) }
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
      <Heading>{publish ? 'Publish inventory workflow' : 'Inventory'}</Heading>
      <form
        onSubmit={async (ev) => {
          ev.preventDefault()
          if (reading || unavailable || owner === reviewer) return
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
        {!publish && (
          <button type="button" onClick={() => open('publish')}>
            Publish inventory workflow…
          </button>
        )}
        <label>
          Assignment
          <input required value={title} onChange={(ev) => N(ev.target.value)} />
        </label>
        <label>
          Prepare
          <select
            value={staff.some((p) => p.id === owner) ? owner : ''}
            onChange={(ev) => O(ev.target.value)}
          >
            {unavailable && (
              <option value="" disabled>
                Choose an employee
              </option>
            )}
            {options}
          </select>
        </label>
        <label>
          Check
          <select
            value={staff.some((p) => p.id === reviewer) ? reviewer : ''}
            onChange={(ev) => R(ev.target.value)}
          >
            {unavailable && (
              <option value="" disabled>
                Choose an employee
              </option>
            )}
            {options}
          </select>
        </label>
        {canLink && (
          <label>
            <input type="checkbox" checked={linked} onChange={(ev) => link(ev.target.checked)} /> Read from
            Library on each run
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
            <small>Use a path inside this company’s library folder. Preview reads the current file.</small>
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
        {group.length > 1 && (
          <p>{copies ? `${participants.length} copies` : `One job with ${group.length} participants`}</p>
        )}
        <p>{turns ? `${turns} model steps per pass` : 'Local rules only · no AI'} · No purchases</p>
        {preview && (
          <p>
            Dry run · {preview.message} Publishing creates a new version. Existing jobs keep their version.
          </p>
        )}
        <button type="submit" className="primary" disabled={reading || unavailable || owner === reviewer}>
          {!publish && <Glyph name="assign" />}{' '}
          {publish ? (preview ? 'Publish' : 'Preview workflow') : 'Assign now'}
        </button>
        {owner === reviewer && <p>Choose a separate reviewer.</p>}
      </form>
    </>
  )
}
