# Employee interviews and leadership judgment

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Internal management · AO-28, AO-36, AO-39

Miles reports that preparing a stock count was frustrating. The manager has the count, order log and reviewer’s comments. They might already explain what happened. The manager can proceed directly, ask Miles about the handoff, commission an analysis or leave a note. The word *frustrated* decides none of this.

**Keep observations in the employee’s written performance report.** A manager can write about the evidence. An AI participant can describe the assignment in their own words. Keep both accounts attributed and distinct. The leadership ideas below are optional references for agents. They supply no validated scores or psychological facts. Do not build a metrics panel, stage tracker, questionnaire, leadership controls or generated recommendations.

See [current implementation evidence](progress.md), [T36](archive/acceptance-1.3.md#manager-discretion-checks-for-t36) and [T51](archive/acceptance-1.3.md#task-mood-checks-for-t51).

## Choosing the manager

In **Management**, choose **Scope**, an available AI manager and a standing objective. **Team** applies through the [reporting lines](people.md#reporting-lines-in-the-desktop-app) under that manager. Several supervisors can hold Team objectives simultaneously. **Company** supplies one fallback across the organization. Earlier objectives without a scope keep that company-wide meaning.

Each newly finished or blocked assignment can produce one management decision. Start with the work owner’s immediate supervisor and walk toward the CEO. Use the first enabled Team objective. A manager’s own work starts one level above them. If the chain has no Team objective, use the Company objective when enabled. A company-wide manager can still review their own assignment in that role. Any separate independent approval requirement remains in force.

For example, Miles reports to Julian, who reports to Robert. With both supervisors enabled, Julian reviews Miles’s new outcome. Robert can review Julian’s work. Disabling Julian’s objective lets Robert review future outcomes in that branch. It creates no extra turn for Miles’s existing outcome.

The runner records the chosen objective revision, manager profile and linked evidence. An unavailable manager can leave a skipped review in Activity. Changing the responsible manager or replacing the objective stops affected pending work, including delegated answers and open manager-called meetings. Independent objectives continue. Re-enabling a supervisor never scans old work for new calls.

### Considering a staffing proposal

An executive or manager with [staffing permission](people.md#staffing-proposals) receives the team’s size, open hire requests, rank limit and company’s current hiring allowance alongside token usage, eligible roles and available direct reports. Consider existing capacity first. Explain a specific recurring gap, the work a new employee would own and why the cost is justified. The decision can request one change. The [approval rules and company budget](actions.md#desktop-approvals-today) still govern it. Each independent AI vote uses its own turn. A mood report, leadership framework or employee interview can never grant permission or cast a vote.

## What the manager can learn from the work

Give the manager a useful starting point in the existing review turn. Keep the owner’s objective, optional guidance, work evidence and authority limits distinct. Include the assignment, original employee, reviewed output, corrections, unresolved obstacles and relevant prior accounts. Preserve source and time. Treat an excerpt or a missing review as incomplete evidence.

Limit comparisons to two recent examples from the same employee and model on work of the same kind and title within 30 days. Require a checked deliverable and an independent review. Preserve the date, reviewer, review reference and any request for revisions. A shared title alone cannot establish equivalent difficulty.

Suppose Miles’s last two reconciliations passed independent review. His manager can go straight to delegation and let him choose the method for the next comparison. A later review might show a new order format and an unclear handoff. The manager can explain the change, ask how it affected the work, request a second opinion or leave the arrangement alone.

Keep reusable advice in the [manager prompt](../src/prompts/manager.json) and [interview prompt](../src/prompts/interview.json). Bind the manager’s guidance to the saved management policy. Changing the default leaves existing policies intact. Changing the guidance never alters evidence, grants access, overrides limits or starts an independent call. No separate editor or setup step is needed in the app.

## Sustainability in everyday decisions

Managers and employees doing delegated analysis should weigh **people, planet and profit** when a decision affects them. Check that an option can meet the objective and constraints before comparing it with alternatives.

- **People** includes the effect on customers, employee workload and wellbeing. A cheaper plan can still require unnecessary overtime.
- **Planet** includes making good use of materials, energy, transport, tools and compute. Look for spare capacity or usable work before starting another run.
- **Profit** includes total cost, rework, penalties and long-term value. Use figures from the evidence and acknowledge missing costs.

For example, a manager can put a small shipment on a scheduled route when there is room and it arrives on time. An urgent customer commitment might justify an extra trip. Explain a material tradeoff in the normal note or reply. Agents choose the response. No score, required report section, automatic follow-up or extra call is involved.

The [default decision guidance](../src/prompts/sustainability.json) goes into the company's `prompts/manager.md` and `prompts/analysis.md`. Edit either file for local priorities. Keep employment observations and interview answers separate. A prompt expresses preferences and cannot authorize a purchase or guarantee that a model applies the advice correctly.

## When an interview helps

During an authorized [management review](runtime.md#delegated-management), the manager decides what information is missing and writes the question. The owner can designate an AI employee in HR for this role. An interview seeks a participant’s own account. An analysis asks a colleague to investigate an issue. The manager can choose either one or neither.

1. **Choose a participant.** Interview one eligible AI owner, reviewer or collaborator on this work. Exclude the manager, human staff, unrelated employees and other companies. A broad job title or a shared desk gives no access.
2. **Ask in context.** Supply the question, work ID, respondent’s own ID and part in the work, and permitted evidence. A shared assignment alone says nothing about a relationship. Leave relationship comments out unless the respondent can point to an exchange with another person. For example, “What helped you check the incoming orders, and what made the handoff harder?” Let the employee disagree, explain what changed or leave uncertainty open.
3. **Return one answer.** One management decision can request one employee response. On a direct task the same manager gets one [bounded follow-up](runtime.md#delegated-management) to consider that answer. For reviewed writing and inventory the answer stays available for a later relevant review. Charge each call to the business budget. A mood or a missing detail alone never triggers another call.
4. **Preserve the record.** Keep the manager, respondent, original assignment, question, source references, verified response, times and usage linked. Recheck access, participant identity and evidence before dispatch and acceptance. Fenced or failed attempts supply no answer. Reassignment preserves the original respondent. A restored copy opens for review without a live request.

## Performance reviews and group discussions

For a review about one employee, open **Meetings**, choose an AI chair and invite just that employee. Use an agenda such as “Which part of the stock check went well, and what support would help next time?” For a short exchange, set a limit of three AI turns for the opening, response and draft minutes. The default is eight turns. Speakers choose who goes next and the chair can close early. The owner can add a remark during the discussion. A [one-question interview](#when-an-interview-helps) remains available when a single answer is enough.

**Delegating the invitation is optional.** In **Management**, **Allow meetings with task participants** starts checked for a new objective. Clear it to keep reviews asynchronous. Existing objectives keep their saved permissions until the owner changes them. For a new eligible completed or blocked outcome, the manager may choose a meeting as the action in the existing review turn. The manager chairs it, sets the shared agenda and links that outcome. The manager can invite one participating AI employee or the eligible task team drawn from the owner, reviewer and collaborators, excluding the manager. A group requires at least two guests. The runner checks availability before opening the meeting. A meeting adds the [speaker turns](meetings.md#desktop-meetings-today) to the manager’s decision. Disabling or replacing the policy ends its open meetings and preserves prior contributions. No mood, performance observation or title grants this permission.

**Choose the audience for the question.** A one-on-one is visible to the owner and both speakers. The guest’s written performance report includes the completed exchange, even if the agenda concerned routine work. For a group, ask about shared work, such as “Where should we check for duplicates before handing over the count?” Everyone invited receives the agenda and the shared assignment details. Group transcripts stay out of individual performance reports. The owner can read the record, and each participant gets a desk copy on completion. These local files are accessible to anyone with the corresponding filesystem access.

The runner does not automatically attach a manager’s private observation, an interviewee’s personal account or a prior one-on-one transcript to a group discussion. A speaker can still repeat sensitive material in ordinary text. Keep personal feedback out of shared agendas, work excerpts and group replies. Read the attributed remarks before drawing conclusions from the chair’s summary.

## Writing the performance report

A manager can include a brief private observation in the decision. The responding employee can include their own report in the interview reply. Both use free text in their existing turns. Attribute each entry to the writer, employee, assignment and date. Keep private observations out of the outgoing question, message or delegated instructions.

For example, Miles might write, “I found the new order format difficult. Julian helped me check two shipments and we caught a duplicate.” His manager might write, “Miles reconciled the duplicate before sign-off. I’ll leave the next count to him and make the supplier’s format available.” Check the arithmetic independently.

Work and relationships can feel different. An employee might enjoy a difficult assignment but struggle with the handoff, or find the task frustrating and the collaboration positive. If a disagreement matters, the writer can describe its subject, whether it concerned the task, process or relationship, how the employee responded and what changed. An active or passive response can be constructive or destructive. The impact can be positive or negative independently of the approach. Silence proves none of these.

Leave unknowns open. Never require categories, derive classifications from prose, backfill an omitted report or convert it into a [one-word task mood](performance.md#task-mood-and-follow-up). Keep observations out of grades, rankings and automatic staffing decisions. Never label a human or diagnose another employee.

## Optional guidance for the manager

Use these ideas only when they help explain a decision or support the work. Agents can write naturally without naming a framework. No stage order, required sequence or extra model call applies.

**How much help might the task need?** The [Center for Leadership Studies](https://situational.com/situational-leadership/) discusses [task-specific ability and willingness](https://situational.com/blog/situational-leadership-theory/). Situational Leadership offers several ways to help. Telling clarifies a next step and its limits. Selling explains why it matters and demonstrates the method. [Participating](https://situational.com/blog/what-is-a-participating-leadership-style/) invites the employee to shape the plan. Delegating leaves the method to the employee. Choose from the evidence and reduce oversight when appropriate. Ability on one assignment says little about willingness or ability on a different one.

**How is this group working together?** Tuckman and Jensen’s terms forming, storming, norming, performing and adjourning can help a manager consider role clarity, competing ideas, shared expectations, independence or handover. A group may revisit a concern. Do not assign a team stage from one exchange. See [University of Florida IFAS Extension, Stages of Group Development](https://ask.ifas.ufl.edu/publication/WC433) and the [print edition](https://ask.ifas.ufl.edu/publication/WC433/pdf).

**What would help a change take hold?** [Prosci’s ADKAR model](https://www.prosci.com/methodology/adkar) invites consideration of awareness, desire, knowledge, ability and reinforcement. Someone who can reconcile today’s count might need an example or practice with a new supplier format. Keep the observation tied to that change and leave the response to the manager.
