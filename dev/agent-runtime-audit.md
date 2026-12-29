# Agent Office runtime audit

**Baseline** [c82f3f4](https://github.com/goosnav/agent-office/tree/c82f3f42f4a708f2d9e75a2c570b418a2460acac) · 29 December 2026 UTC · [Recovery plan](session-recovery-plan.md) · [Reproducible probes](audit-probes.ts)

[State machines](#what-actually-runs) · [Provider access](#provider-access) · [Long tasks](#why-long-work-breaks) · [Operator controls](#stopping-steering-and-recovering) · [Office views](#what-the-office-actually-knows) · [Complexity](#where-the-complexity-is) · [Tests](#verification-record)

## Decision

**Keep the office and company records. Replace the default employee execution path.** At this revision you can leave a company running, receive files, ask for reviews and obtain real work from native tools. You cannot give a hire an ongoing Codex or Claude conversation and come back to supervise that same conversation. The program owns the next prompt, the tools it understands, the definition of progress and when the job ends.

For an owner running a business, the acceptance test is simple. Give a manager a stable objective, leave the office, have two employees work independently, intervene mid-task, restart the runner, then inspect the actual deliverables and any outside effects. Each employee should still know what they agreed to. What matters is the continuity of **identity, authority, context, commitments and evidence**. A continuously running OS process is optional.

The design documents already contain much of this intent. [Baseline 1.3 roadmap](archive/roadmap-1.3.md) calls for provider sessions. [Integrations](integrations.md) describes exact-ID resume, a single writer and visible recovery. [Codex qualification](codex.md) records a successful resume experiment and the objection that the provider could not guarantee a single request, hard output cap or exact tool set. Production optimized for those constraints. Later work restored some shell autonomy and accepted aggregate usage after generation, while retaining disposable conversations. The constraint that originally ruled out the better design is already relaxed on the native path.

### Findings in order of consequence

| Priority | What the owner experiences | Evidence | Decision |
|---|---|---|---|
| P0 | The same name and chat window mask a new provider conversation on every dispatch. | Source and shipped bundle, A2, native experiment below | Persist a native session per employee and compatible authority scope. |
| P0 | Giving employees computer access can put actions outside the approval ledger. A restricted event can generate a more capable follow-up. | A9, A12 and source. No outside action attempted. | Separate the worker's OS identity from control data. Bind capabilities to purpose and origin across handoffs. |
| P0 | An employee says they cannot start. The assignment closes successfully with no requested file. | A1, reopened SQLite and validated snapshot | Separate response, submission, acceptance and external confirmation. |
| P0 | One active generation blocks all other model generations. New instructions can arrive too late. | A3, A7 | One writer per thread, independent employees, explicit steering and bounded shared resources. |
| P1 | A staff announcement can cancel work. Reactivation leaves a blocked job. A stale Stop can fail. | A3, A4, A8 | Separate announce, drain, stop, resume and reconcile. |
| P1 | A desk can report the wrong worker or activity. A transfer can interrupt a different assignment than the title shown. | A5, A6 | Use a shared activity projection and exact work IDs for controls. |
| P1 | A manager's “delegate” can mean “get one short opinion.” A meeting can produce many disconnected follow-ups. | A10 and source | Distinguish asking from assigning. Preserve ownership until dependent results are checked. |
| P2 | Existing prompt, replay and rendering code would become expensive and fragile under live streaming. | Source, change counts, storage trial | Preserve old readers. Keep transient activity outside the company snapshot. |

P0 means incompatible with unattended business operation as requested. P1 means the supervisor can lose control or misunderstand work. P2 is work to contain before widening rollout. These priorities describe impact on the product.

## What actually runs

The desktop launcher starts a local Node runner and serves the compiled React client. Its authenticated loopback API acts for the **single human account**. The desktop writer is SQLite per company. The browser-only build uses IndexedDB, local rules and the example. In that build reading a snapshot can itself advance local rules. A Vite preview does not exercise unattended desktop execution. See [launcher](../launcher/storage.go#L106), [server](../src/runner/server.ts#L287), [browser client](../src/browser/client.ts#L46), [scripts](../package.json#L6).

There is **no persistent employee actor or employee execution state machine**. Execution is the product of several state machines. The employee is a roster row with a role, model binding, desk, revision, history boundary and pause/archive flags. Its display status is computed separately. The durable unit of model execution is a leased **turn** linked to a work ID.

```mermaid
flowchart TD
    UI[Owner command] --> COMMIT[Company transition and SQLite commit]
    CLOCK[Schedule or signed event] --> COMMIT
    COMMIT --> Q[Jobs, messages, reviews, meetings]
    Q --> PICK[Scheduler picks one eligible item]
    PICK -->|Unavailable before claim| WAIT[Binding or budget wait]
    WAIT -->|Reset or reconnect| PICK
    PICK --> CLAIM[Claim fresh lease and reserve usage]
    CLAIM --> INPUT[Construct bounded prompt]
    INPUT --> RUN[New CLI execution or inference request]
    RUN -->|Native path only| NATIVE[Provider can do several internal steps]
    NATIVE --> FIN[Parse final output and settle lease]
    RUN --> FIN
    FIN -->|Office command or lookup| OBS[Save observation, leave work open]
    OBS --> Q
    FIN -->|Plain task answer| DONE[Store result.md, job complete]
    FIN -->|Interrupted or invalid| BLOCK[Block or cancel, reconcile usage]
    DONE -->|Optional| FOLLOW[Review or new assignment]
    FOLLOW --> Q
    COMMIT --> VIEW[Office snapshots]
    FIN --> VIEW
```

### One company, several clocks

| Record | Entry and transitions | What survives |
|---|---|---|
| Company and employee | New working company starts unpaused with background off. `play` sets background and clears company pause. `pause` toggles company or employee. `allHands` and `reviewOnly` separately inhibit work. Archive removes a person from the active roster. | Company flags, profile revision and identity persist. Browser presence and running processes do not. |
| Job `W-` | `task` creates `task.txt` and `prepare`. Claim attaches a lease without a running stage. A tool receipt returns to eligible `prepare`. Peer consultation redirects the next claim. Human consultation waits. A valid final answer becomes `complete`. Failure can leave `blocked`, retry reopens, veto terminates. | Request, attempts, origins, consultation, artifacts, stage and history boundaries. No native conversation reference. |
| Message `M-` | Plain correspondence may have no state. A request goes `waiting → running → answered / failed / canceled`. A valid lookup can go back to waiting with a read receipt. Profile, review, mail, triage, briefing and reflection share this machinery. | Office conversation and linked replies. No live input stream to an active provider. |
| Management `D-` | A fresh qualifying job outcome can add a waiting judgment. Claim runs it. Evidence reads return it to waiting. A decision completes, fails or is canceled. An analysis or interview can produce a follow-up judgment. | Objective revision, assignment evidence, recipient, action, answer and review history. |
| Meeting `R-` | Waiting → one running speaker → waiting for the next or complete, failed or canceled. The chair closes. New meetings default to eight turns with a 3–64 range and a deadline of creation plus 10 minutes plus 2 minutes per turn. | Lines, interjections, handoffs, profiles, minutes and optional later attention. |
| Turn | A fresh lease records employee, model, work, start and usually a usage hold. `running → verified / failed / unknown`. A late metered finish on unknown can change it to failed and settle usage only. | Timing, response, observation, usage and sometimes step count and room. A verified turn can be a rejected file save or intermediate lookup. |
| Approval `A-` | Pending → rejected, canceled or approved. Staffing enacts on approval. SMTP records unknown before submission, then accepted on acknowledgement. | Bound proposal, votes, reviewer revisions and result. Payment approval alone moves no money. |

Source map for the table includes [schemas](../src/core/types.ts#L51), [company](../src/core/company.ts#L199), [work transitions](../src/core/work.ts#L218), [conversation](../src/core/conversation.ts#L124), [management](../src/core/management.ts#L432), [meetings](../src/core/meetings.ts#L9), [approval transitions](../src/core/approvals.ts#L53) and [usage](../src/core/budget.ts#L169).

Inventory and writing have their own useful completion rules. Inventory can wait in `target`, prepares a report and requires an independent review against calculated facts. The sample purchase has the special `approval → ordered / declined` path. Writing allows a draft, editor decision, one revision and re-review within four turns. A general task stores the human as its reviewer for compatibility but skips this review state. [Work](../src/core/work.ts#L70) · [Writing](../src/core/writing.ts#L96) · [Sample purchase](../src/core/company.ts#L560)

### How a turn wins the queue

1. A command carries company, request ID and expected revision. Replay checks the command and actor binding. The runner validates, commits and projects desk files. `ask` and `task` can kick an immediate tick. The server also ticks every 350 ms. [Transaction](../src/core/transaction.ts#L58) · [Server](../src/runner/server.ts#L250)
2. The scheduler fences invalid active leases, retries pending SQLite results and rotates companies. It checks meeting expiry before most exclusions. It skips paused, all-hands, busy and review-only companies. Without background permission, a company also drops out when the last visit is over eight seconds old. Reading a snapshot renews that visit. Losing presence stops later dispatches, without necessarily aborting the current turn. [Scheduler](../src/runner/scheduler.ts#L171)
3. For an eligible company it polls approvals and inbox, checks stock scheduling at roughly ten-second intervals, and admits a due calendar duty. Missed scheduled occurrences can be combined. External events enter through a separate authenticated intake and deduplicate by source and event ID. [Schedule](../src/core/schedule.ts#L211) · [Event intake](../src/core/eventWork.ts#L44)
4. Direct chat gets priority for up to three consecutive chat turns before ordinary selection. Otherwise a meeting can win. A briefing suppresses job selection. Jobs use the oldest eligible `updated` time. Management can alternate with jobs when both compete and nothing suppresses management. Remaining messages are fallback candidates, with profile work last. The priority rule is not a fairness guarantee. [Selection](../src/runner/scheduler.ts#L230) · [Messages](../src/core/conversation.ts#L34) · [Jobs](../src/core/work.ts#L144)
5. When a non-profile mail request is ready, `urgent` can exclude management while `ready` still wins over that mail. A7 held both M-1 and D-1 eligible while W-2 through W-14 ran first. Attention, desk scans and recurring goals also depend on an idle scan with a free generation slot. Unrelated workers can defer them indefinitely under sustained load. [Idle scan](../src/runner/store.ts#L405)
6. Codex and local model preflight can defer a binding before a claim. A missing hosted key also gates dispatch. A first check timeout or Ollama outage can produce a short timed wait. Repeated failures can require reconnection. Verified quota reset times can reopen eligibility. Claude installation checks instead run inside its execution path. A connection test exercises a small metered response without a company workspace. [Waits](../src/core/planWait.ts) · [Preflight](../src/runner/scheduler.ts#L259) · [Connection test](../src/runner/sources.ts#L78)
7. The winner gets `claim`, `answer`, `dispatch` or `speak`. A UUID lease and token reservation are committed before model work. `active` is keyed by company, but **any** active generation or global `checking` puts every overlapping tick into local-only mode. That excludes Ollama too. Other companies can still perform bookkeeping or deterministic local rules. Independent provider workers never overlap in this scheduler. [Claim](../src/runner/scheduler.ts#L299) · [Admission](../src/core/budget.ts#L251)
8. The runner builds a purpose-specific prompt, invokes the selected adapter and processes its terminal response. A verified observation can make the work eligible again. A new call then receives a new lease and a reconstructed prompt. The final commit may also add an assignment, approval, management review, or attention item. [Execution](../src/runner/scheduler.ts#L335) · [Settlement](../src/runner/scheduler.ts#L504) · [Commit](../src/core/company.ts#L738)

**Implication for long work.** The queue is serial even across different accounts. With 64 eligible desks and one 90-second generation each, the last would wait roughly 94.5 minutes just to start, before checks, continuations or other traffic. This estimate assumes every call occupies its full time slot. Raising the timeout alone would increase the potential wait.

## Provider access

| Route | Actual execution and memory | Access in this revision |
|---|---|---|
| Codex plan | `codex exec --json --ephemeral`. New scratch directory, no saved thread handle. It can run multiple internal model and tool steps per invocation. Account preflight also uses app-server, solely for metadata. | On eligible Linux/macOS work a scoped shell can read much of the company and write the employee files directory with shell networking disabled. The command ignores user config and rules, disables apps, plugins, web, browser, computer use, goals, memories, skill discovery and other features. |
| Claude Code plan | Print mode, `--no-session-persistence`, safe mode, strict MCP config, Chrome off. The adapter checks a session ID on an optional advisory and retains no native ID. Maximum eight internal turns with a workspace, one without. | Scoped Bash is read-only on a qualifying Linux setup pinned to 2.1.321 with personal plan and dependencies. Ordinary macOS use lacks that scoped path. An ineligible workspace can fall back to text. Full mode has a fixed six-tool set. |
| Billed API or Ollama | Standalone requests with Office-generated context. “Session” on a hosted key describes credential lifetime. | Office reads and commands as admitted. Some Ollama paths can invoke specially approved local scripts. They are not independent desktop sessions. |
| OpenCode | No production provider type or adapter. | The installed CLI is separate from the application. |
| Local rules and demo | Deterministic example and inventory logic. | Useful for testing the office and business rules without a model. |

Evidence in [plan arguments](../src/runner/plan.ts#L327), [launch and parse](../src/runner/plan.ts#L547), [Codex scope](../src/runner/codexWorkspace.ts#L46), [Claude arguments](../src/runner/claudePlan.ts#L29), [Claude qualification](../src/runner/claudeWorkspace.ts#L16), [plan identities](../src/runner/cliSources.ts#L300), [source types](../src/core/source.ts), [cloud](../src/runner/cloud.ts#L255) and [Ollama](../src/runner/ollama.ts#L181). The checked-in `build/runner.cjs` also has both disposable-session flags and no `thread/resume`. The rebuilt runner and `dist` files matched the checked-in artifacts byte for byte.

**The connection is separate from the conversation.** The [model binding](../src/runner/plan.ts#L142) identifies the alias, executable, version and account. It is shared by coworkers on the same configuration and can change on upgrade. Neither that digest nor a turn lease identifies a resumable conversation. The runner records no thread ID in the [employee](../src/core/types.ts#L51) or [turn](../src/core/types.ts#L189). [The Codex parser](../src/runner/plan.ts#L249) checks for a thread start and returns the final response without its handle.

**Eligibility depends on how the work arrived.** Ordinary chat, owner reply mail, private assessments and ordinary direct, scheduled or employee-created tasks can qualify. Event-root tasks, active consultations, art and decor, inventory, writing, approval votes, profiles, formal meeting speech and management dispatches do not. Enabling an all-model token limit disables native work, even with the machine grant. A manager may have a shell when answering the owner but lose it during formal supervision. [Gate](../src/core/nativeTurn.ts#L39) · [Workspace selection](../src/runner/scheduler.ts#L337)

**Full access changes OS privileges. Conversations still start fresh.** A startup file enables a runner-wide grant for eligible locally created companies, including new ones. The store excludes examples, review copies and identified imports. Removal is checked for future dispatches. It does not retract already launched commands. Both CLI paths still suppress native customizations. A worker running with the owner's OS permissions may reach control files, accounts or external systems without ever using the Office approval route. The program cannot guarantee a spending rule, separation of duties or rollback for those actions. [Grant](../src/runner/nativeAccess.ts#L29) · [Eligibility](../src/runner/store.ts#L372) · [Desktop warning](../docs/launch.md#full-computer-access)

**Two admission mismatches were reproducible.** A9 admitted a synthetic event at the store boundary. Its root had no workspace. A valid self-follow-up became an `employee/…` occurrence with the original job linked, yet the new dispatch received a workspace. A12 gave a private startup assessment an eligible workspace while its prompt said “No external actions.” These tests observed the arguments supplied to a fake provider. They demonstrate inconsistent capability assignment. No external write was attempted. An explicit policy allowing a reviewed change of authority would be different.

**An approved plugin is often just a document.** The Office reader pages approved skill text. The separate ChatGPT Apps integration performs a narrow set of Shopify reads. Neither establishes that the employee can discover, authenticate and invoke a native integration in its own conversation. A new design needs to show what a specific employee can actually use. [Plugin reader](../src/runner/nativePlugins.ts#L195) · [Apps](../src/runner/chatgptApps.ts#L133) · [Four Shopify queries](../src/runner/shopify.ts#L2)

## Why long work breaks

### The second turn reveals the architecture

Give E-101 a task to save `memo.txt` and report back. With a scripted first response of `@tools/save memo.txt` plus contents, the first lease ends verified, the file is versioned and the job stays in `prepare`. The second lease receives a fresh prompt quoting saved evidence, then a plain “Done” closes the job. A2 captured both invocations. With a native CLI the employee can also write a working copy itself. These are two different file paths. A native write does not by itself register an immutable task submission.

| Mechanism | Actual constraint | Consequence |
|---|---|---|
| Task assembly | 8,192 minus 2,048 output minus 192 overhead leaves **5,952 UTF-8 bytes** of Office input. Evidence excerpts up to 1,900 bytes, optional desk recall 640, role 720. | The provider can have a much larger native window. Office still drops older work or refuses the next prompt before calling it. The bound applies to injected task text. Native tools can read additional sources. |
| Talk history | Up to 14 recent filtered entries, each excerpted to 235 bytes with at most 1,750 bytes total after competing context. | A scrollable history looks continuous even when the current employee cannot see most of it. |
| Office continuations | One command at a time. Six observations initially. Distinct checkpoints after fresh evidence can extend by six to 30 on eligible non-hosted paths. A plan is one line up to 512 bytes. Chat reads cap at six. | Employees spend generations formatting instructions for the program. These limits are distinct from tool steps inside a CLI invocation. |
| Native CLI | 90-second run deadline, combined stdout/stderr cap of 1 MiB for native streams or 128 KiB for text. Native receipts allow up to 128 steps, 262,144 input and 16,384 output tokens in aggregate. | Large output, long work or unsupported events can invalidate the Office receipt after actual changes. Token validation happens after the provider acts. |
| Delivery | Office saves a flat, allowlisted text/source filename, up to 96 KiB of content. The portable editable-text path limits files, size and depth. | A real repo, deck, binary or external document can exist outside the task evidence and backup. A file on disk alone proves neither its provenance nor its acceptance. |

[Task assembly](../src/runner/task.ts#L172) · [History](../src/core/conversation.ts#L442) · [Limits](../src/core/task.ts#L11) · [Checkpoints](../src/core/adaptivePlan.ts#L63) · [Read protocol](../src/core/chatReads.ts#L10) · [Native limits](../src/core/nativeTurn.ts#L12) · [Process handling](../src/runner/plan.ts#L446) · [Task files](../src/core/taskFiles.ts#L7) · [Portability](../src/runner/workspace.ts#L435)

The distinction matters operationally. [A recorded trial](codex.md) needed 14 employee generations to check seven lot codes, with 54,754 input tokens and 389 output tokens. That trial comes from the project record and was not repeated here. A longer prompt or more `@tools` verbs would leave the same overhead structure.

### Initiative, supervision and handoff

- **Starting work.** Setup typically selects initiative for a non-hosted connected model. Startup can create one private briefing per available profile without existing prepare/review work. The employee can propose a self-task or pass. Disabling initiative cancels startup and reflection requests. It does not switch off every path capable of creating work. [Setup](../src/browser/Setup.tsx#L76) · [Briefing](../src/core/briefing.ts#L13) · [Company](../src/core/company.ts#L199)
- **Returning to work.** Attention comes from selected messages, decisions and meetings. There are also desk-file checks and optional recurring goals in `initiative.md`. Idle reflection normally starts no sooner than an hour, defaults to hourly, permits 15–10,080 minutes and checks prior activity. This is a scheduled decision to generate another job. There is no continuing provider-owned objective, next checkpoint or durable explicit wake requested by that employee. [Attention](../src/core/attention.ts) · [Reflection](../src/runner/reflection.ts#L12)
- **Asking.** `@tools/ask` pins a colleague or role on the parent job. Coverage includes backups, cycle checks and a human wait. Remote consultations require identical connection strings, while two local models can mix. A Codex employee and Claude employee cannot use this route together. These data boundaries deserve an explicit sharing policy. [Coverage](../src/core/coverage.ts#L10) · [Consult](../src/core/task.ts#L70)
- **Assigning.** A trailing `@task` in an eligible final response creates a new job with provenance. For an existing general task the parent must already be complete. A failed follow-up can leave it complete with `taskIssue`. The chain permits four hops, restricts returning to an earlier participant and permits limited self-follow-up. A manager can batch direct reports from eligible original owner requests. No general parent obligation waits for children, checks their evidence and reopens the same manager conversation. [Parsing and authority](../src/core/initiative.ts#L19) · [Assignment](../src/core/initiative.ts#L226) · [Commit](../src/core/work.ts#L82)
- **Managing.** The closest enabled supervisor policy, then company fallback, sees fresh completed or blocked work on the relevant claim/finish path. It deduplicates evidence and asks for a structured judgment. Under that protocol `delegate` builds a child `D-` analysis of up to 2,000 characters, with a possible further judgment. A10 confirms it creates no new `W-` job. Enabling a policy does not sweep the backlog. This is useful review behavior, poorly named for operations. [Policy routing](../src/core/organization.ts#L151) · [Observation](../src/core/management.ts#L200) · [Decisions](../src/core/management.ts#L492)
- **Meeting.** A chair selects the next speaker within the limit. The chair's last line supplies minutes. Private assessments can independently propose self-tasks. The recorded [meeting replay](archive/progress-through-c82f3f4.md#native-access-and-meeting-recovery--28-december-2026) describes three overlapping briefs. There is no binding shared action list with a single accountable assignee per decision. Keep the room and transcript. Let attendees explicitly accept or decline a named commitment.
- **Firing.** A qualifying direct `@dismiss` response or management judgment can originate a proposal. `staffChoices` checks the manager grant, rank, direct reporting line, workload and team fit. `Store.recordStep` stages an independent review bound to the proposal and local `PRL.csv` policy. Owner review is the default. The proposer and target cannot review it. Once approved, the program rechecks eligibility, updates reporting and archives the employee. The desktop runner rechecks the binding and a 24-hour review window on approval. **A11 passed through restart.** This is solid business logic worth exposing as a typed action. A busy report can be ineligible until duties are transferred. [Personnel](../src/core/personnel.ts#L24) · [Staffing](../src/core/staffing.ts#L16) · [Staging](../src/runner/store.ts#L754) · [Votes](../src/core/approvals.ts#L53) · [Revalidation](../src/runner/approvals.ts#L105)
- **Approving.** A reviewer request shares the ordinary `ask` slot. An already pending owner question can prevent an AI review from being created or advanced. Store and poll error paths can record a staffing error or cancel a review. This is a source-level risk. Queue review requests independently and surface their waiting reason. [Question exclusion](../src/core/conversation.ts#L134) · [Vote request](../src/core/approvals.ts#L58) · [Polling](../src/runner/approvals.ts#L127)

### Stopping, steering and recovering

| Intervention | Actual consequence |
|---|---|
| Owner sends a correction | A plain message can be linked to one unambiguous unfinished job. Only qualifying **answered** guidance enters a future prompt, up to two messages within a 960-byte allowance. A3 finished the current job before this happened. |
| Owner presses Stop | The toolbar sends a revision-checked pause. A3 showed a stale revision is rejected after a claim. Automatic refresh excludes pause. Stop all has a separate runner path with pause markers and fencing. |
| All hands | Posting an address calls the stop routine with an exception for pending human consultations. It cancels pending reviews, questions, dispatches and meetings and interrupts active work. Adjourn clears the flag and can seed briefings. A4's running job remained blocked. |
| Runner restarts | On open the store validates the snapshot and journal, reprojects files and interrupts persisted running turns. A8 reopened a job as blocked with unknown usage. Play did not restart it. A late receipt settled usage without accepting its answer. |
| Owner retries or changes staff | A blocked unfinished task can return to prepare. Reassignment and incompatible profile changes separate historical context. Selected local model changes can carry validated drafts and observations. These are Office-level handoffs. |
| SQLite save fails | One proposed result per company can wait in RAM. A retry only retries the commit. A changed company snapshot fences stale output. A crash before commit loses the proposed answer and leaves an abandoned lease. |

[Steering](../src/core/steering.ts#L47) · [Toolbar](../src/main.tsx#L526) · [Retry list](../src/browser/client.ts#L216) · [Stop](../src/core/company.ts#L106) · [Address](../src/core/company.ts#L466) · [Reopen](../src/runner/store.ts#L302) · [Late usage](../src/core/work.ts#L283) · [Retry](../src/core/company.ts#L507) · [Handoff](../src/core/localResume.ts) · [Pending result](../src/runner/pendingTurn.ts)

The honest unknown state is a strength. Restarting a native thread restores history where supported. It cannot establish whether a previously started upload, mail submission or payment happened. Resolve effects before asking the employee to repeat work.

## What the office actually knows

[![Two employees seated at the conference table during the isolated three-turn browser test](figures/office-audit-meeting.png)](figures/office-audit-meeting.png)

*Current build, disposable company, scripted local responses. The room rendered, the owner could select both attendees, interject and return to the floor. The footer shows one running turn. The room itself cannot establish that two agents are working concurrently.*

Preserve the shared [view interface](../src/views/spatialPlan.ts#L4), [movement](../src/views/spatialMovement.ts#L366), [world](../src/views/spatialWorld.ts#L554), picking, camera, layout, avatar assets, meeting shortcuts, desktop and compact interactions. Animation does not dispatch model work. The integration boundary needs repair.

- **Presence.** [Desk status](../src/browser/shared.tsx#L71) takes the newest job containing someone as owner, reviewer or collaborator and calls any lease “Working.” A5 showed one active employee and a working human requester. After an older job restarted, its owner showed “Result returned” from a newer completed one. A6 showed “Available” during a running chat. The [footer](../src/main.tsx#L740) instead counts running turns.
- **Transfer.** [Floor](../src/views/Floor.tsx#L717) confirms the title supplied by `task(employee)`. [Main](../src/main.tsx#L359) independently searches for an owned job without a report. A5 displayed completed W-2, selected W-1, reassigned it and interrupted its active lease. The probe exercised the selectors and command directly. A pointer drag remains untested. Store the selected work ID, source, recipient and expected work version through confirmation.
- **Activity.** The runner buffers native output until process exit. It discards much of the provider's progress and exposes a count and optional category. [Room classification](../src/runner/codexWorkspace.ts#L97) can treat a successful command merely mentioning “library” as a visit. [Recent visits](../src/views/workTravel.ts#L11) can also infer one from a citation in an assignment. These are retrospective illustrations within a 20-second window. Show a timestamp and distinguish observed work, inferred activity and unknown state.
- **Activation.** [Home](../src/browser/Home.tsx#L119) uses `play`. [Toolbar](../src/main.tsx#L526) uses `pause(false)`, retaining the previous background setting. [Runner status](../src/runner/server.ts#L83) counts unpaused companies even when an absent view prevents the next dispatch. Show operating policy, connection, and actual active employees independently.
- **Logic and space.** [Graph validation](../src/core/graph.ts#L232) expects specific templates. A general assignment's diagram cannot show arbitrary provider actions. [Hiring](../src/core/team.ts#L73) and roster validation require a valid station, with availability influenced by [role-name patterns](../src/core/seats.ts#L16). Keep office plans as presentation. A legitimate hire should be able to start remotely if the room is full.

## Where the complexity is

At the baseline there are 38,430 TypeScript/TSX lines under `src`. Core and runner account for 23,529 of those. In the last 30 commits touching `src`, `types.ts` changed 20 times, `company.ts` and `runner/task.ts` 19 each, `restore.ts` 18, `scheduler.ts` 16 and `store.ts` 15. Frequent changes make these good candidates for inspecting coupling.

| Disposition | Code and rationale |
|---|---|
| Preserve and characterize | SQLite exclusive writer, transactional evidence, request receipts, scope checks, versioned profiles, team graph, schedule occurrence keys, event deduplication, independent reviews, mail unknown state, backups, desktop packaging, working views. These solve business problems a provider cannot own alone. |
| Replace for native employees | `Scheduler.tick` combines admission, fairness, domain selection, prompt construction, capabilities, execution, output parsing, retry and settlement. `runner/task.ts` and `conversation.ts` repeatedly rebuild employee context. `chatReads.ts`, `adaptivePlan.ts`, parts of `resources.ts` and the final-line parsers substitute generated prose for a typed interface. |
| Split | `company.ts` combines business changes with implicit side effects. `work.ts` routes by ID prefix. `restore.ts` revalidates historic response protocols. Keep a version-one reader and move new events to explicit kinds, causes and object IDs. Keep the validated operations behind the old syntax. |
| Make optional | Deterministic inventory, constrained writing review, custom scripts and small-model text workflows are useful specialties. Move their limits out of native employee execution. Keep art, decor, moods and meetings out of routine prompt and scheduling decisions. |
| Defer | Distribution cleanup. 149,192,304 of 160,033,979 tracked logical bytes are the three runtime archives, launchers, `dist` and `build`. That is about 93%, before Git compression. Preserve clone-and-run until replacement releases are tested. No history rewrite. |

One scaling trap matters immediately. Every transition [clones the company](../src/core/company.ts#L674). [Database.save](../src/runner/store.ts#L225) appends events and evidence then rewrites the complete JSON snapshot. A changed [snapshot request](../src/runner/server.ts#L250) returns the whole value. [Office](../src/views/Office.tsx#L62) rebuilds walk controls when the staff status string or file count changes. Feeding token-level events through this path would repeatedly serialize history and rebuild the scene. Keep transient detail out of it. The journal contains descriptive strings and some typed payloads. It lacks a full command history for recreating the company from scratch. Preserve the snapshot and evidence together.

## Verification record

Application runs used a disposable `git archive` of the baseline on macOS arm64, Node 24.15.0 and npm 11.12.1 with new application homes. No existing company, paid generation, external delivery or real employee access grant was used.

| Check | Observed result and boundary |
|---|---|
| `npm ci` and `npm run check` | Initial sanitized environment without `TMPDIR` produced six failures in plugin discovery and workspace assertions. macOS resolves `/tmp` to `/private/tmp`. With a real absolute temporary directory, unchanged sources passed lint, **738 tests passed, 24 skipped**, typecheck, runner and client builds, and **49 reference tests**. Three lint notices and a bundle-size warning remain. Skips include Linux-specific isolation, CLI and opt-in integration tests. |
| [Audit probes](audit-probes.ts) | **12 of 12 reproduced**. Real transitions, SQLite, the production scheduling algorithm and UI selectors with injected provider answers or receipts. A1–A10 and A12 characterize current behavior, including defects. A11 protects an existing strength. These are intentionally outside `npm test`. Run `node --import tsx --test dev/audit-probes.ts` in a dependency-installed checkout. A9 and A12 use Linux/macOS eligibility. |
| `npm run test:storage-load` | 240 synthetic jobs, 24 employees, four intermediate reopens, final revision 491, ZIP round trip, no pending holds. About 22.8 seconds total, p95 claim plus finish 51.5 ms on this run. Serial storage test only. |
| Browser scripts | `browser.mjs`, `home.mjs`, `motion.mjs` and `meeting-room.mjs` passed on a fresh build with Playwright using installed Chrome 159 in disposable profiles. Only the browser channel and a motion screenshot were added in the temporary copies. Exercised setup, office views, backup/reopen, bulk controls, mobile, 3D motion, meeting seating, captions, interjection and two synthetic follow-ups. No native launcher certification. |
| Native continuity experiment | The exact production route never resumes. The separate [fixture](../src/runner/codex.ts#L92) and [test](../tests/codex.test.ts#L97) use an isolated, credential-free loopback Responses server. In a scratch copy I targeted macOS and installed Codex 0.180.0 in place of Linux 0.172.0, logged synthetic request history and exposed stderr. The first run found `message_user` instead of the expected `request_user_input`. After updating **only that expectation** for the second run, the four-turn test passed. Fresh app-server processes resumed two distinct IDs, each third/fourth request carried only its own earlier inventory prompt plus the new one, usage matched and the fourth turn was interrupted. Temporary-home helper alias warnings occurred. This establishes protocol feasibility only. |
| Limits | No live Claude, OpenCode, account-backed plugin, computer-use, outbound business or multi-day unattended trial. No Windows/Linux device trial. A generic inventory scan passed its three executed checks and skipped 16, including unavailable dependency and security analyzers. This is a runtime and design audit. |

Reproduce the source measurements with `git ls-tree -lr c82f3f4`, `git ls-files src` filtered to `.ts` and `.tsx` and `git log -30 --format= --name-only c82f3f4 -- src`. On macOS, use the canonical path of a disposable temporary directory for `TMPDIR`. Keep the baseline and the [replacement acceptance criteria](session-recovery-plan.md) distinct. Once the fixes land, new tests should prove the corrected behavior.
