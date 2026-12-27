# Release gates and acceptance tests

[Specification](README.md) / Verification · AO-01–43

A release earns a capability by demonstrating it. A scripted animation, generated status message or successful model exit cannot satisfy an integration test.

**Status** — The release criteria below define what an implementation must demonstrate. The runnable examples below exercise a limited set of decisions in isolation.

## Recommended order of delivery

| Gate | Demonstration required to advance |
|---|---|
| 1 · Durable work | Install on one reference machine. Choose a 16-, 32- or 64-position office, create a named human CEO, add Designer, give one real harness a read-only job, route one human contribution through My work and a checked artifact to a second employee, kill the runner, resume and show the evidence. Demonstrate an offline restore and company isolation early. |
| 2 · One company in three views | Publish a hire from Logic, direct a manager from Floor, walk to the new desks in Office and inspect the same records. Use an owner-supplied rig. Run the full simulated checkout trace across views. |
| 3 · Reliable delegation | Run the unattended marketing scenario with a credit interruption, a customer case, a Library update and an all-hands pause. Pass the mixed provider matrix, custom tool, credential lifecycle, live presentation, permission containment, memory, staffing and interruption tests. Move a real working company to a clean second machine. |
| 4 · Controlled effects | Pass the Shopify development-store test, test purchase, duplicate and crash cases, VM and attended-host tests. Move while a transaction is uncertain. Demonstrate cancellation and independent audit. |
| 5 · General release | Repeat the installation, upgrade, migration, accessibility and performance matrix on supported platforms. Require a separately authorized, low-value live transaction and live connector evidence before describing real spending or store writes as production-proven. |

Prefer narrow end-to-end demonstrations over a complete office scene with no working employees. Release notes must identify supported combinations, known limits, observed performance and the last successful restore test.

## Runnable examples

Run these from the repository root with Python 3.10 or later. They use only the standard library, synthetic state and local assertions. They do not launch real models or send anything. Each script is independent. The acceptance matrix still requires integration tests on the actual system.

| Example | What it exercises |
|---|---|
| [`python3 dev/examples/office_size.py`](examples/office_size.py) | Explicit size choices, seat inventory, reserved positions and safe resizing |
| [`python3 dev/examples/marketing_review.py`](examples/marketing_review.py) | Directory selection, transfer of leadership, human deadlines and vetoes |
| [`python3 dev/examples/dispatch.py`](examples/dispatch.py) | Synthetic provider depletion, late results, budget pacing and event-driven waiting |
| [`python3 dev/examples/all_hands.py`](examples/all_hands.py) | Pausing dispatch, passive listeners, offline bulletins and selective resume |

## How to run the reference scenario

Use [the Northstar fixture](examples/stock-check.json) and a controlled clock at 09:12 on Monday, 28 December 2026 in Los Angeles. All amounts in the trace use USD cents. The employee can propose a purchase only. A simulated owner controls a simulated supplier. Inject faults at the durable state transitions. No network, real credentials or purchases are involved in this fixture.

1. Load the fixture at event 101. Inspect Mina through all three selection methods. Compare the selected IDs, report contents, four-carton shortfall and unchanged spending capacity. The selected employee node and currently waiting decision node are distinct.
2. Approve in one view, send a duplicate from another and switch views while the result is loading. Verify one reservation. Compete with a USD 30.00 request after the reservation. It cannot fit.
3. Submit the supplier order, drop the response and kill the runner. Open the transferred copy paused. Verify the USD 48.00 hold survives. After establishing authority, reconcile the existing supplier order. No second checkout may occur.
4. Apply the receipt twice and then the settlement twice. The receipt changes the hold into a commitment. Settlement moves the amount into posted spend once. Remaining capacity is USD 27.00. Tomorrow’s stock count of eight plus four outstanding must suppress a second order.
5. Reset to the starting snapshot for each alternate case. No alternate case dispatches an order. An unverified amount or stock count must never be replaced with zero.

