import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ChecklistCommand, type ChecklistItem, checklist } from '../core/checklist'
import { portableLimits } from '../core/portable'
import type { Job } from '../core/types'
import { ApprovalDecision } from './Approvals'
import { download } from './backup'
import { desktop } from './client'
import { Glyph } from './Glyph'
import { Heading, Icon, useOffice, when } from './shared'
import './checklist.css'

const reminders: Record<string, string> = {
  target: 'Needs a target',
  approval: 'Review purchase',
  blocked: 'Blocked',
  complete: 'Review result',
  escalate: 'Decision requested',
  question: 'Question for you',
  pending: 'Approval needed',
  unknown: 'Review delivery',
}

function reminderTitle(item: ChecklistItem) {
  if (item.kind === 'question') return 'Continue without an answer and notify the employee.'
  const action = item.done ? 'Reopen' : 'Mark complete'
  const recipient = item.employee ? ` and notify ${item.employee}` : ''
  return `${action}${recipient}. The request stays unchanged.`
}

function Reply({ item, sent }: { item: ChecklistItem; sent: () => void }) {
  const { c, send } = useOffice()
  const [body, write] = useState('')
  const [file, choose] = useState<File>()
  const [issue, warn] = useState('')
  const [busy, wait] = useState(false)
  const recipient = c.employees.find((e) => e.id === item.employee)
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault()
        if (busy) return
        wait(true)
        warn('')
        try {
          let attachment: { name: string; text: string } | undefined
          if (file) {
            if (file.size > portableLimits.note) return warn('Choose a file up to 128 KiB.')
            const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
              await file.arrayBuffer(),
            )
            attachment = { name: file.name, text }
          }
          const command = ChecklistCommand.safeParse({
            type: 'checklist',
            key: item.key,
            action: 'respond',
            body,
            attachment,
          })
          if (!command.success)
            return warn('Use plain text and a nonempty file with a simple name, free of credentials.')
          if (await send(command.data)) sent()
        } catch {
          warn('Choose a readable UTF-8 text file.')
        } finally {
          wait(false)
        }
      }}
    >
      <strong>
        To {recipient?.name} · {item.employee}
      </strong>
      <label>
        Your response
        <textarea
          rows={3}
          disabled={busy}
          maxLength={1200}
          value={body}
          onChange={(ev) => write(ev.target.value)}
        />
      </label>
      <label>
        Attach file
        <input
          disabled={busy}
          type="file"
          accept=".txt,.md,.csv"
          onChange={(ev) => {
            choose(ev.target.files?.[0])
            warn('')
          }}
        />
      </label>
      <small>
        {item.kind === 'question'
          ? 'Your answer and a file excerpt go to this employee’s model. Keep secrets out.'
          : 'One .txt, .md or .csv up to 128 KiB. This note can guide future work. Keep secrets out.'}
      </small>
      {issue && <p role="alert">{issue}</p>}
      <button type="submit" className="primary" disabled={busy || (!body.trim() && !file)}>
        <Glyph name="mail" /> Send response
      </button>
    </form>
  )
}

type JobView = (job: Job) => ReactNode

