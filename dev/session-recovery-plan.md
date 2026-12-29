# Recovery plan for persistent employees

**Target architecture and implementation order** · [Baseline audit](agent-runtime-audit.md) · [Characterization probes](audit-probes.ts) · [Provider reference](integrations.md)

[Session lifecycle](#native-session-lifecycle) · [Adapters](#adapter-choices) · [Data model](#durable-business-records) · [Business tools](#office-tools-as-a-narrow-company-interface) · [Migration and rollback](#migration-in-independently-reversible-changes) · [Business trial](#business-trial-before-calling-this-recovered)

## The product contract

An owner can give a manager an objective, close the window, and return to see who acted, what changed, which commitments are waiting, and where a decision is needed. The same manager should be able to explain and continue the work in the same native conversation after a restart. The office should remain useful even when the owner never enters the 3D view.

**Keep the repository, the working desktop, the business records and the office. Replace the default execution model incrementally.** Start from `c82f3f4` or its reviewed successor on a normal forward branch. Reverting to an earlier commit would lose interleaved improvements to the renderer, company recovery, approvals and workspace. No history rewrite, engine migration, new distributed service or clean-sheet GUI is needed.

### Who owns what

| Owner | Responsibilities |
|---|---|
| Employee in a native session | Understanding the goal, planning, calling native tools, using authorized plugins, browsing, editing, testing, investigating failures, asking colleagues, choosing next actions and submitting work. |
| Office runner | Stable identities, work ownership, notifications, resource limits, session attachment, capability grants, approvals, durable outcomes and recovery. It can wake an employee for a reason. It does not script the next thinking step. |
| Business owner or delegated reviewer | Authority boundaries, spending, success criteria, disputed evidence, exceptional approvals and intervention. Routine work with sufficient authority continues unattended. |
| Views | A common, current account of work and controls. Walking, desk occupancy, refresh rates and camera position never authorize or advance real business activity. |

**Reject three tempting shortcuts.** Removing `--ephemeral` alone leaves no reliable mapping from a person to a thread and retains global serialization. A terminal per desk with screen scraping has weak identity, steering and recovery guarantees. Rebuilding the company as a graph of proprietary prompts recreates the present problem. Retain a native console or deep link as an inspection and explicit takeover option where supported, with one writer at a time.

## Smallest useful replacement

```mermaid
flowchart LR
    O[Owner in 3D, floor or inspector] -->|Assign, steer, stop| C[Company commands]
    C --> S[(One SQLite writer per company)]
    E[Mail, due date, dependency, event] --> S
    S -->|Undelivered change| D[Employee inbox and admission]
    D -->|Attach or resume by ID| P[Employee's native session]
    P --> T[Native files, shell, browser and configured tools]
    P -->|Company action| B[Authenticated Office tools]
    B --> C
    P -->|Redacted activity| V[Live activity and recent events]
    S -->|Work, approval and evidence| V
    V --> O
```

One employee gets **one primary conversation by default**, reused across Talk, assigned work, manager messages, scheduled work and follow-ups that share authority. Work IDs belong in the inbox and session links. Keying the native session by task, revision, meeting, UI tab, process or model name would recreate the reset. Separate confidential contexts or parallel workstreams only where there is a specific need, with visible lineage and independent grants. Do not rotate a thread for a desk move or display-name change.

### Native session lifecycle

1. **Bind.** A hire selects a provider profile, authorized working directory, employee-specific session storage and capability policy. Either create a dedicated conversation at first activation or explicitly attach a compatible existing one selected by exact ID. Validate company, account, root, permission scope, existing ownership and transcript sensitivity. Never attach an arbitrary “latest” session or silently adopt an owner's personal chat.
2. **Start safely.** Persist a start intent, claim the employee, initialize the adapter, verify the effective capabilities, save the returned native ID and only then deliver business work. For a provider that returns an ID only after input, use a preassigned ID where supported or a harmless bootstrap. Treat ambiguous creation as a reconciliation case. No concurrent writer in a terminal, app or second runner.
3. **Deliver changes.** Send the original charter once. Later send a small envelope containing new instructions, who sent them, work ID, changed evidence references, authority and desired outcome. The employee opens the source material and selects tools. A command result returns directly within the active provider session. The runner does not ask for another model generation per file read.
4. **Observe.** Stream permitted public progress, tool lifecycle, usage, approvals, partial submissions and final replies. Preserve only useful, redacted metadata. Neither private reasoning nor raw terminal output belongs in office-wide history. A process exit or provider turn end changes session state. It does not close a work item by itself.
5. **Sleep and wake.** Keep a healthy session attached or unload it when idle. Persist its exact ID either way. Wake on an owner instruction, inbound assignment, reply, dependency completion, event, schedule, granted access, resource recovery or employee-requested checkpoint. Every wake has a cause and deduplication key. An employee can request a future wake or use a proven native goal mechanism. A crash watchdog checks liveness without sending recurring “keep going” prompts.
6. **Resume.** Reconcile any in-flight turn and uncertain operation first. On a compatible restart load the exact thread, verify its identity and scope again, and deliver only unseen changes. Native compaction is normal. Keep a separate concise record of commitments, decisions, dependencies, artifacts, blocking questions and next wake so human oversight survives compaction.
7. **Exceptional handoff.** A lost thread, changed trust domain, narrower role with previously accessible confidential history, incompatible account or provider switch can require a new session. Quarantine the old binding, preserve its audit trail, create a permission-filtered handoff after resolving uncertain effects, and label it **Rebuilt from checkpoint** with the reason. Never label it **Resumed**. A transient outage should wait for the bound provider. Avoid silent fallback to another account or billed API.

Long-running work may span multiple provider turns. The design criterion is who decides the next step. When a provider ends a turn without a submission, blocker, pending dependency or scheduled continuation, show **Needs disposition** and notify the accountable person. Where the provider supports a persistent goal, verify that it makes useful progress without Office supplying each step. Where it does not, advertise that limitation and rely on explicit commitments and wakes.

### Adapter choices

**Codex first.** There is already an isolated continuity experiment and a locally verified protocol. Implement a private stdio app-server client in a new runner module. Reuse the useful lessons in [qualification](../src/runner/codex.ts) without enabling its hardcoded inventory endpoint. Initialize, verify the account and scope, use `thread/start` or `thread/resume` and `turn/start`, consume item events and approval requests, steer with `turn/steer` and `expectedTurnId`, and wait for terminal acknowledgement after `turn/interrupt`. Compare capabilities with the installed schema. These calls are documented in the [Codex app-server reference](https://developers.openai.com/codex/app-server/).

The installed 0.180.0 schema generated with `codex app-server generate-json-schema` also exposes thread reading, goal controls, skill, plugin, app and MCP discovery. A method in a schema is insufficient evidence of a working integration. Qualify each on the selected account and execution environment. Goal controls and live steering were not exercised in the continuity experiment. Do not key the durable employee on the current [installation digest](../src/runner/plan.ts#L142), which includes executable path, version and model. Recheck compatibility after upgrades.

**Claude Code next.** Use a supported native integration with persistence and streaming, record `session_id` and resume by that ID in the same authorized project. For CLI print mode, qualify `--resume <id>` with streaming and actual plugin access. Where active steering is unavailable, present **Queued for next turn**. Use the applicable supported authentication path for that integration. [Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference)

**OpenCode next.** The installed `opencode run --help` exposes `--session <id>`, `--format json` and `--attach`. Qualify exact session restoration, event delivery, permissions, cancellation and local model tool use before offering it as a native employee. This route can provide an existing agent runtime for local inference. [OpenCode CLI](https://opencode.ai/docs/cli/)

Keep raw API, Ollama and deterministic workflows as separately identified **bounded jobs** for extraction, classification, inventory, controlled writing and offline tests. Their hard limits and schemas remain useful. Do not silently assign these capabilities to someone who was hired to operate a computer.

**Capability test at setup.** Per employee and version show supported, granted, working, denied, unavailable or untested for persistence, tools, workspace write, shell, network, browser/computer, each requested integration, steering, cancellation and usage. Test an allowed read/write against a random throwaway file, a denied resource, and a harmless call returning a known result from the intended service. Show the effective account and workspace safely. A connected ChatGPT login, installed skill file or plugin manifest does not prove that a native CLI has the tools visible in another chat.

## Durable business records

Start with additive, versioned SQLite tables in the existing company transaction. Treat the following as the minimum logical records. They do not need a new database product.

| Record | Key information and invariant |
|---|---|
| Session binding, local only | Employee ID, authority scope, provider, account reference, workspace identity, native ID, generation, status, last confirmed turn, heartbeat and capability revision. One current primary binding per employee and scope. Prevent accidental binding of the same native identity to two employees across companies. |
| Delivery | Stable ID, employee, source and causal parent, work ID, ordered sequence, payload reference, origin trust and deduplication key. Persist pending → submitted → acknowledged or unresolved. A lease alone is not an acknowledgement. |
| Run | Run ID, session generation, provider turn ID when known, initiating delivery, time, usage high-water mark, state and reason. One live writer per employee by default and per native thread always. Reject stale generations after revocation or reassignment. |
| Commitment | Existing work ID or linked work record, objective, owner, requestor, due date, acceptance criteria, dependencies, next wake and evidence. A parent remains accountable while delegated work is open. |
| Operation | Action ID, authenticated actor, resource, policy revision, payload digest, approval state, idempotency key, result and external reference. One disposition per action even when the reply is lost. |
| Evidence | Immutable submission version, work, author, timestamp, content digest, stored artifact or durable external reference, verifier and outcome. A changed working copy never silently replaces an accepted submission. |

The existing version-one snapshot is strict. Keep machine-local thread references, secrets, browser profiles and capabilities out of it and out of exported ZIPs. Keep portable business commitments, decisions, evidence and pending external obligations in a versioned export. Back up native histories separately only through supported, authorized mechanisms. A restored copy receives a new identity, remains paused and cannot attach to the original employees' live sessions.

### Independent state transitions

| State | Allowed progression | What the owner sees |
|---|---|---|
| Employment | Active → suspended or retiring → archived. Role changes advance authority separately. | Who holds the job, supervisor and delegated rights. |
| Session | Unbound → attaching → ready ↔ active. Waiting for permission, disconnected, reconciling and stopped have distinct reasons. | Provider, last signal, current action, input delivery status, new/resumed/rebuilt. |
| Work | Assigned → accepted → in progress ↔ waiting → submitted → verified/accepted or returned for revision. Canceled and superseded are explicit. | Current owner, actual blocker, dependencies, next action and evidence. |
| External effect | Proposed → authorized → attempting → confirmed, proven failed or unknown. Unknown requires reconciliation before another attempt. | Who approved what, service receipt, and whether the intended business result is confirmed. |

**Completion rules.** Casual chat can end with a reply. For an informational assignment the answer itself can be the agreed deliverable. For a requested file, require an accessible artifact of the expected type, check its contents where possible and attach a version to the assignment. For a change to an external system, require a provider receipt or an independent read-back appropriate to the goal. Human or delegated judgment handles quality where deterministic checks cannot. “Blocked” is a typed disposition with a reason and next owner. Do not patch A1 with a keyword detector for apologies.

### Concurrency, ownership and recovery

Keep one database writer while allowing concurrent workers. A short transaction claims eligible employee work and reserves shared resources. Provider I/O occurs outside the transaction. Settlement uses the current ledger, exact run, authority generation and affected object versions. Unrelated progress must not invalidate an employee's session or a safety stop. Never merge a stale whole-company snapshot.

- **Admission.** Durable inboxes per employee, aging across message types, explicit maximum wait targets, separate backpressure per provider account, CPU/memory pool and shared resource. Honor genuine provider limits. Do not serialize every company to protect one local model. A person waiting on someone else can take unrelated eligible work.
- **Real computers.** Give workers separate writable roots or worktrees and browser profiles. Use an exclusive lease for a shared GUI desktop, keyboard, mouse, branch, document or single-user application. Use separate desktops or VMs for simultaneous GUI control. Concurrent shells and independent work should continue during a GUI wait. Offer visible owner takeover and release.
- **Budgets.** Preserve local limits, metering, rate-limit waits and unknown usage. Provider cumulative counters become per-run deltas without double billing. Report estimates and soft caps honestly. If a task requires hard pre-spend enforcement that the provider cannot deliver, mark it incompatible or choose a bounded worker explicitly. Never remove tool access as a hidden side effect of a quota setting.
- **Intervention.** Announce delivers a message. Drain stops new starts and lets active work finish or checkpoint. Stop fences new effects immediately, requests interruption, tracks child processes, and reports who actually stopped. Resume reconciles first. Steering displays queued, accepted by provider, applied when evidenced, or rejected. Do not promise cancellation of an already submitted effect.
- **Crash boundary.** If an intent exists but the runner lost the acknowledgement, query the provider's exact thread/turn and external operation log before resubmission. If the provider cannot correlate a turn, show unresolved. Distinguish a process still active elsewhere from an idle stored conversation. Resume in place only after exclusive ownership is established. Use service idempotency keys where available. Where unavailable, prefer reconciliation over blind retry.

### Office tools as a narrow company interface

Expose a small authenticated interface through the provider's supported tool mechanism, such as an employee-scoped MCP server. Server-side identity comes from a short-lived run capability. Never give an employee the owner's browser bearer or accept an actor ID in model text as authority. The provider invokes these actions when needed while working normally.

| Business action | What the Office actually guarantees |
|---|---|
| Read inbox, ask, message, assign, accept or decline | Authorized recipient, durable delivery, work link, shared materials and accountable owner. Asking for advice does not transfer responsibility. |
| Set a dependency, report a blocker, request a wake | A durable trigger and next responsible party. Repeated requests coalesce. No periodic prompt loop. |
| Submit an artifact, request review, record a decision | Versioned evidence, independent approval where required, rejection or revision tied to the same work. Ordinary native editing never requires `@tools/save`. |
| Hire, suspend, dismiss or reassign | Existing scope, rank, conflict and staffing rules plus session revocation, disposition of work and an audit record. |
| Request a controlled external effect | Rechecked policy, stable action ID, durable receipt and reconciliation on ambiguous failure. |

**Example of dismissal.** An authorized manager requests dismissal of a named direct report with a reason and the expected employment revision. The runner verifies authority, offers a handoff for open commitments and enforces the configured review rule. Keep today's independent review default. A future explicit owner delegation could allow immediate dismissal inside a defined scope. On approval fence the employee's session generation, stop new actions, revoke credentials and pending permissions, reconcile already submitted effects, transfer or return work and direct reports, archive the employee, and retain history. If termination is unconfirmed, show retiring. Replaying the same request returns its prior receipt. An unauthorized manager, a revoked session or a stale target cannot act.

**Authority must follow the work.** Intersect the employee's grant, the job's authorized scope, disclosures permitted by the initiating source and inherited restrictions. A child may ask for an explicit reviewed upgrade. A descendant does not gain broader access just by changing the job prefix. Keep untrusted inputs and advisory-only assessments away from write-capable credentials. Policy checks on Office actions cannot contain independent native shells, plugins or signed-in browser accounts. Put control data, approval policy, other companies, secrets and the writer outside worker reach. Where the owner chooses unrestricted computer access, expose it as a separate trust decision in a dedicated environment and state what cannot be enforced.

## Migration in independently reversible changes

### 0. Freeze a known-good reference and correct misleading controls

- Record the starting SHA, build and launcher checksums. With the runner stopped, retain verified copies of the SQLite files, company directories, local configuration and original launch artifacts. Keep secrets local. Test restore in an isolated home. A ZIP alone is insufficient for native working trees.
- Use [A1–A12](audit-probes.ts) to establish baseline behavior. Convert A5 and A6 into corrected UI tests first. Pass the work ID and expected version from selection to confirmation to dispatch. Distinguish announcement from interrupt and add a guaranteed, revision-independent stop path with visible acknowledgements. Enforce the A9/A12 restrictions before enabling wider tools.
- Pin the existing motion and meeting tests, [meeting screenshot](figures/office-audit-meeting.png), camera and selection behavior, 16/32/64 layouts, 2D, Logic, delivery downloads, backup and identity tests. No redesign of the office is on this critical path.

**Exit when** a stale drag cannot transfer work, an active chat is not shown as free, an announcement cannot strand work, and a stale page can still stop an employee. Retain old binaries and data for comparison.

### 1. Prove one employee from the real office

Build this first execution change before adding another provider or tool. Add a per-employee execution mode, initially opt-in on disposable companies. Use one designated Codex employee. Route its Talk messages and general tasks to a shared inbox and primary native binding. Mark ownership durably before either scheduler can claim the work. The old prompt constructor, task command interpreter and 90-second CLI limit must be unreachable on this route. Preserve ordinary version-one workers.

| Proposed seam | Existing boundary to change | First proof |
|---|---|---|
| Session registry and run store | [Store](../src/runner/store.ts#L171), [pending save](../src/runner/pendingTurn.ts) | A run intent, identity and cursor survive a cold reopen. A second writer is rejected. |
| Native Codex adapter | [Plan adapter](../src/runner/plan.ts#L327), [fixture](../src/runner/codex.ts#L92) | Real app-server plus synthetic endpoint receives the same employee history on restart, with no other employee's marker. |
| Intake and execution selector | [Company commands](../src/core/company.ts#L580), [scheduler](../src/runner/scheduler.ts#L171) | One work ID reaches exactly one execution mode. Native work never calls `taskContext`, `questionPrompt` or a legacy final-line parser. |
| Live activity and intervention | [Server](../src/runner/server.ts#L250), [client](../src/browser/client.ts), [shared status](../src/browser/shared.tsx#L95) | The desk shows native activity before completion. A steering message reaches the active turn or is visibly queued. |

**Exit when** an owner sends a unique instruction in Talk, assigns related work, closes the browser, restarts the runner and continues with the same employee. Verify separate native turn IDs in one thread, prior context visible to the provider without reinjecting the first prompt, and a real file opened from that employee's workspace. Repeat with a second employee as a negative control. A stand-alone CLI demo cannot pass this gate.

### 2. Introduce outcomes and business tools

Add the typed operations above to the existing transactional writer. Give employee actions their own authenticated identity, command schema and request receipts. Current [human command binding](../src/core/transaction.ts#L12) and the event actor assumptions in [restore](../src/core/restore.ts#L1268) cannot simply be reused for employees. Retain a reader for old receipts. Capture submitted file versions and external references independently of chat text. Preserve authorization and approval checks below the new interface.

**Exit when** the A1 non-delivery remains open or blocked, A2 produces a real submitted file without a second Office-generated call, A10 distinguishes advice from ownership, and A11 still archives the right employee exactly once. Untrusted prose ending in `@dismiss` or `@task` has no authority on the native route.

### 3. Make the company concurrent and durable

Separate durable event, schedule and inbox intake from generation availability. Replace the runner-wide busy flag with atomic employee claims, explicit account/resource limits and fair work selection. Change company-wide exclusions in [work](../src/core/work.ts#L224) and [meetings](../src/core/meetings.ts#L219) to participant-specific exclusions. Replace the singleton pending result per company with independently recoverable run settlements. Move regular startup, recurring tasks and authorized mail to native deliveries. Integrate management and meetings as conversations with scoped participants and named outcomes.

**Exit when** two real, eligible employee turns overlap with distinct threads in one company, another company keeps progressing, a blocked employee does not stall peers, and no second writer reaches a thread. Replay the A7 backlog and require the waiting mail and review to run before the backlog drains. Under contention publish measured wait times. Confirm concurrent commits, timeouts, stop during preflight, disk failure, quota recovery and late provider events cannot duplicate work or charges.

### 4. Finish the observation path

Keep `ViewProps`, geometry and movement. Give all views the same projection per employee with employment state, operating policy, provider health, active work, last public action and time, waiting reason, next wake, evidence links and input delivery acknowledgement. Feed it ordered redacted events over a local stream with cursor-based reconnect and a compact snapshot on gaps. Update labels and paths in place. Never rebuild the scene on token arrival.

A desk should answer “What is Julian doing, what changed, what is he waiting for, and can I intervene?” The owner should be able to open the native session where supported, inspect a submission or diff, steer, take over, stop or reassign exactly that work. Unknown telemetry stays unknown. Logic can show the actual dependency and evidence graph alongside optional deterministic workflows.

**Exit when** the floor, 3D inspector, Logic, Home and tray agree under fast updates, disconnect/reconnect and stale commands. Re-run browser journeys while work continues without an open UI. Ensure long transcripts do not enter the company snapshot or trigger repeated WebGL disposal.

### 5. Cut over with evidence, then remove redundant machinery

1. Take a stopped copy of a representative company. Inventory employee IDs, job IDs, open consultations, accepted files, usage holds, policy and pending effects. Compare the migrated copy to that inventory. Preserve v1 history without changing its text or attributing old turns to a fabricated session.
2. Register native sessions locally. Prior production turns were ephemeral. Begin existing employees with a visible one-time checkpoint handoff or a deliberately selected compatible native thread. Existing tasks remain pinned to their original mode until a safe transition. Never execute both modes for comparison. Shadow only read-only projections.
3. Add an explicit schema/version fence before storing state an older runner cannot understand. Upgrade the backup reader and portable export together. Prove a read-only historical backup remains readable. Verify a working import cannot inherit live credentials, external authority or original bindings.
4. Pilot one team with no live high-impact effects. Expand per company when the business trial below passes. Qualify Claude and OpenCode individually against the same adapter contract. A provider can ship with a narrower advertised capability set.
5. Retire native-path text commands, prompt reconstruction, synthetic management turns and per-turn plan extensions only after access logs and tests show no native callers. Keep legacy readers and optional bounded workflows. Update the current behavior documented in [runtime](runtime.md), [integrations](integrations.md) and the user instructions alongside the packaged builds. Record trial evidence against the [active acceptance checks](acceptance.md).

**Rollback.** Disable new starts for the affected mode, fence outstanding runs and reconcile every ambiguous effect. Preserve the database, workspace, bindings and receipts after cutover. Switch future admissions only at a clean boundary with an explicit handoff. Never run an old binary against incompatible state or restore an older snapshot over later real-world effects. If a binary rollback needs the pre-upgrade copy, keep it isolated until all later actions have been reconciled and imported. A paused company with an accurate ledger is preferable to two writers.

## Business trial before calling this recovered

Give an operations lead responsibility for reconciling a real, owner-approved inventory export with open purchase orders and producing a dated reorder recommendation. Have one employee inspect stock and a second check incoming orders. Give them distinct private context markers and a shared folder. Use a sandbox service or capture mailbox for the first trial. Repeat on an authorized real business workflow with a useful delivered artifact before claiming operational readiness.

| Exercise | Required evidence |
|---|---|
| Hire and continue | Two distinct native IDs. Each keeps its own marker across Talk, assignment, sleep, user correction and runner restart. Moving a desk does not rotate identity. No colleague's private marker appears. |
| Use the computer | One employee genuinely opens the export, runs an ordinary native tool and writes a workbook or report. Another uses an authorized native integration. Inspect the actual file and source result. No custom text-command loop. |
| Run unattended | Close every window. Work longer than 90 seconds, cross a scheduled wake and an overnight restart. A new source event wakes the responsible employee once. No calls occur during a deliberately idle interval without a trigger. |
| Direct the business | Change the cutoff during work. Observe the provider acknowledgement or explicit queue status. The final calculation uses the new cutoff. A blocked worker requests missing data while the other keeps working. The lead reviews both results and owns the combined outcome. |
| Verify the result | Independently recompute quantities and check duplicates against supplied source rows. Link the report version and approval. A refusal, missing sheet, stale source or unsupported claim cannot satisfy the work. |
| Recover safely | Interrupt after a write, after submitting a controlled sandbox action and before the receipt commits. Each run yields one verified effect or a visible unresolved action. Reopening never silently replays it. Restored copies cannot act for the original. |
| Exercise authority | Test allowed and denied integration calls, a restricted event and its descendants, a revoked grant, a pending dismissal with work to transfer, replay and an unauthorized proposal. Confirm the archived employee has no active capabilities. |
| Preserve the office | Compare the same employee, job, operation and evidence IDs in every view during the trial. Verify navigation, meetings, downloads, backups, control acknowledgements, startup and stop through the packaged entry point. |

Report native resumes per compatible wake, unexplained thread resets, duplicate deliveries, queue wait by employee, active overlap, time to acknowledge intervention, jobs accepted without evidence, unresolved effects and cost per accepted outcome. Require zero unexplained resets, cross-employee leaks, duplicate effects or false acceptances in the trial. The first milestone is a single continuing employee. The release criterion is a supervised team that can finish a verifiable business obligation.