**Evidence to retain per test.** Build and adapter versions, operating system and hardware, isolated company ID, mode, sanitized command and event IDs, before/after state, external test receipts where applicable, assertions and failure diagnostics. Never retain secret material. Explicitly label simulation, sandbox and live evidence. Automated tests have no access to live credentials.

## Second scenario · Friday without the founder

[Workflow](meetings.md) · [Runnable decision example](examples/marketing_review.py) · [My work view](figures/my-work.svg)

From the repository root run `python3 dev/examples/marketing_review.py` with Python 3.10 or later. The standard-library example models one occurrence, a unique service lead and serialized runner events. It tests transfer of CEO duties, lookups, human intake, veto, timeout, duplicate delivery and replay. It takes validation and decision events as inputs. The full product must pass the following independent demonstration.

1. Start with Alex as CEO and Designer. Transfer CEO to Jules. Give Mara the recurring internal marketing review. Assign different execution profiles to Jules, Mara and Mina. Configure **Exceptions only** and an approved tool for making decks. Do not issue another human instruction.
2. Give the runner two data sets with mismatched periods. Close every view. Verify that a scheduled preparation job starts, a meeting leads to a single correction and the CEO makes the permitted decision. An earlier client session, prewritten dialogue or fixed countdown cannot supply the outcome.
3. As Designer, Alex sees one optional art request and zero executive approvals. Repeat the run with valid artwork, a veto and no response. Require the correct accepted cover or template in each deck. Repeat with mandatory original art and no response. Only the dependent delivery must wait.
4. Join mid-presentation, switch views and disconnect. Verify that the same speaker and slide persist, analysis continues and no decision or model turn duplicates. Download the exact deck, open it independently, check a metric and trace a follow-up action to a named employee.
5. Change a source, a role or a policy and rerun from a clean occurrence. The affected result must change according to the new facts. Measure owner prompts, user assignments, model calls, elapsed time, costs and verified outcomes separately. Default target for a healthy internal cycle is **zero required human approvals**, even when a human has a creative assignment.

## Acceptance matrix

Each row is a release criterion. A failed assertion blocks the affected capability.

