import { writingTokens } from '../core/budget'
import { canRetryDispatch } from '../core/management'
import type { Dispatch } from '../core/managementTypes'
import { offline, roster } from '../core/team'
import type { Company } from '../core/types'
import { desktop } from './client'
import { Glyph } from './Glyph'
import Organization from './Organization'
import { Heading, modelName, useOffice, when } from './shared'

const name = (c: Company, id: string) => c.employees.find((p) => p.id === id)?.name ?? id
const writable = (c: Company) => desktop && !c.example && !c.reviewOnly

function Mandate() {
  const { c, open, send, error } = useOffice()
  const policy = c.management?.at(-1)
  const managers = roster(c).filter(
    (p) => p.kind === 'ai' && !p.paused && p.model !== offline && c.models.includes(p.model),
  )
  const active = policy?.enabled
  const manager = managers.find((p) => p.id === policy?.manager)
  function disable() {
    if (!policy) return
    void send({ type: 'management', manager: policy.manager, objective: policy.objective, enabled: false })
  }
  return (
    <>
      <Heading>Management · {active ? 'On' : 'Off'}</Heading>
      <section>
        {active && (
          <>
            <strong>
              {name(c, policy.manager)} · {policy.manager}
            </strong>
            <p>{policy.objective}</p>
            {policy.allowMeetings && <small>Meetings with task participants enabled.</small>}
            <small>
              Enabled {when(policy.at)} by {name(c, policy.author)}
            </small>
            {writable(c) && (
              <button type="button" onClick={disable}>
                Disable management
              </button>
            )}
          </>
        )}
        {active &&
          !managers.some((e) => e.id === policy.manager && e.revision === policy.profile) &&
          !c.reviewOnly && (
            <p role="alert">
              Manager unavailable or profile changed. Resume this employee or disable management and review
              the objective before enabling it again.
            </p>
          )}
        {c.reviewOnly ? (
          <p>This backup is read-only.</p>
        ) : !desktop || c.example ? (
          <p>Use a desktop company with a connected model to enable management.</p>
        ) : (
          <>
            <p>
              The manager reviews assignments as they finish or become blocked. They can leave a note,
              interview a participant, message a teammate, request an analysis or ask you for a decision.
            </p>
            <small>
              Check decisions against the linked evidence. Small models can miss instructions or misread
              quantities.
            </small>
            <small>
              Staffing proposals follow PRL.csv. Each reviewer uses one turn. Each turn reserves{' '}
              {writingTokens.toLocaleString()} tokens, including manual retries.
            </small>
            {active ? (
              <small>
                {!manager && 'Manager unavailable. '}
                Disabling stops pending reviews, replies and manager-called meetings. History stays available.
              </small>
            ) : managers.length ? (
              <form
                key={`${c.id}/${policy?.revision ?? 0}`}
                onSubmit={(event) => {
                  event.preventDefault()
                  const fields = new FormData(event.currentTarget)
                  const manager = String(fields.get('manager'))
                  const objective = String(fields.get('objective')).trim()
                  if (!objective) return error('Describe what you want the manager to achieve.')
                  void send({
                    type: 'management',
                    manager,
                    objective,
                    enabled: true,
                    allowMeetings: fields.has('meetings'),
                  })
                }}
              >
                <label>
                  Manager
                  <select aria-label="Manager" name="manager" required defaultValue={manager?.id ?? ''}>
                    <option value="" disabled>
                      Choose a manager…
                    </option>
                    {managers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.id} · {p.roles[0]} · {modelName(p.model)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Standing objective
                  <textarea
                    name="objective"
                    rows={4}
                    maxLength={1200}
                    required
                    defaultValue={policy?.objective}
                    placeholder="Keep West stocked. Ask a teammate to investigate missing figures."
                  />
                </label>
                <label>
                  <input name="meetings" type="checkbox" /> Allow meetings with task participants
                </label>
                <small>
                  Speakers choose the next person for up to eight turns. A group shares its agenda and task
                  outcome.
                </small>
                <button type="submit">Enable management</button>
              </form>
            ) : (
              <>
                <p>
                  Choose an active AI employee with a connected model. Local rules cannot manage the team.
                </p>
                <button type="button" onClick={() => open('hire')}>
                  <Glyph name="add" /> Hire…
                </button>
              </>
            )}
            <button type="button" onClick={() => open('connections')}>
              Server Rack · Models and budget
            </button>
          </>
        )}
      </section>
    </>
  )
}

function Message({ entry: d }: { entry: Dispatch }) {
  const { c, send } = useOffice()
  const recipient = d.recipient ? name(c, d.recipient) : ''
  const action = {
    hire: `Requested a hire · ${d.recipient}`,
    dismiss: `Requested dismissal of ${recipient}`,
    hold: 'No further action',
    meeting: recipient ? `Called a review with ${recipient}` : 'Called a team meeting',
    escalate: 'Asked you for a decision',
    delegate: `Requested analysis from ${recipient}`,
    interview: `Interview question for ${recipient}`,
    message: `Message to ${recipient}`,
  }
  const replies = {
    judgment: 'Review',
    analysis: `Reply to ${recipient}`,
    interview: `Interview answer to ${recipient}`,
  }
  const label = d.action ? action[d.action] : replies[d.kind]
  const pending = d.state === 'waiting' || d.state === 'running'
  return (
    <>
      <p>
        <strong>{name(c, d.employee)}</strong> · {label}
        {d.state !== 'complete' && ` · ${d.state}`}
      </p>
      {d.body && <pre>{d.body}</pre>}
      {d.staffingError && <p role="alert">{d.staffingError}</p>}
      {d.failure && <p>{d.failure}</p>}
      <small>
        {d.id} · {modelName(d.model)} · {when(d.updated)}
      </small>
      {writable(c) && pending && (
        <button type="button" onClick={() => send({ type: 'cancelDispatch', id: d.id })}>
          Stop
        </button>
      )}
      {writable(c) && (d.state === 'failed' || d.state === 'canceled') && canRetryDispatch(c, d) && (
        <button type="button" onClick={() => send({ type: 'retryDispatch', id: d.id })}>
          Retry
        </button>
      )}
    </>
  )
}

export default function Management() {
  const { c, open } = useOffice()
  const entries = c.dispatches ?? []
  const decisions = entries.filter((d) => d.kind === 'judgment').reverse()
  const responses = new Map(entries.filter((d) => d.parent).map((d) => [d.parent, d]))
  return (
    <>
      <Organization />
      <Mandate />
      <Heading>Decision history</Heading>
      {!decisions.length && <section>No management decisions yet.</section>}
      {decisions.map((d) => {
        const job = c.jobs.find((j) => j.id === d.work)
        const policy = c.management?.find((p) => p.revision === d.policy)
        const response = responses.get(d.id)
        const answer = c.responses?.find((r) => r.dispatch === d.id)
        return (
          <section key={d.id}>
            <strong>
              {d.work} · {job?.title}
            </strong>
            <small>
              {d.stage === 'blocked' ? 'Blocked' : 'Completed'} · {when(d.observed)}
            </small>
            <Message entry={d} />
            {response && <Message entry={response} />}
            {answer ? (
              <>
                <p>
                  <strong>{name(c, answer.author)}</strong> · Owner response
                </p>
                <pre>{answer.body}</pre>
                <small>{when(answer.at)}</small>
              </>
            ) : (
              d.action === 'escalate' &&
              writable(c) && (
                <button type="button" onClick={() => open('work')}>
                  Respond in My work
                </button>
              )
            )}
            <details>
              <summary>Sources and objective</summary>
              <p>
                <strong>Result</strong> · {d.outcome}
              </p>
              <p>
                <strong>Objective</strong> · {policy?.objective}
              </p>
              {d.evidence.map((id) => {
                const file = c.files.find((f) => f.id === id)
                return file ? (
                  <details key={id}>
                    <summary>
                      {file.name} · {id}
                    </summary>
                    <small>
                      {name(c, file.author)} · {when(file.at)}
                    </small>
                    <pre>{file.body}</pre>
                  </details>
                ) : (
                  <p key={id}>{id} · Source unavailable</p>
                )
              })}
            </details>
            <button type="button" onClick={() => open(`assignment:${d.work}`)}>
              Open assignment
            </button>
          </section>
        )
      })}
    </>
  )
}
