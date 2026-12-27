import { sameItem } from '../core/targets'
import { Heading, useOffice, when } from './shared'

export default function Targets() {
  const { c, send } = useOffice()
  const targets = c.targets ?? []
  const active = targets.filter(
    (t) => t.units !== undefined && targets.findLast((it) => sameItem(it, t)) === t,
  )
  return (
    <>
      <Heading>Inventory defaults</Heading>
      <section>
        {!active.length && <p>Save a target in My work to reuse it for that item and location.</p>}
        {!!active.length && (
          <p>
            Changes restart pending checks that use this default. Completed reports and explicit targets keep
            their original figures.
          </p>
        )}
        {active.map((t) => (
          <form
            key={t.version}
            onSubmit={async (ev) => {
              ev.preventDefault()
              const units = Number(new FormData(ev.currentTarget).get('units'))
              await send({ type: 'reviseTarget', version: t.version, units })
            }}
          >
            <strong>
              {t.sku} · {t.location}
            </strong>
            <p>
              v{t.version} · {t.author} · {t.work} · {t.source} · {when(t.at)}
            </p>
            {!c.reviewOnly ? (
              <>
                <label>
                  Target units
                  <input type="number" name="units" min={0} max={999999999} defaultValue={t.units} required />
                </label>
                <button type="submit">Correct target</button>
                <button type="button" onClick={() => send({ type: 'reviseTarget', version: t.version })}>
                  Remove default
                </button>
              </>
            ) : (
              <p>{t.units} units</p>
            )}
          </form>
        ))}
        {!!targets.length && (
          <details>
            <summary>Target history · {targets.length}</summary>
            {[...targets].reverse().map((t) => (
              <p key={t.version}>
                v{t.version} · {t.sku} · {t.location} ·{' '}
                {t.units === undefined ? 'Removed' : `${t.units} units`} · {when(t.at)} · {t.author} ·{' '}
                {t.work} · {t.source}
              </p>
            ))}
          </details>
        )}
      </section>
    </>
  )
}
