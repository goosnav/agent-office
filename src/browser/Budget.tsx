import { useEffect, useState } from 'react'
import { admission, budgetState, sizeOf, stockTokens, writingTokens } from '../core/budget'
import { offline } from '../core/team'
import { Heading, useOffice, when } from './shared'

const fields = [
  ['daily', 'Daily tokens'],
  ['reserve', 'Reserved for independent reviews'],
  ['burst', 'Maximum ordinary burst'],
  ['hours', 'Hours to refill the daily ordinary allocation'],
] as const

export default function Budget() {
  const { c, send } = useOffice()
  const [at, setTime] = useState(() => Date.now())
  const [saving, setSaving] = useState(false)
  const [message, show] = useState('')
  useEffect(() => {
    if (c.example) return
    const timer = setInterval(() => setTime(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [c.example])
  if (c.example) return null
  const state = budgetState(c, at)
  const { limits } = state
  const waiting = []
  for (const j of c.jobs) {
    if (j.lease || (j.stage !== 'prepare' && j.stage !== 'review')) continue
    const review = j.stage === 'review'
    const e = c.employees.find((e) => e.id === (review ? j.reviewer : j.owner))
    if (!e || e.model === offline || e.paused) continue
    const result = admission(state, sizeOf(j, e.model), review)
    if (!result.ok) waiting.push({ id: j.id, ...result })
  }
  for (const m of [...c.memos, ...(c.dispatches ?? [])]) {
    if (m.state !== 'waiting') continue
    const result = admission(state, writingTokens)
    if (!result.ok) waiting.push({ id: m.id, ...result })
  }
  const amounts = [
    ['Confirmed today', state.spent],
    ['Pending receipts', state.pending],
    ['Daily remainder', state.remaining],
    ['Reserved for reviews', state.reserve],
    ['Burst remaining', state.burst],
    ['Ordinary tokens available now', state.available],
  ] as const
  return (
    <>
      <Heading>Company token budget</Heading>
      <section>
        <dl>
          {amounts.map(([label, n]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{n.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
        <p>
          Resets at midnight UTC. Usage and pending holds follow this company across restarts. Local rules use
          no tokens.
        </p>
        {state.unresolved.length > 0 && (
          <details>
            <summary>Pending receipts · {state.unresolved.length}</summary>
            {state.unresolved.map((t) => (
              <p key={t.lease}>
                {t.work} · {t.tokens.toLocaleString()} held · {t.running ? 'running' : 'usage unknown'}
              </p>
            ))}
            <p>Unknown usage remains reserved until the original receipt arrives.</p>
          </details>
        )}
        {waiting.length > 0 && (
          <details open>
            <summary>Waiting for tokens · {waiting.length}</summary>
            {waiting.map((t) => (
              <p key={t.id}>
                <strong>{t.id}</strong> · {t.reason}{' '}
                {t.eligibleAt !== undefined && `Next check ${when(t.eligibleAt)}.`}
              </p>
            ))}
          </details>
        )}
        <details open={waiting.some((t) => t.eligibleAt === undefined)}>
          <summary>{c.reviewOnly ? 'Token limits' : 'Adjust token limits…'}</summary>
          <form
            key={`${c.id}/${c.budget?.length ?? 0}`}
            onInput={() => show('')}
            onSubmit={async (e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              setSaving(true)
              try {
                const saved = await send({
                  type: 'budget',
                  daily: Number(data.get('daily')),
                  reserve: Number(data.get('reserve')),
                  burst: Number(data.get('burst')),
                  hours: Number(data.get('hours')),
                })
                if (saved) show('Limits saved. Existing usage and holds still count.')
              } finally {
                setSaving(false)
              }
            }}
          >
            {fields.map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  name={key}
                  min={key === 'hours' ? 1 : 0}
                  max={key === 'hours' ? 24 : 10_000_000}
                  required
                  defaultValue={limits[key]}
                  disabled={c.reviewOnly || saving}
                />
              </label>
            ))}
            <small>
              Ordinary capacity refills continuously at{' '}
              {((limits.daily - limits.reserve) / limits.hours).toLocaleString()} tokens per hour. Only
              independent reviews can use the protected reserve.
            </small>
            <p>
              Each stock turn holds up to {stockTokens.toLocaleString()} tokens. Writing and questions hold up
              to {writingTokens.toLocaleString()}. Confirmed receipts release unused capacity.
            </p>
            {!c.reviewOnly && (
              <button type="submit" disabled={saving}>
                Save limits
              </button>
            )}
          </form>
        </details>
        {message && <p role="status">{message}</p>}
      </section>
    </>
  )
}
