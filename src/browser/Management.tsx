import { useState } from 'react'
import { writingTokens } from '../core/budget'
import { checklist } from '../core/checklist'
import { canRetryDispatch } from '../core/management'
import type { Dispatch, Policy } from '../core/managementTypes'
import { mandates } from '../core/organization'
import { canHoldObjective, rankLabel, rankOf } from '../core/ranks'
import { offline, roster } from '../core/team'
import type { Company } from '../core/types'
import { desktop } from './client'
import { Glyph } from './Glyph'
import Organization from './Organization'
import { Heading, modelName, useOffice, when } from './shared'

const name = (c: Company, id: string) => c.employees.find((p) => p.id === id)?.name ?? id
const writable = (c: Company) => desktop && !c.example && !c.reviewOnly

function MeetingPermission({ policy }: { policy: Policy }) {
  const { send } = useOffice()
  const label = policy.allowMeetings ? 'Turn off meetings' : 'Allow meetings'
  return (
    <details>
      <summary>Change meeting permission</summary>
      <p>
        Managers can invite participants after a task finishes or gets blocked. Each meeting uses up to eight
        additional AI turns.
      </p>
      <p>
        Changing this permission replaces the objective and ends its open reviews, staffing approvals and
        manager-led meetings. Wait for them to finish to keep them.
      </p>
      <button
        type="button"
        onClick={() =>
          send({
            type: 'management',
            scope: policy.scope,
            manager: policy.manager,
            objective: policy.objective,
            guidance: policy.guidance,
            enabled: true,
            allowMeetings: !policy.allowMeetings,
          })
        }
      >
        {label}
      </button>
    </details>
  )
}

