# Company model, execution and memory

[Specification](README.md) / Runtime · AO-03, AO-05–10, AO-14–16, AO-18

## One company, one writer

A **runner** is the process that owns the company database, schedules jobs and supervises agent processes. It lives outside the renderers. It can run on the desktop or on a designated always-on machine. An open view is a client. A closed view has no effect on execution.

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
| Objective | Owner, measurable target or acceptance rubric, authoritative source, baseline, deadline or cadence, allowed actions, stop rule and parent objective. |
| Employee, charter | Role, accountable manager, objectives, prompt version, skills, schedule references, provider profile, capability ceiling, review policy, status and appearance. |
| Desk, room, layout | Employee assignment and floor coordinates shared by Office and Floor. Logic positions and each operator’s camera preferences are separate. One active home station per employee. |
| Workflow, duty | Immutable published graph version, typed links, assigned employees, trigger, inputs, required evidence, resource limits and exception paths. |
| Work, attempt | One accountable owner, objective, workflow version, input snapshot, trigger key, prerequisites, due time and state. Each execution attempt adds a lease, session binding, checkpoints and usage. |
| Message, handoff | Sender, recipient, linked work, deliverable, evidence references, acceptance rule, deadline and acknowledgment. |
| Observation, artifact, memory | Origin, observation time, content reference and digest, scope, freshness, verification and supersession. |
| Action, decision, ledger entry | Canonical effect, external resource, authority, reservation, approval, dispatch state, reconciliation and receipts. [Action contract](actions.md) applies independently of work state. |

**Mutation protocol.** Every UI, scheduler, manager and adapter sends a typed command carrying a unique request ID, company, target, expected revision, cause and payload. Derive identity and authority from the authenticated channel. In one transaction validate scope and invariants, apply changes, append audit events, record the response and enqueue follow-up work. Send success only after durable commit. Reject a reused ID with different input. A duplicate identical request returns its original result.

Order events by a monotonic company sequence. Include event type and schema version, affected IDs, actor, command, cause, transaction boundary, timestamp and a redacted change. Apply a complete transaction to the shared client cache at once. Discard duplicates, detect gaps and replay from the last sequence or obtain a consistent snapshot plus tail. An outdated edit shows the intervening change and requires a merge or explicit retry. Never silently overwrite another view. Rebuilding projections cannot send a command, call a model or emit an external effect.

## Hiring is a business operation

**Hire** in Office or Floor, **Add employee** in Logic and an approved manager proposal call the same command. A draft may have missing configuration. Activation requires an accountable manager or owner, charter, valid duty, access, budget and a usable worker. Allocate the identity, manager link, employee node, home station, appearance, duties and initial memory in one transaction. A full room expands into another reachable area. If placement fails, keep the plan as a draft and explain why.

A useful manager request is “Cover late shipments every weekday. Hire at most two people. No customer contact.” The manager must check for existing capacity first and submit an editable plan.

| Field | Proposed analyst | Proposed reviewer |
|---|---|---|
| Outcome | Identify late, still-open shipments by 09:15 | Confirm each exception by 09:30 |
| Instructions | Compare promised ship date with fulfillment status. Cite order IDs and source time. Exclude closed orders. | Re-read flagged orders. Remove fulfilled items. Escalate conflicts with both observations. |
| Trigger and limits | Weekdays 09:00 company time, one bounded run | On verified report, one review per report, alert on missed deadline |
| Access and handoff | Read only the required order fields. Send report to reviewer. | Same restricted read access. Send exceptions to the owner’s internal inbox. |
| Completion | Dated report and checked count, including an empty list | Verified exception list or a specific unresolved blocker |

The plan also names the manager, versions, required profiles, expected model use, hard run limits, maximum cost exposure and why existing staff cannot cover the gap. Apply a team plan atomically. By default only the owner approves. A standing delegation can explicitly allow a manager to hire within an approved role template, count, team, duration and aggregate budget. Recheck quotas under lock. Children receive the intersection of company policy, delegated ceiling, role and task. No inherited right to hire, expand permissions, approve one’s own action or raise limits. Detect recursive requests and duplicate roles across concurrent plans.

