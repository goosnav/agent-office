# Release gates and acceptance tests

[Specification](README.md) / Verification · AO-01–18

A release earns a capability by demonstrating it. A scripted animation, generated status message or successful model exit cannot satisfy an integration test.

**Status** — The tests below define what the implementation must demonstrate. They have yet to run against a product.

## Recommended order of delivery

| Gate | Demonstration required to advance |
|---|---|
| 1 · Durable work | Install on one reference machine. Give one real harness a read-only job, send a checked artifact to a second employee, kill the runner, resume and show the evidence. Demonstrate an offline restore and company isolation early. |
| 2 · One company in three views | Publish a hire from Logic, direct a manager from Floor, walk to the new desks in Office and inspect the same records. Use an owner-supplied rig. Run the full simulated checkout trace across views. |
| 3 · Reliable delegation | Pass the provider matrix, scheduled and continuous execution, permission containment, memory correction, staffing quotas, graph and interruption tests. Move a real working company to a clean second machine. |
| 4 · Controlled effects | Pass the Shopify development-store test, test purchase, duplicate and crash cases, VM and attended-host tests. Move while a transaction is uncertain. Demonstrate cancellation and independent audit. |
| 5 · General release | Repeat the installation, upgrade, migration, accessibility and performance matrix on supported platforms. Require a separately authorized, low-value live transaction and live connector evidence before describing real spending or store writes as production-proven. |

Prefer narrow end-to-end demonstrations over a complete office scene with no working employees. Release notes must identify supported combinations, known limits, observed performance and the last successful restore test.

## How to run the reference scenario

Use [the Northstar fixture](examples/stock-check.json) and a controlled clock at 09:12 on Monday, 28 December 2026 in Los Angeles. All amounts in the trace use USD cents. The employee can propose a purchase only. A simulated owner controls a simulated supplier. Inject faults at the durable state transitions. No network, real credentials or purchases are involved in this fixture.

1. Load the fixture at event 101. Inspect Mina through all three selection methods. Compare the selected IDs, report contents, four-carton shortfall and unchanged spending capacity. The selected employee node and currently waiting decision node are distinct.
2. Approve in one view, send a duplicate from another and switch views while the result is loading. Verify one reservation. Compete with a USD 30.00 request after the reservation. It cannot fit.
3. Submit the supplier order, drop the response and kill the runner. Open the transferred copy paused. Verify the USD 48.00 hold survives. After establishing authority, reconcile the existing supplier order. No second checkout may occur.
4. Apply the receipt twice and then the settlement twice. The receipt changes the hold into a commitment. Settlement moves the amount into posted spend once. Remaining capacity is USD 27.00. Tomorrow’s stock count of eight plus four outstanding must suppress a second order.
5. Reset to the starting snapshot for each alternate case. No alternate case dispatches an order. An unverified amount or stock count must never be replaced with zero.

**Evidence to retain per test.** Build and adapter versions, operating system and hardware, isolated company ID, mode, sanitized command and event IDs, before/after state, external test receipts where applicable, assertions and failure diagnostics. Never retain secret material. Explicitly label simulation, sandbox and live evidence. Automated tests have no access to live credentials.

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

## Proposed numerical targets

Validate on a recorded reference laptop with four CPU cores, 16 GB RAM, SSD, integrated graphics and a 1920 × 1080 display. Use 100 employees, 20 visible 3D characters, ten concurrent replayed worker streams, 500 graph nodes and 100,000 retained events. Keep model inference on a separate measured path. Report observed results before promising a supported minimum.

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
