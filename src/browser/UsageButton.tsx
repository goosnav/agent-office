import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiEstimate, combineUsage, type Usage, usageLabel, usageSummary } from '../core/usage'
import BusinessData from './BusinessData'
import { companies } from './client'
import { Glyph } from './Glyph'
import { Icon, useOffice } from './shared'
import './usage.css'

const title = 'Usage and reports'
const local = (u: Usage) => u.input + u.output - u.plan - u.priced - u.unpriced
const rows: [string, (u: Usage) => number | string, boolean?][] = [
  ['Confirmed tokens', (u) => u.input + u.output, true],
  ['Input', (u) => u.input, true],
  ['Output', (u) => u.output, true],
  ['Local models', local],
  ['CLI plans', (u) => u.plan],
  ['API with rates', (u) => u.priced],
  ['API without rates', (u) => u.unpriced],
  ['Missing receipts', (u) => u.missing],
  ['Est. API spend', apiEstimate, true],
]

function UsageDialog({ current, close }: { current: Usage; close: () => void }) {
  const { c, open } = useOffice()
  const dialog = useRef<HTMLDialogElement>(null)
  const [others, setOthers] = useState<Usage | null>()
  useEffect(() => {
    dialog.current?.showModal()
    let active = true
    companies()
      .then((list) => {
        if (!active) return
        const live = list.filter((s) => !s.example && !s.reviewOnly && s.id !== c.id)
        setOthers(combineUsage(live.map((s) => s.usage)))
      })
      .catch(() => {
        if (active) setOthers(null)
      })
    return () => {
      active = false
    }
  }, [c.id])
  const all = others && (c.example || c.reviewOnly ? others : combineUsage([others, current]))
  return createPortal(
    <dialog
      ref={dialog}
      className="usageDialog"
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onClose={close}
    >
      <div className="titlebar">
        <Icon name="chimera" />
        {title}
        <button type="button" className="fw-close" aria-label="Close" onClick={() => dialog.current?.close()}>
          ×
        </button>
      </div>
      <div className="dialogBody">
        <table className="usageTotals" aria-label="AI usage">
          <thead>
            <tr>
              <th scope="col">All-time AI usage</th>
              <th scope="col">{c.name}</th>
              <th scope="col">All companies</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, value, always]) => {
              if (!always && !value(current) && !(all && value(all))) return null
              return (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{value(current).toLocaleString()}</td>
                  <td>{all ? value(all).toLocaleString() : others === null ? '—' : '…'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {others === null && <small role="alert">Could not load totals for all companies.</small>}
        {(current.missing > 0 || !!all?.missing) && (
          <small>Calls without a receipt are excluded. Held tokens are reservations.</small>
        )}
        <details className="usageNotes">
          <summary>How usage is counted</summary>
          <p>
            Employee calls count once a receipt arrives, including failed calls. Each API estimate uses the
            company’s USD rates at the time of the call. Partial estimates omit calls with missing rates or
            receipts. CLI plans and local models count toward tokens only.
          </p>
          <p>
            All companies includes paused companies and excludes demos and read-only backups. Imported working
            copies include their earlier history. Reopen to refresh the other companies.
          </p>
          {c.example && <p>Simulated purchases · ${(c.spent / 100).toFixed(2)}</p>}
          <button
            type="button"
            onClick={() => {
              dialog.current?.close()
              open('connections')
            }}
          >
            Server Rack
          </button>
        </details>
        <BusinessData />
      </div>
    </dialog>,
    document.body,
  )
}

export default function UsageButton() {
  const { c } = useOffice()
  const [visible, show] = useState(false)
  const current = useMemo(() => usageSummary(c), [c])
  const label = usageLabel(current)
  return (
    <>
      <button
        type="button"
        className="usageButton"
        aria-haspopup="dialog"
        aria-label={`${title} · ${label}`}
        title={`${title} · ${c.name} · ${label} all time`}
        onClick={() => show(true)}
      >
        <Glyph name="progress" />
        <span>{label}</span>
      </button>
      {visible && <UsageDialog current={current} close={() => show(false)} />}
    </>
  )
}