function Details({ item, close, jobView }: { item: ChecklistItem; close: () => void; jobView: JobView }) {
  const { c, open, send } = useOffice()
  const [responding, respond] = useState(false)
  const exit = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const editable = !c.reviewOnly && item.kind !== 'approval'
  const job = item.kind === 'job' && c.jobs.find((j) => j.id === item.id)
  const approval = item.kind === 'approval' && c.approvals?.find((a) => a.id === item.id)
  useEffect(() => exit.current?.focus({ preventScroll: true }), [])
  function toggle(value: boolean) {
    respond(value)
    content.current?.scrollTo(0, 0)
  }
  return (
    <article className="checkDetails" aria-label="Work details">
      <div className="row checkActions">
        <button
          type="button"
          className="iconButton checkBack"
          aria-label="Back to list"
          title="Back to list"
          onClick={close}
          ref={exit}
        >
          <Icon name="back" />
        </button>
        {editable && item.employee && (
          <button
            type="button"
            className="checkReply"
            aria-label={responding ? 'Cancel' : 'Respond'}
            aria-expanded={responding}
            onClick={() => toggle(!responding)}
          >
            <Glyph name={responding ? 'remove' : 'mail'} /> <span>{responding ? 'Cancel' : 'Respond'}</span>
          </button>
        )}
        {editable && (
          <>
            <button
              type="button"
              className="checkToggle"
              aria-label={item.kind === 'question' ? 'Skip' : item.done ? 'Reopen' : 'Mark complete'}
              title={reminderTitle(item)}
              onClick={() =>
                send({ type: 'checklist', key: item.key, action: item.done ? 'reopen' : 'complete' })
              }
            >
              {item.done ? <Glyph name="refresh" /> : <Icon name="check" />}
              <span>{item.kind === 'question' ? 'Skip' : item.done ? 'Reopen' : 'Mark complete'}</span>
            </button>
            {item.kind !== 'question' && (
              <button
                type="button"
                className="iconButton"
                aria-label="Delete"
                title="Delete from My work"
                onClick={() => {
                  if (
                    confirm(
                      `Delete this reminder${item.employee ? ` and notify ${item.employee}` : ''}? The request and its history will stay available.`,
                    )
                  )
                    void send({ type: 'checklist', key: item.key, action: 'remove' })
                }}
              >
                <Icon name="trash" />
              </button>
            )}
          </>
        )}
        {approval && <strong>Approval · {item.id}</strong>}
      </div>
      <div className="checkContent" ref={content}>
        {item.kind === 'question' && (
          <section>
            <strong>{item.title}</strong>
            <p>{item.body}</p>
            <button type="button" onClick={() => open(`assignment:${item.work}`)}>
              Inspect {item.work}
            </button>
          </section>
        )}
        {responding && <Reply item={item} sent={() => toggle(false)} />}
        {!!item.replies.length && (
          <section>
            {item.replies.map((reply) => {
              const attachment = c.memos.find((m) => m.id === reply.memo)?.attachment
              return (
                <details key={reply.memo}>
                  <summary>Your response · {when(reply.at)}</summary>
                  <pre>{reply.body}</pre>
                  {attachment && (
                    <button type="button" onClick={() => download(attachment.name, attachment.text)}>
                      <Icon name="download" /> Download {attachment.name}
                    </button>
                  )}
                </details>
              )
            })}
          </section>
        )}
        {job && jobView(job)}
        {approval && <ApprovalDecision item={approval} editable={desktop && !c.reviewOnly && !c.example} />}
        {item.kind === 'escalation' && (
          <section>
            <strong>{item.title}</strong>
            <p>{item.body}</p>
            <div className="row">
              <button type="button" onClick={() => open(`assignment:${item.work}`)}>
                Inspect {item.work}
              </button>
              <button type="button" onClick={() => open('management')}>
                Management
              </button>
            </div>
          </section>
        )}
      </div>
    </article>
  )
}

export default function Checklist({ children }: { children: JobView }) {
  const { c, open, send } = useOffice()
  const [selected, select] = useState('')
  const rows = checklist(c)
  const current = rows.find((row) => row.key === selected)
  const previous = useRef<HTMLButtonElement>(null)
  function close() {
    select('')
    requestAnimationFrame(() => previous.current?.focus({ preventScroll: true }))
  }
  return (
    <div className="checklist">
      <fieldset
        className="checkGrid"
        aria-label="Checklist"
        data-open={!!current}
        onKeyDown={(ev) => {
          if (ev.key === 'Escape' && current) {
            ev.stopPropagation()
            ev.preventDefault()
            close()
          }
        }}
      >
        <div className="checkListPane">
          <div className="checkListTop">
            <Heading>My work</Heading>
            {((desktop && !c.example && !c.reviewOnly) || !!c.approvals?.length) && (
              <button type="button" onClick={() => open('approvals')}>
                Approvals
              </button>
            )}
          </div>
          <div className="checkRows">
            {!rows.length && (
              <section>
                You’re caught up.
                <button type="button" onClick={() => open('assign')}>
                  Assign work…
                </button>
              </section>
            )}
            {rows.map((item) => (
              <div className="checkRow" key={item.key} data-done={item.done} data-selected={current === item}>
                {item.kind === 'question' ? (
                  <Glyph name="mail" />
                ) : item.kind === 'approval' ? (
                  <Icon name="file" />
                ) : (
                  <input
                    type="checkbox"
                    checked={item.done}
                    aria-label={item.done ? `Reopen ${item.id}` : `Mark ${item.id} complete`}
                    title={reminderTitle(item)}
                    disabled={c.reviewOnly}
                    onChange={() =>
                      send({ type: 'checklist', key: item.key, action: item.done ? 'reopen' : 'complete' })
                    }
                  />
                )}
                <button
                  type="button"
                  className="entry"
                  aria-expanded={current === item}
                  aria-label={`${item.id} · ${item.title}`}
                  onClick={(ev) => {
                    previous.current = ev.currentTarget
                    select(current === item ? '' : item.key)
                  }}
                >
                  <strong>{item.title}</strong>
                  <small>
                    {item.id} · {item.done ? 'Checked' : reminders[item.stage]}
                  </small>
                </button>
              </div>
            ))}
          </div>
        </div>
        {current && <Details key={current.key} item={current} jobView={children} close={close} />}
      </fieldset>
    </div>
  )
}
