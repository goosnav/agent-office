# Agent Office build roadmap

**Archived at `c82f3f4`.** Follow the [active development index](../README.md) for the current architecture, build order and acceptance criteria.

[Requirements](requirements-1.3.md) · [Acceptance tests](acceptance-1.3.md) · [Quality review](quality-control-1.3.md)

**Build the smallest company that can finish a real job while the owner is away.** The first demo ends with two employees, one independent check, a useful file and a record of everything the company did after the window closed. Kill the runner halfway through. If the team loses the job, repeats it, or needs someone to explain the task again, stay here.

This is the build order for baseline 1.3. Implementation is active. See [current evidence](progress-through-c82f3f4.md) for work in progress. All product milestones below remain open until their full acceptance checks pass. The sequence depends on observable results. Calendar estimates come after measuring the first real integration.

## Where the code belongs

Use one desktop app and one independently restartable runner. Keep them in one repository. Package the runner with the app. Keep the first client local. Reuse the provider’s supported harness, authentication and session APIs. Write only the coordination, policy, evidence and interaction logic specific to running a company.

| Boundary | First implementation choice | Constraint that survives a change of stack |
|---|---|---|
| Company | A typed TypeScript module for commands, state transitions, policy and workflow predicates | Explicit inputs, deterministic results. No renderer, model call, file access or clock read inside a transition. |
| Runner | A user-scoped process with a local SQLite database per company, immutable artifact store, durable queue and a shared account admission table | One live writer per company. Commit state, receipt, event and next work together. Keep provider calls outside the transaction. |
| Providers and tools | One adapter per supported protocol, with a common request, cancellation, evidence and usage contract | Sessions belong to one employee and purpose. Only the broker can approve dispatch to an external system. A model cannot write company state directly. |
| Desktop | Electron with isolated renderers, a narrow authenticated bridge and one React inspector | One versioned snapshot and ordered event stream. All views issue the same commands. Keep secrets, OS access and databases outside the renderer. |
| Rendering | A typed graph editor, a 2D canvas and a Three.js scene reading the same seat and employee data | Business time advances with the runner. Animation completion never unlocks a task. Closing or losing 3D leaves the other controls operational. |

These are proposed choices. Validate process isolation and packaging in the first build. Start with relational records and a transaction log. Add a separate service, queue server, vector index or second rules engine only after a measured failure identifies a need. Use the Python examples as independent expected behavior. Shipping a parallel implementation in Python would create a second runtime to keep in sync.

## Delivery sequence

The first usable internal build is **M1**. The first build that can run a recurring department across all three views is **M4**. External writes remain disabled until **M5** and the specific **M6** connector have both passed. Every milestone retains previous behavior.

| Gate | What a user can do at the end | First full acceptance checks due |
|---|---|---|
| M1 | Close the app, reopen it and inspect a verified team result | T11, T19, T20, T25, T26, T44, T58 |
| M2 | Schedule it, survive provider trouble and explain every charge | T02, T03, T10, T12, T29, T30, T39, T40, T41, T42, T43, T60, T61 |
| M3 | Run the same company in Logic, Floor and Office | T04, T05, T06, T07, T08, T09, T13, T27, T28, T45, T59 |
| M4 | Delegate an entire recurring project with quality review | T32, T33, T34, T35, T36, T46, T48, T51, T52, T53, T54, T55, T56, T64 |
| M5 | Move a company safely, including interrupted actions | T17, T18, T21, T22, T37, T38, T47, T57, T62, T66 |
| M6 | Connect supported services and authorize bounded real actions | T14, T15, T16, T24, T31, T49, T50, T63 |
| M7 | Install and operate unattended on a published configuration | T01, T23, T65 |

The table assigns each test to one gate. Run the applicable parts earlier and rerun the full test whenever another adapter, platform or view becomes available. In particular, implement stop, deny-by-default external access, usage recording, company isolation and durable writes before the first live model call. Later gates extend those controls to more failure modes.

## M1 · An employee finishes a job

**Active.** Linux runs the paired inventory job through local Ollama and the signed-in Codex CLI. Native subscription support covers single text turns with separate employee records. Persistent provider sessions, hard provider ceilings and tool control remain open. See [evidence](progress-through-c82f3f4.md) and [Codex qualification](../codex.md). The desktop runner now provisions [separate company and employee folders](../company-file.md) with editable prompt inputs and write-once copies of work. The prototype uses a native launcher with an authenticated loopback browser client in place of the proposed Electron shell. Saved targets, restart and the Ubuntu archive have local evidence. Validate the remaining access, isolation and recovery cases before closing the gate.

