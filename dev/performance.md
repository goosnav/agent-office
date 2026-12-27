# Employee performance and staffing decisions

[Specification](README.md) / Management · AO-39–40

A manager should be able to answer three questions. What useful work did this employee deliver? What did it cost? What would improve if we changed the assignment, the employee or the process?

## One report, three levels of detail

Open **Progress → Performance** from an employee in any view. Show accepted work, quality, active time, leading delay and cost for the selected period. Compare with the previous equivalent period and the role’s targets. Select a number to inspect the contributing assignments, actual model choices, validation records, time intervals and charges.

**Company → Performance** groups the same records by department, role, employee, objective or execution profile. Filter by work type, difficulty, date and status. Keep archived employees available. Show evidence coverage and an as-of time. Viewing, filtering and exporting these records consumes no model calls. Apply company and role permissions to every drill-down and export.

Staffing reviews concern **AI employees only**. A workflow can show that it needs a human contribution and when it is due. The system must never score a human for termination, recommend removing the user or let a manager fire the human account holder.

## How to measure the work

The [runner](runtime.md) records events at assignment, dispatch, tool use, handoff, wait, resume, verification, acceptance, correction and closure. Include company, employee, acting role revision, objective, work and attempt IDs, event time and sequence. Pin the actual provider, model, effort, tool and pricing versions used for each segment, including fallbacks. Store the cause of each change. Derive metrics from those events and independent checks. An employee cannot edit their own results.

| Measure | Definition |
|---|---|
| Demand and delivery | Count distinct requested outputs, accepted outputs, open items by age, cancellations and failures. One recurring occurrence and output slot can earn one completion. Retries, slides, messages and revisions earn no extra completions. |
| Quality | First-pass acceptance equals first submissions accepted without correction divided by first submissions with a review result. Show numerator, denominator, pending reviews, rework and defects discovered after acceptance. Link each failure to a specific check. |
| Timeliness | Report on-time accepted items divided by items due in the period, including overdue unfinished items. Exclude cancellations before the deadline and show their count. Preserve original and revised deadlines. Show median and 90th percentile elapsed delivery times with sample sizes. |
| Outcome | Show the role’s business measure, target, baseline, observed result and source freshness. For Reception, pair resolution time with confirmed resolutions and reopened cases. An unanswered complaint cannot count as a successful resolution. |

**Time accounting.** Use a monotonic clock within a runner session and durable timestamps across restarts. Clip intervals to the selected window. Track each task’s elapsed time from assignment to acceptance or current cutoff. Split it into active execution, queued, waiting on a colleague, approval, provider interruption, other blocked time and unknown gaps. Preserve the blocker ID and responsible service. A missing heartbeat bounds measured activity at the last confirmed point. Flag the remaining gap until reconciled.

For a single employee, split intervals at every state change. Give each slice one label in order of precedence. Use confirmed business execution (union across tasks), confirmed [Creative time](office.md), an unobserved gap, a pause or passive break, ready but queued, exclusively waiting, then idle. Retain concurrent causes in each task timeline. A waiting report stays waiting even while its author works on another job. A late provider charge cannot create additional active hours. A worker can be busy while one assignment waits. An animated avatar, an open session and a queued reminder contribute zero active time. Keep raw provider and tool durations for diagnostics.

## Cost by employee

Use the same [dispatch and billing records](routing.md) that govern capacity and model selection. Keep a single work ID across provider changes and link charges from every attempt. A switch for lack of credit must not erase partial usage, reset the remaining budget or create another delivered result.