| Test | Exercise | Pass condition |
|---|---|---|
| T01 · Clean start | On a clean OS account with no source checkout, create, reopen and import. Test no GPU, no network, missing CLI and interrupted install. | Example and Logic open offline. Supported setup is guided, errors are actionable and no previous company is damaged. |
| T02 · Shared connection | Connect one provider, run ten authorized employees, expire the credential during work, then try a different account. | One sign-in and one reconnect per profile. Only affected work waits. Account changes require rebinding. Revocation removes access. |
| T03 · Session isolation | For each supported harness, interleave employees A and B in similar folders. Restart A, remove its native thread, then change its provider. Disconnect the network for local inference. | A resumes only its own ID when available. Rebuild preserves approved facts and open obligations. B’s private markers never appear. No local-only traffic leaves the allowed boundary. |
| T04 · View parity | Switch modes 100 times during an active job with a draft reply, pending decision and incoming report. Repeat a command and omit one event. | Selection, draft and command identity survive. Missing events trigger a resync. One job, one action, no extra inference or approvals. |
| T05 · Concurrent edits | Hire in Logic, edit the same charter from two stale views, then move only the graph box. | One employee, one station, one duty. The stale edit shows a conflict. Graph layout changes neither physical seat nor work. |
| T06 · Walkthrough | Walk with each key set. Inspect a desk, ask a question, type movement keys and browse reports. Import short, tall and non-humanoid GLBs, a missing clip and a malformed pack. | Reachable desks, no selection through walls or movement while typing. Correct artifacts, stable identity, sensible scale and safe fallback. No remote asset fetch. |
| T07 · Floor control | Pan and zoom, move a desk assignment, select five people, transfer a job and compare one shared task with five copies. | No player appears. Floor and Office agree. One accountable lead by default. Copies require explicit count and budget review. No duplicate effect. |
| T08 · Graph semantics | Try an unbounded cycle, mixed currencies, an unconnected failure output and stale input. Simulate a valid graph, publish while work runs and revert. | Invalid graphs explain the offending edge. Simulation makes no calls. Running work keeps its version. Current safety restrictions apply immediately. No historical effect replays. |
| T09 · Hiring | Ask a manager to staff two roles. Reject a plan, then race two plans against a two-person quota. Have a child attempt to hire another manager. Retire a worker. | Rejection changes nothing. Only one valid team activates with prompts, triggers, limits and seats. Child escalation fails. Pending work and history survive retirement. |
| T10 · Time and delivery | Use a fake clock for both daylight-saving transitions, sleep through three runs, replay one webhook twice for two duties, then run an idle continuous employee. | One occurrence per rule, one fresh coalesced check, no backfilled purchases, one delivery per duty, no empty model loop. |
| T11 · Worker failure | Interrupt after each checkpoint, lose a heartbeat, deliver an old worker result and repeatedly return the same failed output. | Stale writes fail. Work resumes from verified state or waits for reconciliation. Retry limits stop churn. Other employees make progress. |
| T12 · Long memory | Run 100 turns, compact history, correct a target, inject an unsupported claim and delete the native session. | New context uses the corrected target, cites its source, preserves open obligations and flags the unsupported claim. The stale proposal is invalid. |
| T13 · Evidence and handoffs | Return “done” without a deliverable, fail a check and then supply an independently verified artifact. Ask “Why?” during execution. | No premature completion or downstream dispatch. Verified output unlocks one handoff. A read-only question causes no business mutation. Every view links the same proof. |
| T14 · Real connector | Authorize a Shopify development store. Read one inventory level. Approve a draft-title change. Inject stale title, wrong shop, missing scope, revoked token and GraphQL user errors. | Only the intended draft changes in the successful case. Read-back proves it. Failures are explicit, require repair where appropriate and never publish or silently switch stores. |
| T15 · Computer control | For both computer providers, test a disposable environment and a supported physical host. Inject hostile page text, redirect mid-click, start MFA, take over, disconnect and stop. | Unapproved domains, changes and sensitive capture are blocked. No queued input fires after takeover. Returning requires a fresh frame. Unknown effects enter reconciliation. |
| T16 · Spending | Race purchases over a cap, change a quote by one cent, reuse a decision, change account and attempt a purchase via a shell. Include a sandbox shipment purchase. | Correct amount and recipient once. No oversubscription or alternate route. Expired or altered requests need fresh approval. Shipment proof remains distinct from delivery. |
| T17 · Ambiguous purchase | Crash before submission, after marking submitted, after remote acceptance and before saving the receipt. Repeat reconciliation across a move. | No automatic second submission. Unknown exposure stays held. One matching receipt and one financial entry. A confirmed failure releases the hold. |
| T18 · Emergency | Pause one person, then stop all during a batch with a pending reservation, an in-flight transaction and one unreachable runner. Restart. | New local dispatch is fenced, unused holds released, input cut off, unknowns retained and remote status honest. Stopped state survives restart. |
| T19 · Company boundary | Give two companies the same display names and provider profile. Switch while results arrive. Attempt cross-company lookup, search, file access, export and mutation. | No data, rights, notifications, memories or artifacts leak between companies. Authorized background work continues independently. |
| T20 · Durability | Close the UI, kill the runner between commits, simulate disk full, rebuild views and restore after a failed update. | All acknowledged business changes survive. No phantom success, duplicate schedule or side effect. Background and quit behavior match the displayed setting. |
| T21 · Move and clone | Move one file to a clean machine without the original repo, local model, credentials or native history. Attempt simultaneous activation. Create a template copy. | Offline inspection works. No embedded credentials. Rebinding is per connection. Only one authorized writer can act. Template gets a separate identity and no live obligations. |
| T22 · Hostile save | Test wrong key, altered bytes, missing blobs, path traversal, excessive expansion, older and newer schemas and an existing newer company. | Unsafe input cannot run code or modify the destination. Supported migration preserves totals and history. Conflicts offer explicit choices and rollback. |
| T23 · Usability and load | Run the workload below, lose the 3D context, navigate by keyboard at 200% text size and use reduced motion. | Commands, inspector and stop remain usable. No lost selection or work. Record timing, frame rate and accessibility failures. |
| T24 · Business review | Open a summary after downtime with stale inventory, unsettled funds, an estimated model fee, one failed duty and one verified sale. | Display distinct states, source times and links. No fabricated totals, double counting or model charges to inspect stored results. |

