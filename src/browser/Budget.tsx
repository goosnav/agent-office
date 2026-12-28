import { useEffect, useState } from 'react'
import {
  admission,
  budgetState,
  replyTokens,
  sizeOf,
  stockTokens,
  taskTokens,
  writingTokens,
} from '../core/budget'
import { meetingQueue } from '../core/meetings'
import { estimate, hireAllowance } from '../core/staffingBudget'
import { assignee } from '../core/work'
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
  const hires = hireAllowance(c, at)
  const waiting = []
  for (const j of c.jobs) {
    if (j.lease || (j.stage !== 'prepare' && j.stage !== 'review')) continue
    const review = j.stage === 'review'
    const e = c.employees.find((e) => e.id === assignee(j))
    if (e?.kind !== 'ai' || e.model === offline || e.paused) continue
    const result = admission(state, sizeOf(j, e.model), review, e.model)
    if (!result.ok) waiting.push({ id: j.id, ...result })
  }
  for (const m of [...c.memos, ...(c.dispatches ?? [])]) {
    if (m.state !== 'waiting') continue
    const result = admission(state, 'author' in m ? replyTokens(m) : writingTokens, false, m.model)
    if (!result.ok) waiting.push({ id: m.id, ...result })
  }
  for (const { id, result } of meetingQueue(c, at, state)) {
    if (!result.ok) waiting.push({ id, ...result })
  }
  const scope = limits.apiOnly ? 'API ' : ''
  const amounts = [
    ['Confirmed today', state.spent],
    ['Tokens held against limits', state.held],
    [`${scope}Daily remainder`, state.remaining],
    [`${scope}Reserved for reviews`, state.reserve],
    [`${scope}Burst remaining`, state.burst],
    [`${scope}Ordinary tokens available now`, state.available],
  ] as const
  return (
    <>
      <Heading>Company token budget</Heading>
      <section>
        {!c.reviewOnly && (
          <label className="row">
            <input
              type="checkbox"
              checked={!!c.initiative}
              onChange={(ev) => send({ type: 'initiative', enabled: ev.target.checked })}
            />
            Independent work · Startup briefings and hourly idle reviews use model calls.
          </label>
        )}
        {limits.apiOnly && (
          <p>
            Only billed APIs draw from these limits. Local and CLI plan usage is tracked separately. Provider
            quotas still apply.
          </p>
        )}
        <dl>
          {amounts.map(([label, n]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{n.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
        <p>
          {state.usage.input.toLocaleString()} in · {state.usage.output.toLocaleString()} out · Estimated API
          spend {estimate(state)}
        </p>
        <p>
          Manager hires · {hires.used} approved · {hires.pending} pending · {hires.limit} total allowed
        </p>
        <p>
          Tokens reset at midnight UTC. The hiring limit never resets automatically. Usage and pending holds
          follow this company across restarts. Local rules use no tokens.
        </p>
        {state.unresolved.length > 0 && (
          <details>
            <summary>Pending receipts · {state.unresolved.length}</summary>
            {state.unresolved.map((t) => (
              <p key={t.lease}>
                {t.work} · {t.running ? 'running' : 'usage unknown'} ·{' '}
                {t.limited ? `${t.tokens.toLocaleString()} held` : 'tracking only'}
              </p>
            ))}
            {state.held > 0 && <p>Held tokens count against limits until the original receipt arrives.</p>}
          </details>
        )}
        {waiting.length > 0 && (
          <details open>
            <summary>Waiting for capacity · {waiting.length}</summary>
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
              const input = data.get('input')
              const output = data.get('output')
              if (!!input !== !!output) return show('Enter both API rates or leave both empty.')
              setSaving(true)
              try {
                const saved = await send({
                  type: 'budget',
                  apiOnly: !data.has('allModels'),
                  daily: Number(data.get('daily')),
                  reserve: Number(data.get('reserve')),
                  burst: Number(data.get('burst')),
                  hours: Number(data.get('hours')),
                  managerHires: Number(data.get('managerHires')),
                  apiRates: input && output ? { input: Number(input), output: Number(output) } : null,
                })
                if (saved) show('Limits saved. Existing usage and holds still count.')
              } finally {
                setSaving(false)
              }
            }}
          >
            <label>
              <input
                type="checkbox"
                name="allModels"
                defaultChecked={!limits.apiOnly}
                disabled={c.reviewOnly || saving}
              />
              Also limit local and CLI plan models
            </label>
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
            <label>
              Manager hires across all teams
              <input
                type="number"
                name="managerHires"
                min={0}
                max={63}
                required
                defaultValue={hires.limit}
                disabled={c.reviewOnly || saving}
              />
            </label>
            <small>
              Cumulative, including past hires. Set to zero to block new manager hires. For limited models,
              allow one task turn per covered employee in the ordinary budget.
            </small>
            <details>
              <summary>API planning rates</summary>
              <p>
                Company average USD per million tokens. Required for managers hiring API employees. Changes
                apply to future calls. Estimates exclude CLI plans and are separate from provider billing.
              </p>
              {(['input', 'output'] as const).map((key) => (
                <label key={key}>
                  {key === 'input' ? 'Input' : 'Output'} USD per million
                  <input
                    type="number"
                    name={key}
                    min={0}
                    max={100000}
                    step="any"
                    defaultValue={limits.apiRates?.[key] ?? ''}
                    disabled={c.reviewOnly || saving}
                  />
                </label>
              ))}
            </details>
            <small>
              Ordinary capacity refills continuously at{' '}
              {((limits.daily - limits.reserve) / limits.hours).toLocaleString()} tokens per hour. Only
              independent reviews can use the protected reserve.
            </small>
            <p>
              For limited models, a task reserves up to {taskTokens.toLocaleString()} tokens per turn.
              Reviewed writing reserves up to {writingTokens.toLocaleString()}.
              {(c.workflows.length > 0 || c.jobs.some((j) => !j.kind)) && (
                <> Local inventory checks reserve up to {stockTokens.toLocaleString()}.</>
              )}{' '}
              Confirmed receipts release unused capacity.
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