- Meter input, cached input, output and other billable units according to the provider’s definitions. Count each unit once. Convert cumulative counters to deltas within their original session. Deduplicate by provider account, request and usage record. Keep billable failures, retries, meetings and optional creative activity visible by purpose.
- Attribute each call to the employee who made it. A manager’s project total includes subordinate costs once. A meeting charges each participant’s calls separately and records shared rendering or audio once. Company totals sum unique ledger entries. Keep purchases made for the business in the [separate transaction ledger](actions.md).
- Show confirmed charges, estimated charges, pending exposure and unknown usage separately. Preserve currency and sufficient precision for sub-cent calls. Round only aggregated display totals. When an invoice arrives, reconcile with a linked adjustment. Never add an invoice on top of the estimates it replaces.
- A subscription can have zero incremental charge and a real fixed fee. Show shared fees as overhead unless a documented allocation rule distributes them once. Report local compute time and optional measured infrastructure costs. Missing rates show **Unknown**. Never present unavailable costs as free.
- Show creative minutes, tokens, cost, held capacity and remaining allowance in a separate row. Count the charges in company and employee totals. Exclude that row and its output from business cost per result, utilization for evaluation, defects, acceptance and staffing comparisons. Keep a commissioned illustration in the business totals.
- For a closed group of comparable assignments, divide attributable costs including failures and rework by accepted outputs. Display **No accepted outputs** when the denominator is zero. Disclose excluded fees, missing usage and open assignments before comparing periods.

**Worked example.** Mina spends ten minutes on a report, waits twenty minutes for a source, then spends five minutes finishing. She completes twelve minutes of independent work during the wait. The report took 35 minutes. Mina was active for 27 minutes and waiting without other work for eight. For a separate batch of ten closed reports, eight pass immediately, one passes after correction and one fails. USD 3.60 of confirmed total usage yields 80% first-pass acceptance and USD 0.40 per accepted report. A duplicated billing event must leave both figures unchanged.

## From evidence to a staffing decision

1. **Set the review rule before measuring.** Record the role’s quality floor, deadline target, cost envelope, comparable work types, minimum sample, review cadence and permitted decisions. A possible starting rule opens a review after two consecutive weekly misses with at least ten comparable completed reviews each week. Low-volume roles need a longer window. Show **Insufficient evidence** when coverage falls short.
2. **Diagnose the cause.** Compare like tasks under equivalent difficulty, source quality and deadlines. Inspect representative failures and exceptions. Keep provider outages, depleted credits, forced fallback, missing tools, unclear instructions and upstream delays visible in business results. Attribute failures to an employee only with evidence they controlled the cause. Never fire automatically on a single score, high token count or low utilization.
3. **Decide whether the job is needed.** Examine demand, backlog, seasonal obligations, unique capabilities, substitutes and coverage after removal. If another employee can absorb a continuing duty, reassign it explicitly. If the duty has ended, cancel its triggers. A manager with termination authority may then retire the AI employee and leave the station vacant. No automatic backfill.
4. **Test a correction if demand remains.** Specify what failed and change a relevant parameter, such as the instructions, validation rule, tool version or authorized model configuration. Compare the incumbent and candidate on the same representative cases, including unseen cases, in an isolated, budgeted trial. Disable external effects and customer messages. Require the saved quality and safety criteria before considering time or cost savings. Use the owner’s approved role templates and task-class defaults. Only the account owner can raise effort or model ceilings, change those defaults or authorize an upgrade. A manager cannot circumvent a limit by swapping profiles, role titles or employees.
5. **Apply the decision.** Retain, revise instructions, reassign, remove or replace. A replacement gets a new employee ID, a revised charter explaining the improvement and a follow-up review date. Preserve the prior employee’s history. Transfer only verified facts, open obligations and approved artifacts. Monitor a limited first batch and pause or revert to an approved configuration on regression.

A review records the manager, evidence snapshot, policy revision, alternatives, reason and expected outcome. Check authority again at execution. **Fire** and **Hire** require separate grants. A manager holding both may replace an AI employee without prompting the human under the configured [review policy](actions.md). Apply the [staffing safeguards](people.md) and reserve the transfer of the existing station atomically, even at the selected limit of 16, 32 or 64 positions. Count the human station in that limit. A trial profile has no live position or independent authority. A failed replacement leaves the prior assignment intact or safely paused. Enforce a replacement limit and cooldown per role to prevent repeated hiring loops. Route only unresolved exceptions to the designated decision maker.