### People, tools and autonomous operation

| Test | Exercise | Pass condition |
|---|---|---|
| T25 · Human and CEO | Start with a named human CEO. Add Designer, transfer CEO to an AI and try two conflicting transfers. Disable the successor, then exercise recovery. | One human, one desk, two jobs when requested. Exactly one active CEO. Correct reassignment, no stale executive rights or cross-role session access. Account controls survive. |
| T26 · Directory | Give two employees the same display name, change availability during lookup and race two requests. Try a gap in coverage, a conflicting primary and a circular handoff. | Each colleague is discoverable by role and ID. One eligible recipient per slot, or one reasoned escalation. No broadcast, private content leak or invented coworker. |
| T27 · My work | Upload bad and good files, disconnect, resubmit, veto, miss a deadline, race review against fallback and complete a no-file duty. | One item across views with correct role, brief and deadline. One accepted outcome. A timely submission survives until review cutoff. Veto persists across renamed requests and reboots. |
| T28 · Interactions | Use E in Office, right-click in Floor, and the node menu in Logic. Open a report, assign a file and inspect as a less privileged role. | Same employee, actions and evidence, at most five top-level choices. Unauthorized controls cannot execute. Leaving a menu creates no work. |
| T29 · Staffing | Promote, demote, change model only, try unsupported effort, then fire an employee during work with reports and a shared connection. | Preview and actual changes match. No silent cost or permission increase, loss of identity, orphaned work, old-worker write or shared key deletion. |
| T30 · Server Rack | Add a test key, rename, rotate unsuccessfully and successfully, try an endpoint swap, revoke during use and inspect an export. | Stable binding on rename. Unauthorized destinations receive nothing. Revocation blocks future calls. No raw secret in models, worker environment, recordings, logs, clipboard history created by the app or portable files. |
| T31 · Mixed providers | Use direct OpenAI and Anthropic APIs, Codex, Claude Code and local OpenCode in one company. Interrupt a streamed tool request and crash after a result commits. Disable a required capability. | No partial tool execution. Exactly one stored operation and correct protocol response per call. Unsupported duties block or use authorized fallback. Unaffected profiles keep working. |
| T32 · Supply Corner | Register local code and a remote tool. Test malformed output, an altered definition, excessive permissions, concurrent checkout, timeout and revocation. | Only qualified versions run. Independent jobs use separate sandboxes. Exclusive resources serialize. Revoked code cannot start. No permission comes from possession of a tool. |
| T33 · CMO deliverable | Request PowerPoint, then supply text renamed as a deck, stale metrics, invalid slides and corrected input. Request changes during a presentation. | Reject false completions. Downloadable editable deck opens in an independent reader, renders and cites matching data. The meeting remains on its pinned revision. |
| T34 · Decision meeting | Inject a conflict between departments. Repeat the trigger, remove the decision maker, exhaust the turn cap and restart during commitment. | One meeting per issue and evidence revision. Actual speakers contribute. No fabricated votes. One authorized decision and one set of follow-ups, or a named deferral. |
| T35 · Live attendance | Enter mid-sentence, change view, mute, ask, leave, reconnect and replay. Revoke attendance during a private slide. | One live cursor. No duplicate model turn just to observe. Local playback controls do not change the meeting. Revoked listeners receive no further content. Captions remain when speech fails. |
| T36 · Unattended work | Run Friday’s scenario with clients closed. Replay unchanged signals and introduce a fresh exception. | Work starts from the schedule, reaches checked outputs, remeasures the objective and sleeps. No needless meeting, repeated proposal, unbounded calls or executive prompt to the Designer. |
| T37 · Review modes | Preview default, custom and every-action rules. Compare a valid routine label, a rate above its delegated threshold, duplicate request and mandatory provider confirmation. | Decision records match preview given the same evidence. Permitted work proceeds, exact exceptions reach the configured reviewer, denials hold and required confirmations remain. No recursive approval prompts. |
| T38 · Move a working team | Move a company with a human Designer, AI CEO, veto, pending review, stopped tool and an interrupted meeting. | Restore exact roles, task history, scopes and decisions. Reconnect once per connection. No live credentials, stale tool leases, repeated follow-ups or automatic promotion of the importing user to CEO. |