function Mandate() {
  const { c, open, send, error } = useOffice()
  const latest = mandates(c)
  const active = [...latest.values()].filter((p) => p.enabled)
  const company = latest.get('')
  const [team, chooseTeam] = useState(false)
  const scoped = team || !!company?.enabled
  const [lead, selectLead] = useState('')
  const managers = roster(c).filter(
    (e) => e.kind === 'ai' && !e.paused && e.model !== offline && c.models.includes(e.model),
  )
  const choices = managers.filter(
    (e) =>
      canHoldObjective(rankOf(c, e.id), scoped ? 'team' : 'company') &&
      (!scoped || !latest.get(e.id)?.enabled),
  )
  const selectedLead = scoped && choices.some((e) => e.id === lead) ? lead : ''
  const prior = scoped ? (selectedLead ? latest.get(selectedLead) : undefined) : company
  return (
    <>
      <Heading>Management · {active.length ? 'On' : 'Off'}</Heading>
      <section>
        {active.map((p) => (
          <details key={p.revision} open={active.length === 1}>
            <summary>
              <span>
                {p.scope === 'team' ? 'Team' : 'Company'} · {name(c, p.manager)} · {p.manager}
              </span>
              {' · '}
              <small>{p.allowMeetings ? 'Meetings on' : 'Meetings off'}</small>
            </summary>
            <p>{p.objective}</p>
            <p>
              <small>
                Enabled {when(p.at)} by {name(c, p.author)}
              </small>
            </p>
            {managers.some((e) => e.id === p.manager && e.revision === p.profile)
              ? writable(c) && <MeetingPermission policy={p} />
              : !c.reviewOnly && (
                  <p role="alert">
                    Manager unavailable or profile changed. Resume this manager or disable the objective and
                    review it before enabling it again.
                  </p>
                )}
            {writable(c) && (
              <button
                type="button"
                onClick={() =>
                  send({
                    type: 'management',
                    manager: p.manager,
                    objective: p.objective,
                    scope: p.scope,
                    enabled: false,
                  })
                }
              >
                Disable management
              </button>
            )}
          </details>
        ))}
        {!writable(c) ? (
          <p>
            {c.reviewOnly
              ? 'This backup is read-only.'
              : 'Use a desktop company with a connected model to enable management.'}
          </p>
        ) : (
          <>
            <small>
              One manager reviews each finished or blocked assignment. The closest supervisor with a Team
              objective takes priority over the Company objective.
            </small>
            {managers.length ? (
              <form
                key={`${c.id}/${c.management?.length ?? 0}`}
                onSubmit={(ev) => {
                  ev.preventDefault()
                  const fields = new FormData(ev.currentTarget)
                  const objective = String(fields.get('objective')).trim()
                  if (!objective) return error('Describe what you want the manager to achieve.')
                  void send({
                    type: 'management',
                    scope: scoped ? 'team' : 'company',
                    manager: String(fields.get('manager')),
                    objective,
                    enabled: true,
                    allowMeetings: fields.has('meetings'),
                  })
                }}
              >
                <label>
                  Scope
                  <select
                    aria-label="Scope"
                    value={scoped ? 'team' : 'company'}
                    onChange={(ev) => {
                      chooseTeam(ev.target.value === 'team')
                      selectLead('')
                    }}
                  >
                    <option value="company" disabled={company?.enabled}>
                      Company
                    </option>
                    <option value="team">Team</option>
                  </select>
                </label>
                {choices.length ? (
                  <>
                    <label>
                      Manager
                      <select
                        key={String(scoped)}
                        aria-label="Manager"
                        name="manager"
                        onChange={(ev) => selectLead(ev.target.value)}
                        required
                        defaultValue={
                          scoped
                            ? selectedLead
                            : choices.some((e) => e.id === company?.manager)
                              ? company?.manager
                              : ''
                        }
                      >
                        <option value="" disabled>
                          Choose a manager…
                        </option>
                        {choices.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.id} · {rankLabel[rankOf(c, p.id)]} · {p.roles[0]} ·{' '}
                            {modelName(p.model)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Standing objective
                      <textarea
                        key={scoped ? selectedLead : 'company'}
                        aria-label="Standing objective"
                        name="objective"
                        rows={3}
                        maxLength={1200}
                        required
                        defaultValue={scoped ? (c.teamBriefs?.[selectedLead] ?? '') : company?.objective}
                        placeholder="Review this week’s priorities and follow up on blockers."
                      />
                    </label>
                    <label>
                      <input
                        key={scoped ? selectedLead : 'company'}
                        name="meetings"
                        type="checkbox"
                        defaultChecked={prior ? !!prior.allowMeetings : true}
                      />{' '}
                      Allow meetings with task participants
                    </label>
                    <small>A meeting shares the agenda and outcome for up to eight turns.</small>
                    <button type="submit">Enable management</button>
                  </>
                ) : (
                  <small>
                    {scoped
                      ? 'Choose an active manager or executive without a Team objective. Change rank in Organization above.'
                      : 'A Company objective needs an active specialist, manager or executive.'}
                  </small>
                )}
              </form>
            ) : (
              <button type="button" onClick={() => open('hire')}>
                <Glyph name="add" /> Hire…
              </button>
            )}
            <details>
              <summary>Permissions and usage</summary>
              <p>
                Managers can write notes, ask for input or escalate. Check decisions against the evidence.
                Staffing proposals follow PRL.csv. A direct task can return one answer to the manager for a
                final decision. Each turn reserves {writingTokens.toLocaleString()} tokens, including retries.
              </p>
              <p>
                Disabling an objective stops its pending reviews, replies and manager-called meetings. History
                stays available.
              </p>
              <button type="button" onClick={() => open('connections')}>
                Server Rack · Models and budget
              </button>
            </details>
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
  const pending = new Set(
    checklist(c)
      .filter((item) => item.kind === 'escalation' && !item.done)
      .map((item) => item.id),
  )
  const decisions = entries.filter((d) => d.kind === 'judgment').reverse()
  const responses = new Map(
    entries.filter((d) => d.kind !== 'judgment' && d.parent).map((d) => [d.parent, d]),
  )
  return (
    <>
      <Organization />
      <Mandate />
      <Heading>Decision history</Heading>
      {!decisions.length && <section>No management decisions yet.</section>}
      {decisions.map((d) => {
        const job = c.jobs.find((j) => j.id === d.work)
        const status =
          d.stage === 'blocked' ? 'Blocked' : job?.kind === 'task' ? 'Result returned' : 'Completed'
        const policy = c.management?.find((p) => p.revision === d.policy)
        const response = responses.get(d.id)
        const answer = c.responses?.find((r) => r.dispatch === d.id)
        return (
          <section key={d.id}>
            <strong>
              {d.work} · {job?.title}
            </strong>
            <small>
              {status} · {when(d.observed)}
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
              pending.has(d.id) &&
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