Local checks now cover three companies with the same name across the 16, 32 and 64 position plans, delayed company switches, and a full-office leadership transfer to one of two identically named employees. New checks cover overlapping desk IDs and isolated background replies, restoration of underlying rank and file grants on CEO handback, and a live Codex employee looking up a colleague by role after a pause. [Browser checks](../../scripts/client-boundaries.ts) now exercise pending saves, alerts and drafts across company switches. [Role routing](../people.md#finding-colleagues-today) covers backup selection, unavailable staff, conflicting primary roles and circular requests during direct assignments. Live Terra checks cover an AI backup, a human Designer answering through My work and [a colleague verifying shared evidence](../assignments.md#check-a-source-together) before replying. T19 still needs OS notification checks. Role-scoped provider sessions and broader handoff and escalation behavior remain open for T25 and T26.

**Start with one reference desktop and one permitted Codex connection.** Work against a user-selected read-only inventory export in a new company. Keep the [Northstar example](../examples/stock-check.json) offline. Use its numbers as a control, never as the live adapter’s response. The human supplies one missing target in My work. Miles prepares the report. A second named employee evaluates the evidence and returns a sourced exception note. Code independently recomputes the numbers.

### First five changes, in merge order

1. **Boot and persist.** Package a minimal desktop and runner. Create an isolated company, choose 16, 32 or 64 positions and allocate the human once. Implement company lock, schema version, command receipts, event sequence, consistent snapshot, backup, local stop and a read-only inspector. Prove an acknowledged rename survives a hard kill. A second company cannot see it.
2. **Make one job durable.** Add named staff, role scopes, Directory lookup, one duty, one occurrence, a step lease, checkpoint, dependency and evidence slot. Use a fake clock and deterministic adapter first. Persist a human request and its continuation together. Replay the same reply and force a stale completion. Count one wake and one outcome.
3. **Produce something verifiable.** Parse a real input file. Store source digest, observation time and calculation. Stage `stock.csv`, reopen its bytes and verify schema, units, distinct incoming orders and arithmetic before releasing the reviewer. Require a correction for a stale source or missing row. Render the file, current blocker and next action in the inspector.
4. **Replace the fake on one route.** Qualify [Codex](../integrations.md) in a disposable workspace with bounded usage, explicit tool grants and denied writes outside staging. Persist native session IDs separately for both employees. Run the same case with unseen input, record receipts and cancel mid-turn. If that configuration cannot enforce the bounds, choose a qualified direct API for the pilot and keep the failed combination disabled.
5. **Complete the handoff.** Add My work, a veto path, CEO transfer, background mode and a clean restart. Kill the process after the report commits but before the reviewer starts. Recover from stored evidence with the provider thread removed. Reopen a paused backup and compare the job, file digest and event sequence. Save this scenario as a regression test.

**Current evidence for T11, T19, T20 and T58.** [Desktop recovery](../runtime.md#recovering-a-desktop-submission-or-result) covers a killed writer with queued mail, chat and manager reviews, company-scoped retries after a lost response, and a real Ollama generation during a full SQLite transaction. Work already committed survives. A hard kill before the result commits still requires review. These checks cover individual failure cases on Ubuntu. They leave clean-machine testing, other desktop operating systems and the complete release matrix open.

**Exit demonstration.** With eight on hand, a target of twelve and none incoming, the reviewer can independently justify four. Change incoming to four and obtain zero. Remove the count and get a named blocker. Run a healthy repeat with the target already saved and no owner prompt. A model saying “done” cannot satisfy any of these cases. End with zero supplier calls.

## M2 · Reliable unattended work

Build on the M1 job. Add due-time and event triggers, unique occurrence IDs, missed-run policy, a fair ready queue, correction limits and dependency wakes. Keep editable, sourced memories separate from native session history. Wire the Server Rack to a second qualified route and the same capability checks. Store billing pools, per-step ceilings, active and waiting intervals, estimated and confirmed charges, known reset times and protected capacity. Give every stalled step one reason and one recovery path.

**Current evidence for T10.** [Calendar assignments](../assignments.md#repeat-a-task) support a single employee’s direct task, preview, missed dates, skip, pause, edit, cancellation and recovery. One signed-in Codex trial completed after the browser closed with fresh evidence and one durable result. [Signed local event intake](../integrations.md#signed-local-events) routes one observation to multiple duties and preserves receipts through retries and restart. [Desktop tests](../../scripts/events.ts) exercise the sender, runner and inspector. Source-specific integrations, full T36 delivery checks and the provider recovery demonstration below remain open.

**Current evidence for T39, T40 and T61.** Before a signed-in Codex turn, [account checks](../routing.md#diagnose-before-retrying) can hold the queue through a quota reset or a single delayed connection retry. The runner persists waits, isolates unrelated work and requires fresh admission. The browser test uses a controlled reset. Live plan work covers the successful path. After dispatch, controlled [Codex failure and restart cases](../../tests/plan-scheduler.test.ts) cover a failed turn, shared limits, unrelated progress and an owner-approved retry at the existing checkpoint. Automatic selection of a qualified alternative, other providers and a real quota incident remain open.

**Exit demonstration.** Exhaust the first pool mid-report. Finish from a saved checkpoint on the approved alternative. Repeat with both unavailable. The report waits without polling, another employee can continue and one refill wakes only eligible work. A late response cannot overwrite the result. Re-run after removing the old context and changing the target. Compare the actual inputs, evidence and total cost to the previous run.

## M3 · One inspector, three ways to reach it

**In progress.** In Office the user walks up to a person and opens an in-scene conversation. The usual side panels remain available in Floor and Logic. Keep command identity, pending work, evidence and unsent drafts consistent across views. See [walk-up interaction](../experience.md#office--visit-a-person).

1. Implement the [workflow interpreter](../runtime.md) and its dry run before the graph editor. Reuse the M1 duty as a published graph. Add typed branches, bounded joins, a visible explanation for each chosen edge, immutable versions and a preview of effects before publication.
2. Add the [shared employee controls](../experience.md). Implement Floor from the actual seat plan. Then bring up Office with simple original geometry, walking, selection and the same inspector. Add imported GLB rigs, matching sprites and reduced detail only after event identity and command parity pass.
3. Exercise the same hire, scope change, assignment, human upload and veto from each view. Save camera, selection and drafts locally. Keep role changes, acceptance, permissions and budget decisions in the runner.

**Exit demonstration.** Publish Miles from Logic, assign from Floor and walk to his desk in Office. Disconnect a view, change a decision and reconnect. All three must name the same employee, work, artifact and revision. Kill the 3D renderer mid-edit. Finish the task from Logic. No model calls arise from these switches.

## M4 · A department operates without a host

**In progress.** The first employee reports, evidence-backed internal decisions and free-form manager delegation are in the desktop prototype. The local trial produced different actions under changed objectives and completed an HR interview. [Leadership guidance](../leadership.md) belongs in replaceable prompt text. Keep observations in the written performance report, independent of execution and staffing. Recheck the role, evidence, budget and cancellation at every handoff. See [the latest observations](progress-through-c82f3f4.md).

The desktop now supports one-on-ones and group discussions with transcript delivery. Verify model-written minutes against the original remarks. Presentation controls, decisions linked to follow-up work and the full acceptance scenario remain open.

Use the [Friday review](../meetings.md) to introduce each capability exactly once. Add versioned files, Library guidance, internal requests, threads and mail. Qualify one tool that produces editable PowerPoint files and a separate reader that checks them. Let a decision meeting resolve incompatible data periods. Add live attendance, a companywide pause and paced release. Plan routine work from a charter and current evidence. Show business results, failed checks and attributed cost before enabling delegated replacement decisions.

Add [Creative time](../office.md) now that admission, metering and cancellation exist. Reuse the scheduler with a separate purpose, allowance and scratch space. Require a real metered creation and optional board pin. Interrupt another with a real assignment. A break cannot create a second task engine or inflate an employee’s performance.

**Exit demonstration.** Adam transfers CEO to Julian and remains Designer. Close every view. Marco requests artwork, obtains corrected data, holds a decision meeting and delivers an independently opened deck. Run the variants with an upload, veto, missed optional art and missing mandatory art. Only the last one must block delivery for the artwork. A second run on unchanged signals should introduce no needless conversation or approvals.

## M5 · Prove recovery before enabling real effects

Build the full [action broker](../actions.md) behind test connectors. The same broker owns proposal normalization, standing rules, explicit decisions, reservations, submission, reconciliation and stop. Exercise it against a separate test process that can accept a request, persist it and lose the response. Its receipt journal is the independent record of what actually happened. A mock that always fails before sending misses the most important failure.

Finish [backup, move and restore](../company-file.md). Include company records, immutable revisions, memory, current jobs, meeting barriers, usage holds, creative balances and unresolved actions. Restore into staging on a second computer. Fence the prior writer and rebind accounts once. Separate a final handoff from recovery of an older backup.

**Exit demonstration.** Run the USD 48 order under a USD 75 cap. Race another USD 30 request. Crash at every boundary from decision to settlement and repeat across a move. At most one purchase reaches the independent journal. USD 27 remains available while the order is uncertain. A forged key, retry, new provider, restored snapshot or change of view cannot create a second order. Repeat with an unresolved mail send and a canceled creative turn.

## M6 · Turn on connectors individually

Each row is an independent capability switch. Require a named account, minimum scope, test environment, read-back method, lost-response test, revocation test and operator-visible repair action. Keep credentials out of fixtures and replay logs.

| Order | First real operation | Evidence required to enable it |
|---|---|---|
| 1 | Mix Codex, Claude Code, direct API profiles and local OpenCode | Versioned results for cancellation, tool control, session recovery, usage and cross-employee isolation for each supported combination |
| 2 | Read one store location, then edit one draft title on a development store | Verified shop, expected previous value, approved diff, read-back and a separate authorized undo |
| 3 | Upload one accepted deck to Drive, then send one test email | Two independently reconciled receipts and a fresh content and access check before mailing the link |
| 4 | Route one inbound customer case to Reception | Duplicate intake collapses to one case, a disputed case escalates and a bounce reopens it |
| 5 | Buy one label in a carrier test environment | Verified unique label and amount after a lost response. Production spending needs separate authority and a bounded live proof. |
| 6 | Complete one supervised task in a disposable VM, then on a specifically attached host | Recorded stop, input cutoff, takeover, redaction and recovery for each supported computer-use provider |

**Exit demonstration.** An owner can see exactly which capabilities are proven, which are test-only and which are unavailable. Disable a connector during an active job. Leave its outstanding receipts visible and other departments operational. Never use a browser or shell to bypass a disabled API capability.

## M7 · Release the configurations that passed

Package and test clean install, update, rollback, offline inspection, one-file transfer and reconnection on the proposed macOS Apple silicon, Windows 11 x64 and Ubuntu 24.04 x64 targets. Recheck isolation, keyboard use, 3D failure, performance at 64 positions and first use with unfamiliar operators. Test remote runner loss and reattachment on any build advertising that mode. Run [the T65 trial](quality-control-1.3.md) for five actual scheduled workdays as well as under a controlled clock. Keep a daily record of accepted outputs, time blocked, actual usage and human interventions.

**Exit demonstration.** Publish a compatibility matrix with build and adapter versions, observed performance, known limitations, most recent restore result and evidence for supported live operations. An untested combination stays disabled or explicitly unavailable. A failure involving duplicate actions, secret disclosure, incorrect authority or data loss blocks the affected release even if the UI works perfectly.

## How to keep the build small

- **One job per change.** Each feature names an existing user action, a durable state change, an observable result and a failure test. A new room is justified only when it opens a real service. Put its direct action in Find too.
- **Parallel work has a boundary.** After M1 freezes the command and event format, rendering can proceed against recorded cases while runtime work continues. Connector teams can build isolated test services. Merge live behavior only through the corresponding gate.
- **Every change leaves a way back.** Disable new starts for a failing capability, retain evidence and reconcile in-flight work. Revert workflow versions for future work. For storage upgrades, test migration on a copy and restore the last verified state under the [recovery rules](../company-file.md). Never roll a live database back over later external effects.
- **Cut scope in this order.** Defer decorative motion, additional asset packs, extra connectors and additional deployment modes before compromising evidence checks, role boundaries, stop, recoverability or basic usability. Publish the reduced scope. Keep the full requirements open until demonstrated.

## M3 follow-up · Office furnishings

- [x] Restore visible greenery, build open and walled cubicles and improve the late-20th-century engineering office. Verify the 16, 32 and 64 seat routes and matching floor plans.
- [x] Allow one delegated decoration decision through Talk and a direct owner override. Verify isolation, malformed replies, restart and a real model turn.
- [x] Replace repeated notes with opt-in employee drawings and curated pictures. Test a real local model, a selected online source, restart, moves and invalid payloads.
- [x] Use the Goosnav chimera, distinguish the three view buttons, and compare matte ivory walls at desk and aisle distances.
- [x] Verify and publish the updated shared asset kit and runnable app. Check the packaged Linux entry point, browser controls, preview and rendering cost.

## Company templates · 27 December 2026

- [x] Load four editable companies in the existing wizard, with role-specific duties, teams and safe setup defaults. Retain the five existing choices and older template files.
- [x] Seed useful working documents, preserve reporting lines through roster edits, export and restore, and validate isolation and authorization.
- [x] Exercise every company through the wizard and desktop folders. Verify an actual model handoff, run release checks and publish the runnable build on main.