### Capacity, communication and operational control

| Test | Exercise | Pass condition |
|---|---|---|
| T39 · Credit exhaustion | Deplete a shared pool midway through a deck with two aliases, a qualified backup and an unrelated worker. Then exhaust all eligible routes. Restart and refill one pool. | One incident per funding pool. No retries on an empty alias. Continue at the same verified checkpoint with the same identity and remaining budget. Unrelated work proceeds. When all routes fail, save and wait. Refill wakes eligible jobs once. |
| T40 · Distinct failures | Inject a temporary throttle, ambiguous billing failure, hard policy cap, malformed stream after success headers, local out-of-memory fault and uncertain send. | Cooldown or repair follows the cause. No rerouting around restrictions, charge reset, partial tool execution, duplicate send or switch from local-only to hosted inference. |
| T41 · Downgrade | Configure an employee’s three defaults. Let the employee choose a cheaper eligible path. Try raising effort, relabeling critical work, delegating to a stronger account and losing a mandatory tool. | User ceilings and quality checks survive. Unqualified work waits. The chosen downgrade affects one step. No hidden upgrade on retries or replacements. |
| T42 · Wait and wake | Hand off a report, give the same employee a routine ticket and deliver a stale answer followed by two copies of the correct answer. Repeat with no other work for an hour. | Ticket uses the authorized simple model. One report continuation. Zero model calls for waiting, empty inbox checks and idle visuals. A reply committed during setup or restart cannot be lost. |
| T43 · Burst | Replay the daily budget example with ten simultaneous reservations, delayed cost records, a changed time zone, a company move and resumed jobs. | At most two ordinary starts initially. Without released holds the third is eligible after 288 seconds. Protected funds and daily capacity never reset from a restart or move. |
| T44 · New company | Select each of 16, 32 and 64 at creation. Navigate back and forward, then save and reopen. Try an unsupported size. | Choice persists. Exactly one human station and 15, 31 or 63 remaining positions. All services and four wall conference rooms exist in each plan. Empty seats never dispatch. |
| T45 · Full office | Race two hires for one eligible seat, try allocating a team that cannot fit, then enlarge and shrink with unsatisfied assignments. | Capacity and role reservations hold. No partial hire, spontaneous room growth, displaced employee or extra model billing. A valid move preserves work and identities. |
| T46 · Break and board | Leave an office idle with default settings, then permit one creative turn, exhaust the allowance and assign urgent work. Pin an announcement containing instructions. | Zero default creative calls, no repeated wakeups, no borrowing from business funds. Ready work takes precedence. The pin grants no rights and starts no reply chain. |
| T47 · Files | Interrupt a large upload, modify a pinned file, remove access, import an untrusted script and move the company. | Previous bytes remain available to authorized users. No partial replacement, unauthorized preview, obsolete send or script execution. Retained files survive the move. |
| T48 · Correspondence | Send an instant question, internal mail with copied readers, a memo and a report. Replay each event. | Correct threads, recipients, pinned versions and one response obligation. No automatic reply storm, false approval or conversion to an external email. |
| T49 · Outbox | Upload a deck to Drive, lose the reply, change the intended audience, then interrupt email submission. | Verify the same file by ID and contents. Re-evaluate changed permissions. No duplicate upload, blind email retry, widened sharing or claim of receipt without proof. |
| T50 · Reception | Replay a customer message after losing a mailbox cursor. Attempt a request for another customer’s order. Hand off a disputed case, remove the receptionist and inject a bounce. | One case and accountable lead. No private disclosure. Coverage and deadlines remain visible. A failed response reopens the case and a refund still needs authority. |
| T51 · Metrics | Replay Mina’s overlapping work intervals, rework, billing duplicates, estimated costs and later settlement from the performance chapter. | 35 minutes elapsed, 27 active, eight exclusively waiting. The separate batch yields 80% first-pass and USD 0.40 per accepted output. Totals reconcile once without obscuring unknown costs. |
| T52 · Staffing decision | Compare a temporary outage, a repeated correctable quality failure and a role with no remaining demand. Revoke hire permission before a proposed replacement. | Infrastructure failure alone causes no firing. Replacement requires evidence, permissions and a better qualified candidate. A redundant role can end without backfill. Human staff are never dismissal targets. |
| T53 · Library | Onboard a new employee, publish a revised brand rule, retire a poster excerpt and add a conflicting draft. | Current scoped sections and source revisions reach the right jobs. Affected work rechecks. The poster updates. Old results retain provenance. No draft or notice can override granted authority. |
| T54 · All hands | At full occupancy, interrupt a normal meeting and active jobs, deliver a bulletin twice, complete a dependency, disconnect the host and restart the runner. | No ordinary starts during the address. One shared bulletin per message. No inference per listener. Resume only eligible work once at the latest safe checkpoint. Absent workers receive the bulletin before their next task. |
| T55 · Stop wins | During all hands, manually pause one employee, retire another, lose an Outbox response and invoke emergency stop. Replay adjournment. | No unwanted starts. An unresolved effect stays under reconciliation. Manual pauses, revoked rights, retirement and stop take precedence over resume. |

