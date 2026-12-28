import { useEffect, useState } from 'react'
import type { MetricsView } from '../core/metrics'
import { desktop, metrics, openLibraryFolder } from './client'
import { Glyph } from './Glyph'
import { Icon, useOffice } from './shared'
import './businessData.css'

export default function BusinessData() {
  const { c } = useOffice()
  if (!desktop || c.reviewOnly || c.example) return null
  return <Reports key={c.id} company={c.id} />
}

function Reports({ company }: { company: string }) {
  const [data, replace] = useState<MetricsView>()
  const [error, notice] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    if (revision > 0) notice('')
    let done = false
    let timer: number
    async function read() {
      try {
        const report = await metrics(company)
        if (!done) replace(report)
      } catch (err) {
        if (!done) replace({ rows: [], errors: [(err as Error).message] })
      }
      if (!done) timer = window.setTimeout(read, 15000)
    }
    void read()
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [company, revision])
  return (
    <section className="businessData">
      <div className="row">
        <strong className="space">Company reports</strong>
        <button
          type="button"
          title="Open library/metrics"
          onClick={async () => {
            notice('')
            try {
              await openLibraryFolder(company, 'metrics')
            } catch (err) {
              notice((err as Error).message)
            }
          }}
        >
          <Icon name="folder-open" /> Metrics
        </button>
        <button
          type="button"
          aria-label="Refresh reports"
          title="Refresh reports"
          onClick={() => refresh((n) => n + 1)}
        >
          <Glyph name="refresh" />
        </button>
      </div>
      {error && <small role="alert">{error}</small>}
      {data?.errors.map((text) => (
        <small key={text} role="alert">
          {text}
        </small>
      ))}
      {!!data?.rows.length && (
        <div className="businessRows">
          {data.rows.map((row) => (
            <details key={JSON.stringify(row)}>
              <summary>
                <span>
                  {row.metric}{' '}
                  <small>
                    {row.period} · {row.source}
                  </small>
                </span>
                <b>
                  {row.value.toLocaleString(undefined, { maximumSignificantDigits: 15 })} {row.unit}
                </b>
              </summary>
              <small>
                {row.author ? `${row.author} · ${row.work} · ` : ''}library/{row.file} ·{' '}
                {new Date(row.modified).toLocaleString()}
              </small>
            </details>
          ))}
        </div>
      )}
      <details className="usageNotes">
        <summary>How to add reports</summary>
        <p>Drop a CSV in library/metrics or point a scheduled export there. Use one row per figure.</p>
        <code>
          period,metric,value,unit,source
          <br />
          2026-11,Revenue,15231.56,USD,Shopify
        </code>
        <p>
          For an employee report, choose Assign, check Request a review and begin the task with{' '}
          <code>@save/metrics</code> on its own line. Ask for this CSV layout and provide the source. Reviewed
          figures appear here after approval.
        </p>
      </details>
    </section>
  )
}