**Reassign** saves a checkpoint and prevents the old attempt from writing before transferring work. Outstanding effects retain their original actor and must be reconciled. **Retire** disables future triggers and requires a disposition for pending work, reports and direct reports. Preserve historical authorship. A vacant desk carries no access.

## Logic is an executable graph

An organization edge answers “who manages whom?” A workflow edge answers “when may this run?” Display these as separate layers with different labels and line styles. Reporting links form a hierarchy rooted at the owner. They never dispatch jobs. A shared employee reference may appear in many duties without duplicating the employee.

| Block | Input and output contract |
|---|---|
| Trigger | Manual request, scheduled occurrence or validated external event → one work key and typed inputs |
| Employee duty | Assigned work and required context → proposed output with artifact references, blocker or failure |
| Check | Typed values or evidence → pass, fail or unknown using a versioned deterministic rule or explicit reviewer |
| Decision | Exact proposal → approved, rejected, changed or expired, bound to its revision |
| Effect | Authorized action ID → verified result, definitive failure or uncertain outcome |
| Outcome | Checked result → business observation, next follow-up or terminal exception |

- Connect compatible schemas and units. Specify required inputs, edge condition, output destination and failure handler. Distinguish zero, missing and stale. Reject ambiguous overlapping branches unless explicit fan-out is selected. Give every join an all/any rule, timeout and handling for cancelled siblings. Scope each branch and join to one workflow instance, version and iteration so two days’ reports cannot satisfy one check.
- Limit predicates to typed operations on declared inputs. No arbitrary scripts in expressions. Reject orphaned duties, missing exception routes, unavailable rights and zero-delay cycles. Feedback requires a new observation or a delayed trigger, a maximum iteration count, a deadline, a convergence test and an escalation path.
- Publishing validates the whole draft and commits one immutable version. In-flight work stays pinned to its version. Apply tighter permissions and stop orders immediately. A migration explicitly maps unfinished steps, invalidates affected approvals and preserves action IDs. Changing graph layout has no operational meaning.
- Every transition records the predicate version, observed operands, chosen edge and time. A dry run must use a side-effect-free interpreter. An employee output without fixture data stops at **Input needed**. Never invent a result to complete the trace.

**Control example.** For a single location and SKU, count verified incoming quantities and approved open orders once, matching by supplier order ID. If sources overlap ambiguously, stop at **Check incoming stock**. Calculate `missing = max(0, target − available − distinct outstanding)`. A missing count blocks the calculation. A shortage creates a proposal, using a lock on the same replenishment need across duties. Recheck at dispatch. A verified order updates outstanding units. A later receipt of goods clears the corresponding outstanding units as stock rises. Expired or unknown orders require investigation before reordering.

## Work and scheduling

| State | Legal next step and guard |
|---|---|
| Queued | Start only after prerequisites, authority, capacity, budget and the work lease are valid. Otherwise block with the exact missing condition. |
| Running | Save checkpoints. May wait for a decision, block, pause, fail, cancel or submit evidence for verification. |
| Awaiting approval | Release the worker slot. An approved current decision allows a continuation. Denial, change or expiry follows the declared branch. No polling by a model. |
| Blocked | Show the reason, responsible party, next check and repair action. Only a recorded resolution can requeue. Unknown external outcomes remain blocked until reconciled. |
| Verifying | Check the output against the duty. Pass completes the assignment. A bounded correction creates another attempt. Missing proof blocks. A definitive terminal failure fails. |
| Paused | No new work or effects. Resume rechecks prerequisites and routes to the recorded checkpoint. Preserve unresolved decisions. |
| Completed, failed, cancelled | Terminal. New work links to the prior record. No terminal label cancels an already submitted external operation. |

Stop and cancel may interrupt any active state. A decision may wake a continuation without restarting the employee model. The broker uses a distinct, short-lived dispatch lease. Keep a separate **Stopping** indicator until the process is fenced and pending effects are accounted for. Employee availability, provider connection health and work status are independent. An employee may have a waiting approval and another queued assignment. Display the most consequential unresolved state first, with counts and an inspectable queue.

