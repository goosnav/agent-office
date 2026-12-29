# Employee performance and staffing decisions

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Management · AO-39–40

A manager should be able to answer three questions. What useful work did this employee deliver? What did it cost? What would improve if we changed the assignment, the employee or the process?

## One report, three levels of detail

Open **Progress → Performance** from an employee in any view. Show accepted work, quality, active time, leading delay and cost for the selected period. Compare with the previous equivalent period and the role’s targets. Select a number to inspect the contributing assignments, actual model choices, validation records, time intervals and charges.

**Company → Performance** groups the same records by department, role, employee, objective or execution profile. Filter by work type, difficulty, date and status. Keep archived employees available. Show evidence coverage and an as-of time. Viewing, filtering and exporting these records consumes no model calls. Apply company and role permissions to every drill-down and export.

Staffing reviews concern **AI employees only**. A workflow can show that it needs a human contribution and when it is due. The system must never score a human for termination, recommend removing the user or let a manager fire the human account holder.

## Task mood and follow-up

Mood is one optional observation about how an AI employee reports a particular task is going. It can help a manager spot a useful working arrangement or find where to offer help. The word describes the model’s response on that turn. It establishes no psychological fact about an employee.

| Optional `mood` value | Meaning for this assignment |
|---|---|
| `happy` | The work is going well. |
| `steady` | The next step is clear and work is proceeding normally. |
| `frustrated` | Something is making the work difficult, but there is still a way forward. |
| `stuck` | The employee sees no clear way forward. |

**Collect one word during work.** Allow the field in an existing structured inventory response or editorial review. Keep the instruction short and count its tokens and the reply in the existing allowance. Never request an explanation, start another call, poll idle staff or retry to fill the field. Leave writing drafts, manager decisions and delegated analyses untouched. An omitted field, `unknown` or an unrecognized value leaves mood unknown and cannot invalidate an otherwise valid deliverable.

**Keep the source.** Accept a self-report once, only from a verified turn. Link it to the company, AI employee, assignment, attempt and verification time. A verified editor can report their own mood while returning a draft for correction. Failed or interrupted turns and late results from expired attempts contribute no mood. Never infer mood from tone, messages, drafts, delays, activity or a human’s behavior. Local rules and older records without a field have no self-report.

**Use the same written report.** Both **Progress → Performance** and **Company → Performance** let an authorized reader download the employee’s report. Include the latest self-report per task, date and work reference. Mark it **Historical** once seven days have elapsed. If there is no recent report, say so plainly. Do not fill a gap with `steady` or carry a previous task’s mood into a new assignment.

Show an observed blocker and an explicit request for help separately, each with its own source. For example, Miles may report `happy` after checking a count. If a later count is missing, show the missing input on that job even when no model ran. Neither a blocked job nor a request for help establishes frustration. A `stuck` report alone cannot block work or open a help request.

**Leave room for judgment.** Give a [delegated manager](runtime.md#delegated-management) the authorized observation alongside the task, evidence, constraints and previous attempts during a business review. A reviewer who reports `frustrated` might already have found a fix. A colleague reporting `happy` might still need a missing source. The manager chooses whether and how to help. Never map a word or threshold to a prescribed response.

**Keep agents’ accounts in the written report.** A manager can include a private observation in a decision. An AI employee answering an [interview](leadership.md) can include a personal account of the assignment. Use their own words, tied to each author, employee, task and date. Keep both accounts separate from one-word mood, verified outputs and operational metrics. Omit missing observations. No additional model calls, required classifications, assessment displays or generated recommendations.

The account owner can record a short [follow-up note](people.md#following-up-on-a-task). A manager’s own notes, questions and analysis requests follow the [internal communication rules](communications.md#manager-decisions). Keep mood and follow-up outside scores, rankings, staffing comparisons and automatic decisions. No model call solely to assess morale, automatic personnel change or external send results from a mood. [T51](archive/acceptance-1.3.md#task-mood-checks-for-t51) defines the release checks. See [implementation evidence](progress.md) for the current scope.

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

**Worked example.** Miles spends ten minutes on a report, waits twenty minutes for a source, then spends five minutes finishing. He completes twelve minutes of independent work during the wait. The report took 35 minutes. Miles was active for 27 minutes and waiting without other work for eight. For a separate batch of ten closed reports, eight pass immediately, one passes after correction and one fails. USD 3.60 of confirmed total usage yields 80% first-pass acceptance and USD 0.40 per accepted report. A duplicated billing event must leave both figures unchanged.

## From evidence to a staffing decision

1. **Set the review rule before measuring.** Record the role’s quality floor, deadline target, cost envelope, comparable work types, minimum sample, review cadence and permitted decisions. A possible starting rule opens a review after two consecutive weekly misses with at least ten comparable completed reviews each week. Low-volume roles need a longer window. Show **Insufficient evidence** when coverage falls short.
2. **Diagnose the cause.** Compare like tasks under equivalent difficulty, source quality and deadlines. Inspect representative failures and exceptions. Keep provider outages, depleted credits, forced fallback, missing tools, unclear instructions and upstream delays visible in business results. Attribute failures to an employee only with evidence they controlled the cause. Never fire automatically on a single score, high token count or low utilization.
3. **Decide whether the job is needed.** Examine demand, backlog, seasonal obligations, unique capabilities, substitutes and coverage after removal. If another employee can absorb a continuing duty, reassign it explicitly. If the duty has ended, cancel its triggers. A manager with termination authority may then retire the AI employee and leave the station vacant. No automatic backfill.
4. **Test a correction if demand remains.** Specify what failed and change a relevant parameter, such as the instructions, validation rule, tool version or authorized model configuration. Compare the incumbent and candidate on the same representative cases, including unseen cases, in an isolated, budgeted trial. Disable external effects and customer messages. Require the saved quality and safety criteria before considering time or cost savings. Use the owner’s approved role templates and task-class defaults. Only the account owner can raise effort or model ceilings, change those defaults or authorize an upgrade. A manager cannot circumvent a limit by swapping profiles, role titles or employees.
5. **Apply the decision.** Retain, revise instructions, reassign, remove or replace. A replacement gets a new employee ID, a revised charter explaining the improvement and a follow-up review date. Preserve the prior employee’s history. Transfer only verified facts, open obligations and approved artifacts. Monitor a limited first batch and pause or revert to an approved configuration on regression.

A review records the manager, evidence snapshot, policy revision, alternatives, reason and expected outcome. Check authority again at execution. **Fire** and **Hire** require separate grants. A manager holding both may replace an AI employee without prompting the human under the configured [review policy](actions.md). Apply the [staffing safeguards](people.md) and reserve the transfer of the existing station atomically, even at the selected limit of 16, 32 or 64 positions. Count the human station in that limit. A trial profile has no live position or independent authority. A failed replacement leaves the prior assignment intact or safely paused. Enforce a replacement limit and cooldown per role to prevent repeated hiring loops. Route only unresolved exceptions to the designated decision maker.
