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
import { companyLabel, type OpenCompany, savedCompany, Setup } from './Setup'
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
  setup = false,
}: {
  open: OpenCompany
  issues: CompanyIssue[]
  setup?: boolean
}) {
  const [list, replace] = useState<Summary[]>()
  const [issues, setIssues] = useState(initialIssues)
  const [dialog, show] = useState<'New company' | 'Open backup' | undefined>(
    setup ? 'New company' : undefined,
  )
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
  if (closed) return <div className="window ended">Runner closed. Open Agent Office again to resume.</div>
  const saved = list?.filter(savedCompany) ?? []
  const working = saved.filter((c) => !c.reviewOnly)
  const pendingStop = issues.some((i) => i.pendingStop)
  const canStop = pendingStop || working.some((c) => c.background && !c.paused)
  async function setActive(item: Summary, activate: boolean) {
    await send({
      company: item.id,
      expected: item.revision,
      request: uuid(),
      command: activate ? { type: 'play', bootstrap: desktop } : { type: 'pause', value: true },
    })
  }
  async function toggleAll() {
    if (canStop) {
      await stopAll()
      return
    }
    // Pin the visible set and revisions. A new company or a concurrent stop
    // in another tab must never be overwritten by a stale activation.
    const results = await Promise.allSettled(working.map((item) => setActive(item, true)))
    const failed = results.flatMap((result, index) =>
      result.status === 'rejected' ? [companyLabel(working[index], working)] : [],
    )
    if (failed.length) notice(`Could not activate ${failed.join(', ')}. Check each company and retry.`)
  }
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
          <strong>Agent Office · Companies</strong>
          {desktop && (
            <button
              type="button"
              className="fw-close"
              title="Quit runner"
              aria-label="Quit runner"
              disabled={busy}
              onClick={() => {
                if (
                  !confirm(
                    'Quit the local runner? This interrupts active turns and suspends all schedules until relaunch.',
                  )
                )
                  return
                void action(async () => {
                  await quit()
                  close(true)
                })
              }}
            >
              ×
            </button>
          )}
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
          {(working.length > 0 || pendingStop) && (
            <button
              type="button"
              className={canStop ? 'danger' : 'activateAll'}
              disabled={busy}
              onClick={() => action(toggleAll)}
              title={
                canStop
                  ? 'Stop work in all companies'
                  : 'Activate background work in all listed working companies'
              }
            >
              <Glyph name={canStop ? 'stop' : 'resume'} /> {canStop ? 'Stop all' : 'Activate all'}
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
          ) : !saved.length && !issues.length ? (
            <p>No companies yet. Create one or open a backup.</p>
          ) : (
            saved.map((item) => {
              const label = companyLabel(item, list)
              const playable = !item.reviewOnly && !item.example
              const playing = playable && item.background && !item.paused
              const state = item.reviewOnly
                ? 'Read only'
                : item.paused
                  ? 'Stopped'
                  : playing
                    ? 'Active'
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
                        {playable && <span className="homeUsage">{usageLabel(item.usage)}</span>}
                      </small>
                    </span>
                  </button>
                  {playable && (
                    <button
                      type="button"
                      className="homeRun"
                      disabled={busy || (pendingStop && !playing)}
                      title={playing ? 'Stop company' : 'Activate background work'}
                      aria-label={(playing ? 'Stop ' : 'Activate ') + label}
                      onClick={() => action(() => setActive(item, !playing))}
                    >
                      <Glyph name={playing ? 'stop' : 'resume'} />
                      {playing ? 'Stop' : 'Activate'}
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
        {working.length > 0 && (
          <div className="homeInfo">
            <strong>All companies · {usageLabel(combineUsage(working.map((c) => c.usage)))}</strong>
            {desktop && (
              <small>Activation can start model calls. Manage independent work in Server Rack.</small>
            )}
          </div>
        )}
      </section>
      {list && dialog && (
        <Setup start={dialog} list={list} open={open} close={() => show(undefined)} startup={setup} />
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