**Scheduling rules**

- Support Run now, calendar recurrence with an IANA time zone, validated events and continuous operation. Continuous means a succession of bounded turns awakened by work or a minimum check interval. Idle employees consume no model tokens. A clock check does not require an LLM.
- Persist next due time, last successful occurrence, missed-run policy, retry budget and deduplication key. Use schedule ID and intended local occurrence for a calendar job, source and event ID for a webhook, and the owner’s request ID for manual work. Verify origin and ingest an external event only once per source and event ID. Fan it out exactly once per matching duty and trigger using a separate delivery key.
- Show the next three occurrences before saving. Default for a skipped daylight-saving time is the first valid instant after the gap. Run a repeated local time once at the first occurrence. Time zone or schedule edits preview the next run and cannot recreate a consumed occurrence.
- After downtime, coalesce missed read checks into one fresh check and list missed times. Never backfill purchases or sends automatically. Offer **Skip** or a bounded replay of individually safe jobs. For an overrun, queue at most one follow-up by default.
- Default to one active attempt per employee and one writer per affected resource. Parallel independent employees obey company, provider and machine limits. Age lower-priority work to prevent starvation. Release capacity while waiting. Use expiring leases, heartbeats and increasing fencing tokens. Reject results from stale workers.
- Checkpoint after every tool boundary and before yielding, including evidence, unresolved actions and the next safe step. A missed heartbeat beyond the configured grace period changes the display to **Contact lost**. Suggested starting values are a five-second heartbeat, fifteen-second grace period and thirty-second lease. Recover read-only work from a checkpoint. Reconcile effects before retrying. Back off transient errors with jitter and a cap. A permanent denial goes to the owner.
- Each duty has hard bounds on elapsed time, turns, retries, delegation depth, resource use and cost where enforceable. Suggested initial defaults are two retryable failures, three consecutive equivalent outputs without new evidence and one level of delegated hiring. Stop earlier at a lower limit. A blocked employee cannot self-renew its budget.

## Memory that can be corrected

Store durable memory outside provider transcripts. Retrieve only information the worker is entitled to see. Every fact can be opened from the inspector, traced, corrected, expired or superseded.

| Layer | Authority and lifetime |
|---|---|
| Company policy and charter | Owner-approved constraints, objectives and instructions. Load the current versions every turn. A summary cannot override them. |
| Decisions and commitments | Who decided what, when, why, expiry, affected duties and linked external actions. Preserve open items through compaction. |
| Observations | Source, resource, exact value or document, observed time, applicable scope and freshness window. Refresh volatile facts before acting. |
| Working memory | Current assignment, previous checkpoint, failures, hypotheses, pending questions and next safe action. Explicitly distinguish inference from observation. |
| Session and history | Locally bound provider thread, messages and historical summaries. Useful for continuity. Never sufficient evidence of a completed effect. |

**At the start of a turn**, load policy and charter, the current objective and definition of done, pending decisions, prior effects, last verified checkpoint and relevant sourced facts. Rank additional records by exact task and resource, then relevance and recency. Always scope before search. Reserve space for mandatory context. If it cannot fit, split the task or block. Never silently drop a restriction or open commitment.

**At the end**, validate a structured delta containing observations with sources, proposed changes, unfinished work, next trigger and usage. A model may suggest a fact. Only verification or an authorized human promotes it. Pin accepted decisions and keep original evidence outside summaries. Refresh stale facts. Conflicting authoritative inputs create a question showing both sources. A correction invalidates derived summaries, cached retrieval, affected plans and pending approvals. If a resumed transcript would carry revoked information, start a clean linked session.

**Handoffs** include an output contract, artifact, source revision, recipient and due time. The recipient acknowledges or rejects with a reason. A failed validation returns one bounded correction request. Repeated circular delegation, unsupported success claims, contradictory objectives or no measurable progress stops the chain and sends the owner the evidence and a concrete decision. A second model agreeing with the first is insufficient proof of a real-world result.