## Proposed numerical targets

Validate on a recorded reference laptop with four CPU cores, 16 GB RAM, SSD, integrated graphics and a 1920 × 1080 display. Use the full 64-position plan, 20 normally visible 3D characters, ten concurrent replayed worker streams, 500 graph nodes and 100,000 retained events. Keep model inference on a separate measured path. Also measure the 64-person all-hands view with reduced detail and caption visibility. Report observed results before promising a supported minimum.

| Measure | Target |
|---|---|
| Local accepted command to updated connected views | p95 ≤ 250 ms over 1,000 commands |
| Warm view switch with selection restored | p95 ≤ 500 ms over 100 changes |
| Ready to inspect a company from cold start | ≤ 5 seconds on the reference workload, with heavy assets loaded progressively |
| Active navigation | At least 30 fps in Office and 50 fps in Floor for 95% of sampled seconds over five minutes |
| Local stop | Close the dispatch gate and disable local automated input within 500 ms of the stop command. Measure external cancellation separately. |
| Durability | Zero acknowledged transactions lost under process termination. Zero duplicate external dispatches during the fault suite. |
| First-use study | At least four of five new users can create the example duty, locate the report and correctly say whether money has moved within five minutes without coaching. |

A fast animation cannot compensate for a failed safety assertion. A performance miss requires optimization or a narrower published hardware claim. A safety failure disables the affected live capability until corrected.
