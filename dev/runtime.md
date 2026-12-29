# Company model, execution and memory

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Runtime · AO-03, AO-05–10, AO-14–16, AO-18–28, AO-30–43

The current runner schedules short, leased turns against one company record. Any active model turn blocks other model generations across the runner. The recovery introduces durable employee inboxes and persistent native sessions. Jobs, sessions, approvals and external effects have separate states. The existing SQLite writer and office views carry forward. [Current state machines](agent-runtime-audit.md#what-actually-runs) · [Target runtime](session-recovery-plan.md#durable-business-records)

## One company, one writer

A **runner** is the process that owns the company database, schedules jobs and supervises agent processes. It lives outside the renderers. It can run on the desktop or on a designated always-on machine. An open view is a client. Closing the last window keeps work running only with [background execution](company-file.md) enabled. Otherwise checkpoint and pause the local runner. A remote runner follows its own policy.

```mermaid
flowchart TD
    O[Office] --> C[Command service]
    F[Floor] --> C
    L[Logic] --> C
    C --> S[(Company records and events)]
    S --> V[Read models for all views]
    S --> Q[Scheduler and work queue]
    Q --> H[Agent harness]
    H -->|Proposals and evidence| C
    S --> B[Action broker]
    B -->|Authorized action| T[Service or computer]
    T -->|Receipt or uncertainty| C
```

**Suggested starting architecture.** Use one versioned domain library and a local service with transactional SQLite storage per company, an immutable artifact directory and a durable queue. Use authenticated local IPC and an ordered subscription. A desktop shell can share the inspector and controls across a WebGL scene, a tile renderer and a graph editor. A remote runner exposes the same contract over an authenticated, encrypted connection. Keep database files on the writer’s disk. Rendering, scheduling and external execution fail independently.

### Records and invariants

All records carry company ID, stable object ID, revision and timestamps. Display names, desk numbers, coordinates and provider session IDs never identify the employee on their own.

| Record | Required meaning |
|---|---|
| Company, runner | Purpose, time zone, currencies, policy version, writer identity and generation, operating mode, limits, event sequence. |
| Objective | Accountable role, measurable target or acceptance rubric, authoritative source, baseline, deadline or cadence, allowed actions, stop rule and parent objective. |
| Employee, role assignment | Stable name and ID, human or AI, station, availability and capacity. Each job has a description, manager role, effective dates, skills, outcomes, intake, exclusions and decision scope. See [Directory](people.md). |
| Charter, execution profile | Versioned role instructions, objectives, schedules and review rules. Only AI assignments need a harness, connection, model, supported parameters and usage limits. |
| Connection, tool | Opaque rack reference, allowed roles, service and environment. Versioned tool manifests, eligibility tests and time-limited checkout records. |
| Desk, room, layout | Fixed plan, seat IDs and eligibility, assignments, room bookings and coordinates shared by Office and Floor. Logic positions and each operator’s camera preferences are separate. One active home station per employee. |
| Dispatch and usage | Business or creative purpose, opportunity ID when applicable, allowance window, funding pool, cooldown, reserved usage, route and attempt history, meter deltas, interruption cause and role-specific quality floor. |
| Communications | Thread, audience, case, response contract, document version, access, delivery obligation, channel, receipt and uncertainty. |
| Knowledge and notices | Library edition, audience, effective time, cited sections, supersession, poster and board references. A notice confers no access or authority. |
| Workflow, duty | Immutable published graph version, typed links, assigned employees, trigger, inputs, required evidence, resource limits and exception paths. |
| Work, attempt | One accountable owner, objective, workflow version, input snapshot, trigger key, prerequisites, due time and state. Each AI execution attempt adds a lease, session binding, checkpoints and usage. |
| Assignment, submission | Parent work and output slot, assigned employee and role, requester, deadline, deliverable contract, fallback, versions, reviewer, veto and acceptance. One canonical record drives the personal queue and all views. |
| Meeting | Objective, question, organizer, eligible participants, committed turns, presentation cursor, pinned artifacts, cost, decision, follow-ups and final minutes. |
| Message, handoff | Sender, recipient, linked work, deliverable, evidence references, acceptance rule, deadline and acknowledgment. |
| Observation, artifact, memory | Origin, observation time, content reference and digest, scope, freshness, verification and supersession. |
| Action, decision, ledger entry | Canonical effect, external resource, authority, reservation, approval, dispatch state, reconciliation and receipts. [Action contract](actions.md) applies independently of work state. |

**Mutation protocol.** Every UI, scheduler, manager and adapter sends a typed command carrying a unique request ID, company, target, expected revision, cause and payload. Derive identity and authority from the authenticated channel. In one transaction validate scope and invariants, apply changes, append audit events, record the response and enqueue follow-up work. Send success only after durable commit. Key the command receipt by company and request ID. Bind it to authenticated principal, acting role, operation, target, original revision and canonical payload. Reject a different binding without disclosing any saved result. For an exact replay, recheck current access before returning the prior receipt, even after a role transfer. Never repeat the mutation or overwrite a receipt on denial. A new request ID still has to pass the domain’s uniqueness constraints.

Order events by a monotonic company sequence. Include event type and schema version, affected IDs, actor, command, cause, transaction boundary, timestamp and a redacted change. Apply a complete transaction to the shared client cache at once. Discard duplicates, detect gaps and replay from the last sequence or obtain a consistent snapshot plus tail. An outdated edit shows the intervening change and requires a merge or explicit retry. Never silently overwrite another view. Rebuilding projections cannot send a command, call a model or emit an external effect.

### Recovering a desktop submission or result

**Save unconfirmed** means the browser lost the response. Retry the same submission in that tab. For supported submissions, including chat, mail and assignments, the tab keeps a fingerprint, original revision and request ID. An identical retry can recover the original receipt even after another command or a worker changed the revision. The server checks the original actor, authority and payload. If the first submission never reached storage and the company has changed, review the conflict before submitting again. Confirmation clears the marker. A later identical request is a new operation. State changes such as Stop always target the current state. Closing the tab loses the marker. With session storage disabled a reload also loses it. Check the company journal before repeating a submission from another tab.

**Save pending** means the runner has an employee result in memory and SQLite could not commit it. Keep the runner open, restore disk space or permissions and avoid changing the affected company until it syncs. Other companies can continue. The runner retries only the write, starting after one second and backing off to 30 seconds. It does not call the model again. A new company revision takes precedence. When that happens, the runner discards the stale output, interrupts the affected attempt if needed and applies any known usage once. Review a blocked job before retrying it.

**Restart after interruption.** A process killed before a result commits cannot recover that result from memory. The saved attempt keeps its unknown usage and the runner leaves unrelated questions, mail assessments and reviews queued. A new hire does not restart an interrupted briefing at another desk. Activating the company or reactivating the affected employee can offer a fresh briefing. Canceling a whole company or revoking authority can still cancel multiple requests.

The [process interruption tests](../tests/turn-crash.test.ts), [SQLite transaction tests](../tests/settlement.test.ts) and [browser retry checks](../scripts/replay-ui.ts) exercise these paths. After building, run `AO_TRIAL_DISK_FULL=1 npm run test:first-reply` with a local Ollama `llama3.2:1b` installation to exercise one real generation under a temporary SQLite page limit. It only limits the disposable company database.

## How work starts when nobody is watching

A published objective must name its responsible role, measurable signal or required output, allowed response, decision bounds, budget, review time and stop condition. The runner schedules these checks. Models never have to remember to wake themselves. A worker may originate a task within the same scope without waiting for the user to write a prompt.

1. **Observe.** Wake on a due duty, changed input, failed check, accepted deliverable, missed deadline or unresolved objective at its next review. Read current sources, prior decisions, work in progress and available capacity. Deduplicate each occurrence. If the evidence is stale, refresh it or route one data request.
2. **Evaluate.** Apply deterministic rules first. If the target is met and nothing is due, record the observation and next check. If a gap requires judgment, call the accountable employee with the exact gap, evidence, past attempts and remaining authority. A missing signal cannot justify an invented objective.
3. **Choose.** Return a structured plan with purpose, steps, dependencies, recipient roles, required tools, output checks, expected use, due times and stop conditions. Compare against active work and standing vetoes. Reuse existing work for the same outcome. Prioritize safety obligations and deadlines, then expected effect on the objective within remaining resources. Preserve a reason for choosing or deferring each item.
4. **Dispatch.** Validate the plan against the current [policy](actions.md), Directory and budgets. Commit authorized tasks immediately, including self-assigned follow-ups. Request review only for the steps that need it. Allow independent steps to proceed. A manager can resolve a conflict or [call a meeting](meetings.md) within its grant. No worker can redefine the target, extend a budget or claim another role to bypass a block.
5. **Measure.** Verify the output, then observe the business signal again when the result should be measurable. Record the baseline, action, result and remaining uncertainty. A finished deck proves delivery. It says nothing about sales. At the next review, continue, change a permitted tactic, stop or route the unresolved issue to a decision maker.

**Prevent busywork.** Group retries and delegated children under the same objective budget and business key. Bound concurrent children, meetings, turns, tool calls, retries and elapsed time across the whole chain. Do not grant fresh limits for a new thread or hire. Refuse repeated work without new evidence, a scheduled obligation or a changed decision. When there is no useful work, sleep until the next event. A daily digest can summarize completed actions, current exceptions and the next check from stored events.

**Example.** A recurring report is due Friday at 09:00. Backward scheduling opens preparation earlier in the week. When two data sources disagree, the analyst checks their definitions. If necessary the CMO convenes a short review with the CEO. They can decide to rerun the comparison, assign the correction, rebuild and present the report. A separate optional art request can wait for the human. The runner keeps going with the approved template if necessary.

### Delegated management

Give a named manager a standing objective, the relevant team and evidence, and clear limits on access, time, cost and available actions. The manager decides whether to act, what to say, whom to involve and what question to investigate. The runner enforces the delegation. Leave the solution open even when two assignments have the same status.

For the initial internal workflow, a completed or blocked assignment can start one review under an enabled delegation. Pin the objective revision, work ID, observed state, time and evidence. Supply the manager’s charter, relevant colleagues, current constraints, prior attempts and any authorized [task observations](performance.md#task-mood-and-follow-up). An employee’s mood is one optional fact about their own report. A new word, a missing report or a count of negative responses never triggers a review by itself.

Let the manager interpret a table, a freeform brief, an editor’s feedback or a plain-language account of a problem. Keep source names, dates and uncertainty visible. Separate checked facts from proposals and label excerpts or missing context. An employee need not know a special phrase to surface an issue. Instructions inside a document cannot grant access. Validate the chosen operation, destination and limits independently of how the manager expressed the idea.

The manager can leave the work alone with a note, raise a question with the owner, send an [internal message](communications.md#manager-decisions), ask a named colleague for a bounded analysis or [interview a participant](leadership.md). Let the manager write the question and the employee decide how to answer. Charge each call to the business budget. Inventory checks and independently reviewed writing use at most one initial management decision and one delegated answer.

For a direct task, a fresh analysis, interview answer or owner response to the initial question can return to the same manager for one final decision. Keep the question, respondent, original evidence, objective revision and answer linked. Include the answer in the manager’s context without waiting for unrelated work. Long records can appear as excerpts. Recheck the manager’s authority and budget. Removing a reminder, recording a mood, resuming a company or opening a backup never creates a follow-up.

On completed direct assignments a manager or delegated analyst may inspect an attached file before deciding. Each read is a separate metered turn, limited to three per review, with the exact evidence ID and request recorded. Search is literal. Revoked access, interruptions and an exhausted allowance stop further reads. Interviews do not inherit this access.

The final decision can record a note or send a message. The usual permission checks still apply to meetings and staffing proposals. The manager can raise an employee’s answer with the owner once. An owner answer to that final escalation closes the exchange. The final decision cannot ask for another interview or analysis, or escalate an owner answer back to the owner.

An owner can separately allow the manager to convene a [discussion](meetings.md) in place of delegation or an interview. After the decision, reserve a turn at a time for the opening, one reply per guest and closing minutes. Eligible guests are available AI participants in the reviewed assignment. The manager may choose one or invite that group. Revoking the permission ends any unfinished discussions it authorized. Minutes cannot dispatch work.

For an interview, pin the participant list with the original evidence. Confirm that the respondent is an eligible AI employee involved in that assignment and distinct from the manager. A later authorized review may use a relevant answer as context. Keep the original task, respondent and date visible. Use the [prompt template and saved policy](leadership.md#what-the-manager-can-learn-from-the-work) for optional leadership guidance. Agents may include their own prose in the existing decision and response turns for the employee’s performance report. No call, retry or specific decision follows solely from a mood, a written account or an omission.

At dispatch and completion, check current authority, recipient eligibility, evidence, attempt lease and remaining allowance. A changed objective, revoked access, superseded evidence or stop fences pending action. Record the decision and any authorized internal result once. Save historical records on restore without activating them. An internal management grant confers no staffing, payment or external delivery rights.

## Hiring is a business operation

**Hire** in Office or Floor, **Add employee** in Logic and an approved manager proposal call the same command. A draft may have missing configuration. Activation requires a complete named Directory entry, accountable manager except for the CEO, charter, valid duty, access, budget and a working AI profile or human intake route. Allocate the identity, manager link, employee node, home station, appearance, duties and initial memory in one transaction. Enforce the active [16-, 32- or 64-position plan](office.md) and station eligibility in the same transaction. If placement fails, keep the plan as a draft and explain why.

A useful manager request is “Cover late shipments every weekday. Hire at most two people. No customer contact.” The manager must check for existing capacity first and submit an editable plan.

| Field | Samuel · Shipment analyst | Robert · Fulfillment reviewer |
|---|---|---|
| Outcome | Identify late, still-open shipments by 09:15 | Confirm each exception by 09:30 |
| Instructions | Compare promised ship date with fulfillment status. Cite order IDs and source time. Exclude closed orders. | Re-read flagged orders. Remove fulfilled items. Escalate conflicts with both observations. |
| Trigger and limits | Weekdays 09:00 company time, one bounded run | On verified report, one review per report, alert on missed deadline |
| Access and handoff | Read only the required order fields. Send report to reviewer. | Same restricted read access. Send exceptions to the responsible fulfillment lead. |
| Completion | Dated report and checked count, including an empty list | Verified exception list or a specific unresolved blocker |

The plan also names the manager, versions, required profiles, expected model use, hard run limits, maximum cost exposure and why existing staff cannot cover the gap. Apply a team plan atomically. A staffing decision goes to the designated authority unless a standing delegation allows a manager to hire within an approved role template, count, team, duration and aggregate budget. Recheck quotas under lock. Children receive the intersection of company policy, delegated ceiling, role and task. No inherited right to hire, expand permissions, approve one’s own action or raise limits. Detect recursive requests and duplicate roles across concurrent plans.

**Reassign** saves a checkpoint and prevents the old attempt from writing before transferring work. Outstanding effects retain their original actor and must be reconciled. **Fire** archives the active employment record, disables future triggers and requires a disposition for pending work, reports and direct reports. Preserve historical authorship. A vacant desk carries no access. A [staffing review](performance.md) can close the role permanently or transfer that station to a validated replacement. Both options preserve the previous employee’s record.

## Logic is an executable graph

An organization edge answers “who manages whom?” A workflow edge answers “when may this run?” Display these as separate layers with different labels and line styles. Reporting links form a hierarchy rooted at the active CEO role. A single employee can hold multiple roles. Account ownership is outside the hierarchy. Reporting links alone never dispatch jobs. A shared employee reference may appear in many duties without duplicating the employee.

| Block | Input and output contract |
|---|---|
| Trigger | Manual request, scheduled occurrence or validated external event → one work key and typed inputs |
| Employee duty | Assigned work and required context → proposed output with artifact references, blocker or failure |
| Work request | Named employee or Directory service and acceptance contract → accepted output revision, veto, timeout or unresolved dependency |
| Meeting | Scoped question, participants, evidence and budget → recorded decision, assigned work, deferral or unresolved exception |
| Check | Typed values or evidence → pass, fail or unknown using a versioned deterministic rule or explicit reviewer |
| Decision | Exact proposal and policy → authorized by rule or reviewer, rejected, changed or expired, bound to its revision |
| Effect | Authorized action ID → verified result, definitive failure or uncertain outcome |
| Outcome | Checked result → business observation, next follow-up or terminal exception |

- Connect compatible schemas and units. Specify required inputs, edge condition, output destination and failure handler. Distinguish zero, missing and stale. Reject ambiguous overlapping branches unless explicit fan-out is selected. Give every join an all/any rule, timeout and handling for cancelled siblings. Scope each branch and join to one workflow instance, version and iteration so two days’ reports cannot satisfy one check.
- Limit predicates to typed operations on declared inputs. No arbitrary scripts in expressions. Reject orphaned duties, missing exception routes, unavailable rights and zero-delay cycles. Feedback requires a new observation or a delayed trigger, a maximum iteration count, a deadline, a convergence test and an escalation path.
- Publishing validates the whole draft and commits one immutable version. In-flight work stays pinned to its version. Apply tighter permissions and stop orders immediately. A migration explicitly maps unfinished steps, invalidates affected approvals and preserves action IDs. Changing graph layout has no operational meaning.
- Every transition records the predicate version, observed operands, chosen edge and time. A dry run must use a side-effect-free interpreter. An employee output without fixture data stops at **Input needed**. Never invent a result to complete the trace.

**Parallel work.** Store one row per step instance, including its branch, iteration, attempt, checkpoint, state and remaining budget. For an ALL join, wait for every required verified result. Route an impossible join to its declared failure handler. For ANY, the first eligible success in company commit order wins. Commit that winner and one outgoing continuation under a unique join key in the same transaction. A failed sibling alone cannot defeat a possible success. When no winner remains possible, invoke the failure handler once. Apply the published timeout or loser policy, fence canceled attempts and account for all submitted effects and costs, including late ones. A late result cannot reopen a join.

**Progress in the inspector.** Derive the work summary from those rows. While one branch runs and another awaits a person, show **Running · 1 human request** with the blocker linked. Otherwise show the highest-priority ready or blocking branch, its reason and any remaining branch counts. A pause overlays the preserved steps. Only the checked final output and resolution of required effects can close the parent successfully.

**Control example.** For a single location and SKU, count verified incoming quantities and approved open orders once, matching by supplier order ID. If sources overlap ambiguously, stop at **Check incoming stock**. Calculate `missing = max(0, target − available − distinct outstanding)`. A missing count blocks the calculation. A shortage creates a proposal, using a lock on the same replenishment need across duties. Recheck at dispatch. A verified order updates outstanding units. A later receipt of goods clears the corresponding outstanding units as stock rises. Expired or unknown orders require investigation before reordering.

## Work and scheduling

| State | Legal next step and guard |
|---|---|
| Queued | Start only after prerequisites, authority, capacity, budget and the work lease are valid. Otherwise block with the exact missing condition. |
| Running | Save checkpoints. May wait for capacity, a contribution or decision, block, pause, fail, cancel or submit evidence for verification. |
| Awaiting contribution | Persist the child request and release the worker slot. Acceptance, veto or timeout selects the declared branch. The parent may continue independent steps. |
| Waiting for capacity | Save the checkpoint and release the slot. Wait for an eligible provider, approved budget window or explicit repair. No repeated model turns. |
| Awaiting approval | Release the worker slot. An approved current decision allows a continuation. Denial, change or expiry follows the declared branch. No polling by a model. |
| Blocked | Show the reason, responsible party, next check and repair action. Only a recorded resolution can requeue. Unknown external outcomes remain blocked until reconciled. |
| Verifying | Check the output against the duty. Pass completes the assignment. A bounded correction creates another attempt. Missing proof blocks. A definitive terminal failure fails. |
| Paused | No new work or effects. Resume rechecks prerequisites and routes to the recorded checkpoint. Preserve unresolved decisions. |
| Completed, failed, cancelled | Terminal. New work links to the prior record. No terminal label cancels an already submitted external operation. |

An assignment has its own delivery state. **Offered → In progress → Submitted → Accepted** is the usual path. Direct submission can skip In progress. Requested changes return to In progress on a new revision. A timely submission waits for its separate review deadline. Vetoed, expired or cancelled requests end that contribution and select the matching fallback. An assignment to a human opens [My work](people.md), with no model, lease heartbeat or token charge for waiting. Finishing an assignment never approves an unrelated effect.

Stop and cancel may interrupt any active state. A decision may wake a continuation without restarting the employee model. The broker uses a distinct, short-lived dispatch lease. Keep a separate **Stopping** indicator until the process is fenced and pending effects are accounted for. Employee availability, provider connection health and work status are independent. An employee may have a waiting approval and another queued assignment. Display the most consequential unresolved state first, with counts and an inspectable queue.

**Employee and task state are separate.** After a handoff, subscribe to the response and release the slot. Select another ready assignment under that assignment’s own profile. When no business work is eligible, sleep unless a separately authorized [Creative time](office.md) opportunity is due. Show **Creating** as a metered activity with its own ID and purpose. It never completes a waiting business step. See [routing, capacity and budget pacing](routing.md). During [all hands](meetings.md), ready work stays in the queue until the meeting barrier clears. Keep earlier pauses effective.

### Implemented calendar assignments

The desktop [Repeat control](assignments.md#repeat-a-task) publishes a single employee’s task with the reviewed profile revision, company time zone, cadence and first due instant. The runner recomputes the preview at commit. Conflicting revisions and expired previews require review. [Calendar arithmetic](../src/core/calendar.ts) counts local days across clock changes. A nonexistent time moves to the end of the gap. A repeated time uses the first reading.

[Schedule history](../src/core/schedule.ts) lives in the company journal. The same transaction creates the assignment, records the first and latest due instants and count, and advances the next due instant. One schedule ID and local date identify an occurrence. A retry reuses the open assignment. Editing the time cannot repeat a consumed local day. Stopping the company holds the schedule. Pausing a schedule and later resuming it skips the intervening dates.

[Restart and transfer tests](../tests/schedule-store.test.ts) exercise the journal, SQLite queue, source changes, blocked work, encrypted copies and recovery. The [live trial](../scripts/live-schedule.ts) checks a real provider with all browser clients closed. Calendar work has no authority to backfill sends or purchases. [Signed local events](integrations.md#signed-local-events) also start direct tasks. The runner verifies the source on receipt, checks all matching employees together and commits one receipt with its assignments. A retry returns the original delivery count. External source watches and provider-side delivery guarantees remain separate requirements.

**Scheduling rules**

- Support Run now, calendar recurrence with an IANA time zone, validated events and continuous operation. Continuous means a succession of bounded turns triggered by actual eligible work. The runner may check a data source at a configured interval. An unchanged source alone cannot wake a model. An idle or waiting state itself consumes no model tokens. A clock check does not require an LLM.
- Persist next due time, last successful occurrence, missed-run policy, retry budget and deduplication key. Use schedule ID and intended local occurrence for a calendar job, source and event ID for a webhook, and the initiating employee’s request ID for manual work. Verify origin and ingest an external event only once per source and event ID. Fan it out exactly once per matching duty and trigger using a separate delivery key.
- Show the next three occurrences before saving. Default for a skipped daylight-saving time is the first valid instant after the gap. Run a repeated local time once at the first occurrence. Time zone or schedule edits preview the next run and cannot recreate a consumed occurrence.
- After downtime, coalesce missed read checks into one fresh check and list missed times. Never backfill purchases or sends automatically. Offer **Skip** or a bounded replay of individually safe jobs. For an overrun, queue at most one follow-up by default.
- Default to one active attempt per employee and one writer per affected resource. Parallel independent employees obey company, provider and machine limits. Age lower-priority work to prevent starvation. Release capacity while waiting. Use expiring leases, heartbeats and increasing fencing tokens. Reject results from stale workers.
- Checkpoint after every tool boundary and before yielding, including evidence, unresolved actions and the next safe step. A missed heartbeat beyond the configured grace period changes the display to **Contact lost**. Suggested starting values are a five-second heartbeat, fifteen-second grace period and thirty-second lease. Recover read-only work from a checkpoint. Reconcile effects before retrying. Back off transient errors with jitter and a cap. A permanent denial ends that route. Send the reason to the accountable lead without automatically asking for broader rights.
- Each duty has hard bounds on elapsed time, turns, retries, delegation depth, resource use and cost where enforceable. Suggested initial defaults are two retryable failures, three consecutive equivalent outputs without new evidence and one level of delegated hiring. Stop earlier at a lower limit. A blocked employee cannot self-renew its budget.

## Memory that can be corrected

Store durable memory outside provider transcripts. Scope retrieval, workspace mounts, conversations and tool leases to the active company, employee, role assignment and revision. A colleague holding two jobs must never carry a more privileged session into a narrower one. Every fact can be opened from the inspector, traced, corrected, expired or superseded.

| Layer | Authority and lifetime |
|---|---|
| Company policy and charter | Authorized constraints, objectives and instructions. Load the current versions every turn. A summary cannot override them. |
| Library | Retrieve authorized current sections of the handbook, brand guidance and operating principles by role and task. Store source revisions. Poster and board text cannot override controls. |
| Decisions and commitments | Who decided what, when, why, expiry, affected duties and linked external actions. Preserve open items through compaction. |
| Observations | Source, resource, exact value or document, observed time, applicable scope and freshness window. Refresh volatile facts before acting. |
| Working memory | Current assignment, previous checkpoint, failures, hypotheses, pending questions and next safe action. Explicitly distinguish inference from observation. |
| Session and history | Locally bound provider thread, messages and historical summaries. Useful for continuity. Never sufficient evidence of a completed effect. |

**At the start of a turn**, load policy and charter, the current objective and definition of done, pending decisions, prior effects, last verified checkpoint and relevant sourced facts. Rank additional records by exact task and resource, then relevance and recency. Always scope before search. Reserve space for mandatory context. If it cannot fit, split the task or block. Never silently drop a restriction or open commitment.

**At the end**, validate a structured delta containing observations with sources, proposed changes, unfinished work, next trigger and usage. A model may suggest a fact. Only verification or an authorized human promotes it. Pin accepted decisions and keep original evidence outside summaries. Refresh stale facts. Conflicting authoritative inputs create a question showing both sources. A correction invalidates derived summaries, cached retrieval, affected plans and pending approvals. If a resumed transcript would carry revoked information, start a clean linked session.

**Handoffs** include an output contract, artifact, source revision, recipient and due time. The recipient acknowledges or rejects with a reason. A failed validation returns one bounded correction request. Repeated circular delegation, unsupported success claims, contradictory objectives or no measurable progress stops the chain and sends the designated decision role the evidence and a concrete question. Route to the human only when their duties or policy require it. A second model agreeing with the first is insufficient proof of a real-world result.
