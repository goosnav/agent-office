import { useEffect, useRef, useState } from 'react'
import type { Summary } from '../core/transaction'
import { combineUsage, usageLabel } from '../core/usage'
import {
  companies,
  type CompanyIssue,
  companyIssues,
  desktop,
  quit,
  removeCompany,
  send,
  snapshot,
  stopAll,
  uuid,
} from './client'
import { Glyph } from './Glyph'
import { companyLabel, type OpenCompany, Setup } from './Setup'
import { Icon } from './shared'
import './home.css'

function DeleteCompany({
  label,
  cancel,
  confirm,
}: {
  label: string
  cancel: () => void
  confirm: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    box.current?.showModal()
  }, [])
  return (
    <dialog className="window deleteCompany" aria-label="Delete company" ref={box} onCancel={cancel}>
      <div className="titlebar">
        <Icon name="trash" /> Delete company
      </div>
      <div className="dialogBody">
        <strong>Delete {label}?</strong>
        <p>
          Work will stop and all open tabs will leave this company.{' '}
          {desktop
            ? 'The database and any workspace will move to a hidden .deleted- folder in your companies directory.'
            : 'This permanently removes the company and its files from this browser.'}
        </p>
        <div className="row">
          <span className="space" />
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="danger" type="button" onClick={confirm}>
            Delete company
          </button>
        </div>
      </div>
    </dialog>
  )
}

export function Home({
  open,
  issues: initialIssues,
  initial,
}: {
  open: OpenCompany
  issues: CompanyIssue[]
  initial?: 'Open company' | 'New company'
}) {
  const [list, replace] = useState<Summary[]>()
  const [issues, setIssues] = useState(initialIssues)
  const [dialog, show] = useState<'Open company' | 'New company' | 'Open backup' | undefined>(initial)
  const [target, choose] = useState<Summary>()
  const [error, notice] = useState('')
  const [busy, setBusy] = useState(false)
  const [closed, close] = useState(false)
  useEffect(() => {
    document.title = 'Companies · Agent Office'
    if (busy || closed) return
    let stale = false
    let timer: number
    async function refresh() {
      try {
        const [items, failures] = await Promise.all([companies(), companyIssues()])
        if (!stale) {
          replace(items)
          setIssues(failures)
        }
      } catch (err) {
        if (!stale) notice((err as Error).message)
      }
      if (!stale) timer = window.setTimeout(refresh, 2000)
    }
    void refresh()
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [busy, closed])
  async function action(run: () => Promise<void>) {
    if (busy) return
    notice('')
    setBusy(true)
    try {
      await run()
    } catch (err) {
      notice((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const stop = () =>
    action(async () => {
      await stopAll()
      notice('All companies paused.')
    })
  if (closed) return <div className="window ended">Runner closed. Open Agent Office again to resume.</div>
  const active = list?.filter((c) => !c.example && !c.reviewOnly) ?? []
  return (
    <>
      <section
        className="window companyHome"
        style={dialog ? { display: 'none' } : undefined}
        aria-label="Company home"
        aria-busy={busy}
      >
        <div className="titlebar">
          <Icon name="chimera" />
          <strong>Agent Office</strong>
          <span className="space" />
          Companies
        </div>
        <div className="homeBar">
          <button
            className="primary"
            type="button"
            disabled={busy || !list}
            onClick={() => show('New company')}
          >
            <Glyph name="add" /> New company…
          </button>
          <button type="button" disabled={busy || !list} onClick={() => show('Open backup')}>
            <Icon name="folder-open" /> Open backup…
          </button>
          <span className="space" />
          {(active.length > 0 || issues.some((i) => i.pendingStop)) && (
            <button type="button" className="danger" disabled={busy} onClick={stop}>
              <Glyph name="stop" /> Stop all
            </button>
          )}
        </div>
        <div className="homeList">
          {issues.map((issue) => (
            <p role="alert" key={issue.id}>
              <strong>{issue.id}.sqlite</strong>
              <br />
              {issue.message}
            </p>
          ))}
          {!list ? (
            <p>Loading…</p>
          ) : !list.length && !issues.length ? (
            <p>No companies yet. Create one or open a backup.</p>
          ) : (
            list.map((item) => {
              const label = companyLabel(item, list)
              const playable = !item.reviewOnly && !item.example
              const playing = playable && item.background && !item.paused
              const state = item.reviewOnly
                ? 'Read only'
                : item.paused
                  ? 'Paused'
                  : playing
                    ? 'Background on'
                    : 'While open'
              return (
                <div className="homeRow" key={item.id}>
                  <button
                    type="button"
                    className="homeOpen"
                    disabled={busy}
                    onClick={() =>
                      action(async () => {
                        const next = await snapshot(item.id)
                        if (next) open(next, await companies())
                      })
                    }
                    aria-label={`Open ${label}`}
                  >
                    <Icon name={item.reviewOnly ? 'file' : 'building'} />
                    <span>
                      <strong>{label}</strong>
                      <small>
                        {item.folder && !label.startsWith(item.folder) ? `${item.folder} · ` : ''}
                        <b data-playing={playing || undefined}>{state}</b>
                        {playable ? ` · ${usageLabel(item.usage)}` : ''}
                      </small>
                    </span>
                  </button>
                  {playable && (
                    <button
                      type="button"
                      className="homeRun"
                      disabled={busy}
                      title={playing ? 'Pause company' : 'Run in the background'}
                      aria-label={(playing ? 'Pause ' : 'Play ') + label}
                      onClick={() =>
                        action(async () => {
                          await send({
                            company: item.id,
                            expected: item.revision,
                            request: uuid(),
                            command: playing ? { type: 'pause', value: true } : { type: 'play' },
                          })
                        })
                      }
                    >
                      <Glyph name={playing ? 'pause' : 'resume'} />
                      {playing ? 'Pause' : 'Play'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Delete ${label}`}
                    title="Delete company…"
                    onClick={() => choose(item)}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              )
            })
          )}
        </div>
        {error && !issues.some((i) => i.message === error) && <p role="alert">{error}</p>}
        <div className="homeInfo">
          {active.length > 0 && (
            <div>
              <strong>All companies · {usageLabel(combineUsage(active.map((c) => c.usage)))}</strong>
              <small>
                Play runs queued and scheduled work while{' '}
                {desktop
                  ? 'the desktop runner is on.'
                  : 'an Agent Office tab stays open. Only local rules run here.'}
              </small>
            </div>
          )}
          {desktop && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                action(async () => {
                  await quit()
                  close(true)
                })
              }
            >
              Quit runner
            </button>
          )}
        </div>
      </section>
      {list && dialog && (
        <Setup start={dialog} list={list} open={open} close={() => show(undefined)} startup={!!initial} />
      )}
      {target && (
        <DeleteCompany
          label={`${companyLabel(target, list ?? [])} · ${target.folder ?? target.id.slice(0, 8)}`}
          cancel={() => choose(undefined)}
          confirm={() => {
            choose(undefined)
            void action(async () => notice(await removeCompany(target)))
          }}
        />
      )}
    </>
  )
}
