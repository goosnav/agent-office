# Keeping work moving when a model stops

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Execution · AO-30–32, AO-39, AO-41

For persistent employees, wait for the bound provider during a transient outage and reconcile pending effects before resuming its exact session. An approved move to an incompatible provider starts a visible handoff from the saved checkpoint. This chapter records the existing bounded worker and earlier fallback design. [Session lifecycle](session-recovery-plan.md#native-session-lifecycle)

Marco is assembling the Friday deck when his provider reports that its credits are gone. His verified comparison and four completed slides stay in the File Room. The runner checks for a qualified alternative. If one is available, it resumes at the next unfinished step under Marco’s name. If none is available, his work remains saved and he can still run independent tasks on an eligible route. The user sees one clear incident with a repair action.

## Who chooses the model?

In **Manage → Change model**, the user sets each employee’s defaults by work class. A row shows the primary model, reasoning setting, allowed alternatives in order, minimum capability, usage limits, data boundary and who pays. Show whether each route is ready, in cooldown, out of credit or unknown. Preview affected duties and estimated cost before saving. A company template can populate the rows. Individual overrides survive template updates unless explicitly replaced.

| Work class | Example | Selection |
|---|---|---|
| Routine | Classify a straightforward ticket or summarize an internal note | Use a deterministic rule when sufficient. Otherwise use the simplest qualified model at low effort. |
| Standard | Prepare a sourced report or a small tested change | Start from that employee’s approved default. Allow a qualified downgrade for a simpler subtask. |
| Critical | Resolve conflicting evidence or verify a consequential change | Retain the configured quality floor, required tools and independent checks. Wait if none of the approved routes meets them. |

**Importance and urgency are separate.** A routine task becoming overdue increases scheduling priority. It does not entitle the employee to a larger model. The workflow sets the class from impact, sensitivity and verification needs. An employee can flag a misclassification for review. It cannot split a critical decision into several routine requests to lower its checks.

**Only the user can raise a default or authorize a stronger configuration.** An employee may choose a lower model or lower reasoning effort for the current step. Require a user-approved ordering of capability and effort, an equal or lower cost ceiling and preserved data policy. Reject incomparable profiles unless the user has explicitly classified the alternative. An employee cannot change its saved defaults, retry with higher effort, buy credits, manufacture a new account or ask a subordinate to bypass its ceiling. A manager can assign only approved profiles within the same bounds.

The runner may move laterally to an explicitly approved equivalent when a route fails. At each admission persist the effective ceilings for model rank, effort and maximum cost of this step. A change must preserve or lower every ceiling, including after automatic fallback, voluntary downgrade, restart or a refill. An effort-only downgrade qualifies. Fence every save, completion and failure by the current attempt ID. A late receipt can still update usage or an effect. A fresh independent step resolves its own default. Reworking a failed step under a more expensive profile requires user authorization. If a cheaper route cannot meet the contract, keep the better authorized route or wait. Never make a lower-quality result count as accepted to save tokens.

## Diagnose before retrying

**Implemented for signed-in Codex before dispatch.** The [account check](../src/runner/codexAccount.ts) reads account and allowance metadata before the runner claims the turn. A [saved wait](../src/core/planWait.ts) keeps the work queued with no prompt sent, lease or token hold. A confirmed quota applies to matching model aliases for the same account and CLI installation across active companies. Stopped companies stay unchanged and check when work resumes. The latest valid reset among exhausted windows permits another check. A missing reset, ambiguous restriction or changed login requires manual review in Server Rack. A metadata timeout gets one delayed check after 2–4 seconds, even across restart. A second timeout requires reconnecting. Import drops waits with the disconnected models.

The [scheduler checks](../tests/plan-scheduler.test.ts) cover restart, stop during inspection, alias matching and unrelated work. This path never retries a generation that might already have run.

**After a Codex turn starts**, a reported limit immediately holds the failed connection. The failed attempt and the hold commit together. An explicit sign-in or model rejection also holds that connection for repair in Server Rack. The runner records valid terminal usage, including input with zero output. Missing or ambiguous usage stays pending. It discards any partial instruction.

A reported limit triggers one account check without sending work. Only confirmed account metadata extends the hold to other aliases or sets an automatic check time. If the account is healthy or cannot confirm the restriction, the original binding waits for a fresh test and reconnect. Stop or a concurrent company edit invalidates a late check. Other queued work can continue on eligible connections. After correcting the issue, use **Retry task** on the failed assignment to keep the assignment ID and saved work. A queued retry still has to pass normal admission. The checks below include remaining design targets for alternative routes and other providers.

Track health at the narrowest reliable scope, such as a shared billing pool, workspace, endpoint, model or credential. Link aliases drawing from the same balance. A zero balance on one connection cannot take down unrelated work. Use documented status events, error details, reset time and remaining capacity where available. Store the source, observation time and confidence. **Unknown** is a valid balance display. Never invent a numeric balance or infer exhaustion from HTTP status alone.

| Observation | Runner response |
|---|---|
| Confirmed prepaid balance exhausted or included usage consumed | Mark the affected pool unavailable. Suppress retries across its aliases. Continue on an independently funded, preauthorized alternative within the same business limits. Otherwise wait for a refill, eligible reset or connection change. |
| Company, employee, task or provider spending restriction | Stop at that restriction. Changing keys or providers cannot evade it. An ambiguous billing restriction waits for classification. A policy cap requires its own reset or authorized change. |
| Temporary throttle or overload | Honor any no-retry directive and server cooldown. Share the cooldown among affected workers. Schedule bounded backoff with jitter or choose an approved available alternative. Never sleep inside a paid turn. |
| Expired login, revoked grant or missing permission | One reconnect or permission incident for the affected scope. Never route around denied access. Preserve work and service identity. |
| Network loss, incomplete stream, crashed CLI or local model out of memory | Discard uncommitted partial tool instructions. Save recoverable output as draft. Inspect the action ledger and usage before a bounded recovery. A local-only duty stays local. |
| Invalid input, context overflow, missing tool or unsupported output | Correct the request, select fewer relevant records or split the work without dropping mandatory context. If still invalid, route to the maintainer. Repeatedly sending the same request is a defect. |
| Unrecognized failure | Record sanitized diagnostics, request ID and last safe step. Quarantine the affected attempt and expose **Inspect** and **Retry when safe**. Preserve unrelated jobs. |

Adapters normalize failures even after a successful stream start. Count nested SDK retries toward the same limit as runner retries. A useful starting limit is two transient retries and two route changes per step across restarts. Confirmed exhaustion causes **zero** retry calls to the depleted pool. Persist visited routes, next eligible time and the recovery budget. A second failure cannot bounce work indefinitely between providers.

**Provider notes.** OpenAI documents multiple causes for a 429 and separate [error codes](https://developers.openai.com/api/docs/guides/error-codes) and [retry guidance](https://developers.openai.com/api/docs/guides/rate-limits). Claude also distinguishes [stream and billing errors](https://platform.claude.com/docs/en/api/errors) and [several limit types](https://platform.claude.com/docs/en/api/rate-limits). Where available, use [Codex account rate-limit events](https://learn.chatgpt.com/docs/app-server) for the signed-in account. A rate-limit observation alone cannot establish a cash balance.

## One handoff, the same obligation

1. **Stop the old writer.** Persist the failure and checkpoint. Cancel or fence the old attempt. Reject late output from the old lease. Keep the original employee, role revision, objective, work ID, output slot, deadline, approvals and remaining budget. Start a new attempt ID only after admission.
2. **Reconcile.** Keep consumed usage and reserve uncertain charges until reconciled. Check every outstanding tool operation. Reuse a committed result. An ambiguous upload, email, payment or repository change stays blocked under its original action ID. Changing models cannot repeat an external effect. Independent work may continue.
3. **Select.** Skip exhausted pools, restricted accounts, incompatible tools, unapproved data destinations and routes below the quality floor. Check cost, local resource availability and remaining headroom atomically. If a balance cannot be observed, permit only an explicitly authorized bounded attempt with sufficient local budget. Do not test every provider with a paid prompt.
4. **Continue.** Resume the exact compatible session where possible. Across providers start a new linked session with the verified charter, current Library revisions, necessary evidence, completed operations, outstanding decisions, rejected approaches and next step. Exclude secrets, private reasoning and unrelated transcript content. A validated section survives. A partial sentence or truncated tool call has no authority.
5. **Verify.** Apply the original acceptance contract. Write the old and new profiles, reason, checkpoint, usage and result into the [performance record](performance.md). If the handoff fails, show **Waiting for capacity** with affected duties, next check and responsible role. Keep the job inspectable and editable.
6. **Recover.** A refill, reset signal or deliberate **Check now** triggers one shared health check. Prefer a non-billable status request. If only an inference attempt can confirm recovery, use one eligible queued task under its normal budget. Gradually release queued work. Never switch a healthy in-flight attempt back just because the preferred route recovered.

One Server Rack incident summarizes all affected employees and lists **Use approved alternative**, **Reconnect**, **Adjust policy** and **Wait** as appropriate to the user’s authority. Show which jobs continued, which paused and why. Do not interrupt the user for every failed worker.

## Wait on a dependency, keep the employee available

The runner owns the queue. A model never needs to keep a conversation open to see whether another employee is finished.

1. Commit the request, expected result version, wake condition, deadline and continuation in the same transaction. Check for an already committed answer before sleeping. Persist the subscription so an answer arriving during shutdown cannot be missed.
2. Release the model slot, GPU and unneeded tool leases. Keep only the relevant business lock and unsettled reservations. Mark that work **Awaiting contribution**. A separate task can run under its own authorized context without contaminating the waiting thread.
3. Select the highest-priority ready work with sufficient capacity. Prefer deadlines and dependencies that unblock other people. Age deferred work, respect per-employee work-in-progress limits and allow only one active writing turn per employee. Do useful low-priority work on a routine profile. Do not create filler tasks.
4. A verified answer, permitted timeout, veto or other matching transition makes one continuation eligible. Duplicate, stale and unrelated messages do nothing. If the employee is busy, switch at a safe boundary when priority warrants it. Never abandon an in-flight effect to answer a message.
5. When business work cannot run, an authorized [creative opportunity](office.md) can claim spare capacity under a separate budget. Otherwise enter **Waiting** or **Idle**. No model polling, token-based timers, unsolicited summaries or recurring “anything to do?” turns. Deadlines, health events and provider reset timers belong to the runner. A company pause or [all-hands meeting](meetings.md) can hold a ready continuation without losing it.

## Keep the budget available throughout the day

Use the same [usage ledger](performance.md) for planning and reporting. Before dispatch reserve bounded input, maximum output, permitted reasoning and tool costs according to the route’s billing model. Count retries and all delegated branches. Enforce hard caps, concurrent slots, a short burst allowance and a longer refill rate per shared pool and company. Reconcile actual use and release unused reservations. A delayed or unobservable charge stays visible as pending exposure.

**Shared accounts.** Give each funding pool one admission authority across the companies using it. On a single runner keep an isolated table of pool IDs, reservations and cooldowns without company work data. Acquire a unique pool hold for the attempt before committing local admission, then verify both before dispatch. Cancellation can release a provably unused hold. Reconcile orphaned holds by ID on recovery and keep ambiguous ones. Serialize refill probes per pool. If independent runners cannot share this authority, allocate non-overlapping limits and distinct quotas or disable unattended shared use. Local controls cannot account for outside consumers until observed.

**Impossible requests.** When a reservation exceeds even a full burst bucket, show **Cannot fit** with the minimum required capacity and options to reduce the bounded turn, split safe work or have the owner change the limit. Never schedule a refill wake for an impossible request. An affordable but temporarily depleted request gets one durable eligibility time.

**Suggested control.** Let the owner set working hours, daily inference budget, a protected allocation for essential work, maximum burst and expected remaining demand. Limit ordinary spend to a refillable allowance over the active window. Protect capacity for later deadlines. Recalculate after new work, a time-zone change or a provider failure without minting a second day’s allowance. If work will miss its deadline, show the trade-off early. Never reduce a required check to make the forecast look better.

**Illustrative test.** For a USD 24 eight-hour budget, protect USD 4 for essential work and pace the remaining USD 20 at USD 2.50 per hour with an initial USD 1 burst ceiling. Ten simultaneous requests each reserving USD 0.40 can start at most two ordinary turns immediately, even with 64 staffed desks. Another USD 0.20 refills in 288 seconds. The third turn can then start if no other limits bind. Critical work may use its separate reserve. The USD 24 aggregate ceiling still applies.

[Run the fault and scheduling examples](examples/dispatch.py) for the boundary cases. They use synthetic capacity, a controlled clock and no paid provider.

## Local startup and missing credentials · 28 December

Before reserving a turn the runner checks Ollama's model list. A failed registry check queues the work without sending a prompt. Active companies share one delayed check 8–12 seconds later. If it still fails, start Ollama and reconnect a local model in Server Rack. Each employee's exact tag and digest must match before generation. A changed digest holds only that binding. Choose the replacement in Manage or restore the original and reconnect. A missing API key waits within that company for the same tested key and model. The runner never switches to a different provider on these errors.

Server Rack groups the affected work by connection. A request already sent to a provider still follows the original receipt and interruption rules.
