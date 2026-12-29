# Quality review · Baseline 1.3

**Archived at `c82f3f4`.** Follow the [active development index](../README.md) for the current architecture, build order and acceptance criteria.

[Roadmap](roadmap-1.3.md) · [Requirements](requirements-1.3.md) · [Acceptance matrix](acceptance-1.3.md)

**27 December 2026 · Reviewed against [00e6b3e](https://github.com/goosnav/agent-office/commit/00e6b3e4e2dd658f139374413762a1b3b04f9337)**

**Decision — start M1.** The design now defines a small enough first build and explicit failure behavior. The biggest remaining uncertainty is what each installed harness will let the runner observe, meter, interrupt and restrict. Prove that boundary with one real employee before investing in additional providers or production artwork. No application build, provider configuration or live business operation has passed release testing here.

## What was checked

Run `python3 -B dev/check_spec.py` from the repository root with Python 3.10 or newer. The [checker](../check_spec.py) verifies the links and cross-references, office inventories and Northstar trace, then runs all six example suites. It requires no network or account. The review run used Python 3.12.16.

| Evidence | Result | Limit |
|---|---|---|
| Requirements → acceptance → build order | 43 product requirements cover 66 acceptance cases. Each case has one first required milestone. | This proves coverage of IDs. The 66 product cases still have to run. |
| [Office size](../examples/office_size.py) | 4 checks on supported sizes, seat allocation and resizing | No pathfinding, rig or GPU test |
| [Marketing review](../examples/marketing_review.py) | 11 checks on roles, handoffs, decision replay, submissions, vetoes and recovery | Model inputs and file validation are simulated |
| [Dispatch](../examples/dispatch.py) | 13 checks on failure, model ceilings, wait conditions and burst pacing | One employee with a controlled clock |
| [All hands](../examples/all_hands.py) | 10 checks on recipients, pause, stop, duplicate events and release | Synthetic listeners and a concurrency limit |
| [Creative time](../examples/creative_time.py) | 6 checks on opt-in, competing requests, partial usage, restart, overrun and cancellation | One accounting day, synthetic provider receipts and a process-local lock |
| [Order recovery](../examples/dispatch_recovery.py) | 5 checks using real process exits and file-backed SQLite | One authorized writer, fixed order, independent local supplier journal |

**49 reference tests passed.** This count excludes the documentation and fixture checks. The results show which decisions can be reproduced with the supplied examples. They cannot certify the production runner.

## Defects reproduced in the earlier examples

Every row was reproduced against the previous revision and has a regression test in the revised examples. Critical findings could lose work, disclose restricted information or bypass a required decision. High findings could break continuity or exceed an operating limit. The last column names the additional product test.

| Risk | Reproduction and observed defect | Correction | Product test |
|---|---|---|---|
| Critical | End attempt 1, start attempt 2, deliver the completion from 1. The active attempt and queue were cleared. | Bind completion to the current attempt just like checkpoint writes. Ignore stale and repeated completions. | T60 |
| Critical | Queue the same work key twice. Both ran. | Reject duplicate work keys before admission. The persistent runner also needs a unique occurrence constraint. | T10, T60 |
| Critical | Read a saved CEO decision as another employee by replaying its ID. The old receipt was returned. | Verify current authority and bind the decision to its chair before returning a receipt. | T58 |
| Critical | The submitting Designer supplied the validation event and accepted their own file. | Separate trusted validation events from assignee commands. | T27, T58 |
| Critical | Add an employee after a broadcast. Catch-up delivered the previous bulletin. | Record the authorized audience at publication within the original roster. Recheck current access at delivery. | T64 |
| High | Deplete a primary and smaller fallback, then refill the primary. The same step ran at level 3, then 1, then 3. | Persist the effective model, effort and cost ceilings on every admission. | T41, T60 |
| High | Request lower effort on the same approved model. It was rejected. | Permit a strict effort reduction with no other increase and no loss of required capabilities. | T41 |
| High | Retry a committed veto after losing the reply. The second request raised a stale-event error. | Retain the receipt across restore and reject conflicting requests without replaying the operation. | T58 |
| High | Mark 64 synthetic workers ready, then adjourn. The example started all 64. | Queue eligible work and admit only available slots. The product test uses the actual maximum of 63 AI workers plus one human. | T43, T64 |

## Specification changes and the evidence still needed

These issues came from reading the contracts together. Each correction is a requirement for the implementation. Confirm it with the named failure case.

| Area | Ambiguity or failure path | Revised rule and remaining proof |
|---|---|---|
| [External actions](../actions.md) | An employee could supply a fresh business key for the same order. An operator decision might be mistaken for evidence. | Derive the obligation from trusted company, environment, store, location and SKU data. Preserve holds until proof arrives. Race two workflows with different observations and quotes in T66. |
| [Company transfer](../company-file.md) | A consumed approval could still appear runnable after a move. A snapshot taken at Reserved can lag the supplier. | Invalidate the old generation. Separate a fenced final handoff from an older backup, preserve uncertain exposure and reconcile the missing interval in T62. |
| [Usage and credit](../routing.md) | Two companies could each spend the last slot. A request larger than a full burst could wait forever. Per-call rounding could hide sub-cent use. | Reserve against a shared authority, detect impossible requests and preserve full tariff precision. Kill between reservations and test adapter retries in T61. |
| [Workflows](../runtime.md) | Two replies could each continue an ANY join. A waiting branch could hide another running one. | Store one winner per join and iteration. Show concurrent progress. Crash at the decision and check outstanding sibling effects in T59. |
| [Deliverables](../meetings.md) and [Outbox](../communications.md) | A failed draft could be published, or a modified Drive file mailed under the same ID. | Stage privately, accept exact bytes, then publish. Recheck file and audience before sending. Mutate bytes, folder and sharing independently in T63. |
| [Creative work](../office.md) | A passive break and a real model session shared ambiguous accounting. Idle tests could prohibit the feature entirely. | Opt into metered opportunities. Bound time, tokens and cost. Use separate context. Test a real piece, canceled usage, denied tools and a day boundary in T46 and T56–57. |
| [Performance](../performance.md) | Simultaneous work, waits and creative time could distort staff evaluations. | Count elapsed time once per employee. Charge creative costs to totals but keep them outside business yield and quality. Replay T51 and T56 together. |
| [Office](../office.md) and [people](../people.md) | B4 was presented as universal. A full company could appear to need an extra seat to transfer leadership. | Fix Northstar to 64 positions and C16. Treat role and seat changes separately. Test full occupancy in T25 and T44–45. |
| [Communication](../meetings.md) | A single meeting limit prevented parallel discussions. An address could trigger an uncontrolled restart. | Only all-hands is exclusive. Preserve other meetings, pause reasons and normal admission rules during T54–55 and T64. |

## Reproduce the hard failure

Run `python3 -B dev/examples/dispatch_recovery.py`. The child process exits abruptly at a known point. The supplier accepts every submission, including duplicates, and stores receipts outside the company database. The test can therefore detect an extra send even if local state looks correct. A competing USD 30 request must fail against USD 27 remaining throughout.

| Where execution stopped | Supplier entries before recovery | Required observation after recovery |
|---|---|---|
| Reserved on the same authorized writer, before submission | 0 | With all original conditions still valid, submit once and verify. A second recovery does nothing. |
| Submitted persisted, process died before sending | 0 | Keep USD 48 held as unknown. Recovery cannot infer the absence of a send from local state. |
| Supplier accepted, no local acknowledgment | 1 | Keep the hold. Reject a USD 49 mismatch. Apply the matching receipt once. |
| Receipt already verified | 1 | Keep one commitment and one receipt. |
| Older Reserved backup restored after supplier acceptance | 1 | Reconcile instead of treating the reservation as unsent. No second submission. |

Next run the same cuts through the actual broker, including competing processes, stop races, lease expiry, external read delays, a different destination machine and a real sandbox account. The reference test does not simulate storage corruption or power loss.

## Five-day operating trial · T65

Run the following sequence on a clean company with two authorized employees, the human in the Designer role and an independent expected-results log. Use controlled input snapshots and schedule one daily inventory observation. Keep real purchasing off. Use a standing internal reporting rule. A changed gap requires a checked exception note. Only a genuinely missing target should need the human with authority over that target.

| Day | Introduced condition | Expected business record |
|---|---|---|
| Monday | Eight cartons available, twelve required, none incoming | One four-carton exception with sources. The reviewer checks the arithmetic. No order. |
| Tuesday | Same observations, no new duty except the read check | One fresh observation linked to Monday. Zero business inference, repeat notes or reminders for the unchanged gap. |
| Wednesday | Four units now on a confirmed outstanding order. Leave a separate optional cover request unanswered. | Zero shortage. The reviewer sees eight available and four incoming. The cover follows the approved fallback at its deadline. |
| Thursday | Remove the stock count. Introduce a corrected count of six later. Exhaust the primary route while drafting the new explanation. | One data repair request. No guess at inventory. The approved fallback resumes from evidence and produces one two-unit exception with the same four incoming. |
| Friday | Record delivery of the four, giving ten on hand and zero incoming. Terminate the runner after committing the observation but before notifying the reviewer. | The same two-unit need remains open. The changed evidence is available once after restart. No duplicate proposal or request to restate the objective. |

Use the same supplier order identity for Wednesday through Friday. Report observation count, exception versions, duplicate sends, blocked intervals, owner prompts, accepted outputs and usage by purpose. Run a second pass with different quantities. A fixed script that always returns four must fail.

## Release decision procedure

1. **Record the run.** Attach build, platform, adapter and model versions, test ID, input revision, authority, fault location, event IDs, observed bytes or receipt, usage and verdict. Redact credentials. Keep simulated, sandbox and authorized live evidence separate. Mark an unavailable test **Unverified**.
2. **Prove the result independently.** Reopen the delivered file and recompute one material number from its sources. Compare the external journal to local obligations. Inspect settings and role changes from a second view. Repeat with previously unseen inputs to expose canned responses.
3. **Measure autonomy.** For T65 log every extra human prompt and its cause. Distinguish requested human work from approvals and avoidable intervention. Account for every due job, every paid turn and every pending charge. Any unexplained restart, missing occurrence or repeated wake blocks unattended operation.
4. **Stop on a critical failure.** Disable affected starts immediately for unauthorized action, cross-company disclosure, accepted work lost on restart, repeated external submission, incorrect spending capacity or failed stop. Preserve the records and reconcile outstanding effects. Reproduce with a failing test, fix the cause, rerun adjacent gates and attach the passing evidence before re-enabling.
5. **Keep the UI accountable.** Run the uncoached first-use exercise in the [acceptance matrix](acceptance-1.3.md). If people cannot tell who owns the work, what needs them and whether money moved, fix the shared inspector before adding another room or button.
