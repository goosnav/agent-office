# People, responsibilities and My work

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Organization · AO-19–22, AO-28, AO-33, AO-36, AO-39–43

## Reporting lines in the desktop app

Open **Management → Organization**. The tree starts with the CEO. Select a person by name or employee ID. Choose **Rank**, **Reports to** and, for an eligible supervisor, **Allow staffing proposals**. Save once. Changing a title, model, prompt, office or shirt has no effect on authority. Use **Rank** in setup or Hire to set the initial category.

| Rank | Typical work | Staffing authority with a separate grant | Agent hiring limit |
| --- | --- | --- | --- |
| Executive | Lead several teams, resolve conflicts across departments | Managers, specialists and operators | 12 direct AI reports |
| Manager | Coordinate a team, review work and hold people accountable | Specialists and operators | 7 direct AI reports |
| Specialist | Exercise judgment in a discipline such as design or writing | None | — |
| Operator | Carry out repeatable work such as fulfillment or inquiry intake | None | — |

These are four responsibility categories. The owner chooses the model on each profile. An operator can use a small local model for repetitive work. A change in rank never changes the provider or pricing automatically. Employee IDs remain stable. The application does not try to score model intelligence.

**Only the owner can appoint or dismiss executives.** Use **Manage → Retire employee** to archive an eligible executive. Transfer the CEO position first if necessary. An AI executive, including an AI CEO, cannot dismiss another executive. The owner remains protected after a CEO transfer. Only the owner controls ranks and personal grants.

An executive may report to another executive or the owner. Managers may report to other managers. A manager has no dismissal power over a peer. Specialists and operators cannot supervise. The app excludes the employee and descendants from the supervisor picker and rejects cycles again in the runner. A legacy supervisor with reports or an existing staffing grant defaults to manager. Unclassified individual contributors default to specialist. Check legacy ranks after the first upgrade.

Use **Manage → Transfer CEO** to change the root of the organization. The former CEO and the former CEO’s immediate reports now report to the successor. Other teams stay together. The human owner keeps account control and may report to an AI supervisor. Neither the human nor the current CEO can be dismissed. A transfer gives the successor no new staffing permission.

An AI employee retains their ordinary rank while acting as CEO. Executive rank access follows the CEO role. On handback the runner restores the original rank and removes staffing permission if that rank cannot supervise. Company templates restore the human as CEO and use each employee’s ordinary rank. If an older company already stored a former CEO as an executive, review that appointment in **Organization**. The old records do not distinguish a chosen executive appointment from a promotion made by the transfer itself.

### Finding colleagues today

In **Assign**, an AI employee with peers can use `@tools/directory designer` or `@tools/directory E-102`. The search uses the same current roster as the human Directory. Search by name, role, responsibility or desk. A full employee ID matches only that ID. People with the same name have separate entries. A new lookup reflects pauses, transfers, removed models and departures. Each page shows a company revision, IDs, names, a relevant role, desk, supervisor and status. The model receives no private notes or transcripts. An active AI has a connected model on record. This is a lookup, with no guarantee of immediate capacity, routing or delivery.

For a [task question](assignments.md#ask-a-colleague), employees can select an AI colleague by exact ID or ask for an exact job title in double quotes. The directory marks people using a different remote connection as **other connection**. Employees keep their own desk access and responsibilities. Asking for help grants no authority over the other person’s assignments or staff.

- In **Manage → Roles**, put the AI employee’s main job first and additional jobs afterward. CEO is separate. For example, an employee with `Warehouse supervisor, Freight coordinator` can cover freight when the primary coordinator is unavailable.
- A specific employee number never selects a substitute. A role request goes to the available primary holder. If necessary, it can go to an eligible backup with the fewest queued preparation and review jobs. Employee number breaks ties. A question already assigned stays with its recipient.
- A colleague can have one pending AI consultation at a time. A missing role, multiple primary holders, a circular handoff or a change during selection returns an explanation to the requester. The employee can use the Directory and decide what to do next.
- To answer as a human, add a title such as Designer to your own roles. The default CEO, Owner and Advisor titles alone generate no routine questions. The business role remains yours after transferring CEO. You can have several questions in **My work**. Pausing your role prevents delivery and AI substitution.

Pausing or editing your own role cancels questions addressed to that role. Two employees already checking a question together can finish independently. A company stop still affects everyone.

### History after changing an employee profile

The owner keeps the conversation and work records. A profile revision, including a rank, CEO or model change, starts a new window for automatic recall in chat, mail and initiative briefings. A pause or runner restart keeps the existing window. For older companies that already changed a profile without recording the change boundary, the runner starts fresh with the next transaction. [Profile tests](../tests/role-continuity.test.ts) cover handback, email threads, owner feedback and restart.

The employee retains their desk and the company's ordinary readable files. Check editable job instructions and role notes when changing responsibilities. Separating automatic prompt history does not make a shared folder private.

An organization chart alone schedules no model work. Set [Company and Team objectives](leadership.md#choosing-the-manager) in **Management**. When a reporting change moves a pending decision to a different manager, the old review stops. The new manager receives future outcomes. Work in unrelated teams continues.

### Staffing proposals

Select an AI manager or executive in **Organization**, check **Allow staffing proposals** and save. An authorized manager can propose a specific hire or dismissal from a direct conversation, an eligible assignment or a management review. A staffing request creates an approval record. Check the decision before treating the roster as changed. The [approval file and hiring budget](actions.md#desktop-approvals-today) apply separately. The proposing manager and the employee facing dismissal are ineligible to review that request. Check **My work → Approvals** for the exact proposal and each decision.

- **Hire** selects an available role template. Approval creates a direct report with a new stable ID, name, shirt, personality, charter, eligible desk and the manager’s model. The new employee starts without staffing or individual tool grants. Shared grants configured for the hired rank apply immediately. A suitable desk and enough company allowance must still exist when approval completes.
- **Dismiss** can archive only a lower-ranking immediate AI report. Resolve active assignments, recurring workflow duties, running turns, pending questions, meetings, management work and review obligations first. Archiving preserves desk files, work and history, removes the staffing grant and moves the employee’s direct reports to their former supervisor.

Count current AI direct reports and hiring requests awaiting decisions. Count the proposed change only once. Supervisors cannot reserve the same remaining slot twice or use a dismissal to inherit a team larger than the cap. The owner can manually place more people on a team. An overfull team cannot hire by delegation. The [company limit](actions.md#token-and-hiring-limits), available desks and token budget may impose lower ceilings.

A rank change creates a profile revision and interrupts affected work. Check active objectives tied to the previous profile before enabling them again. Removing permission stops affected pending proposals. A working ZIP import keeps the reporting lines and clears staffing permission. Review the team before granting it again. A read-only backup preserves historical permissions for inspection.

## Design example

**The person using Agent Office is on the team.** On Monday Adam can be CEO and Designer. On Tuesday Adam can hand the CEO role to Julian and keep only design work. On Wednesday a request for a cover illustration should still reach Adam. A question about allocating an analyst’s time should go to Julian.

![Adam opens a design request from Marco in the My work panel while the office continues operating](figures/my-work.svg)

## Starting a role

A standard role preset fills the main role, job description and personality. Preserve the employee's identity, shirt, model, secondary roles and character. A company template can supply the entire starting team. Leave every role editable. Keep the handoff of CEO authority a separate action.

When creating a desktop company or hiring with a connected AI model, offer **Develop profiles with AI**. Enable it by default for local inference and verified plan connections. Require an explicit opt-in for billed API calls. A new hire defaults to an existing plan profile, then a local model, then local rules. Existing employees retain their chosen connection. The create or hire command can request this with `develop: true`. Queue one bounded, metered request per new connected employee in the same transaction. Skip the human, offline employees and previously created staff. Reopening another tab or restarting the app creates no additional requests. Ordinary assignments, questions, meetings and management decisions take priority.

The [default prompt](../src/prompts/profile.json) asks for the role, an observable objective, boundaries and a handoff with a named colleague. Customize the wording in `prompts/profile.md` for future hires. The placeholders `{employee}`, `{role}` and `{colleague}` are optional. Give the model the company purpose, this employee's instructions and a bounded list of names and roles. Keep other desks, prior messages, tools and task evidence out of the request.

Use the existing reply and usage records. Check the four text fields and show the initial draft in **Manage → AI role brief**. The editable [desk copy](company-file.md#instructions-for-the-next-model-turn) supplies background for direct assignments, conversations, meetings and management decisions. Keep that optional model-authored guidance out of checked inventory and independent editorial review so inferred constraints cannot displace the actual brief. A draft cannot grant authority, change a job description or initiate an assignment. An interrupted attempt, malformed reply or model failure leaves the original profile in place. A later reply cannot reverse an edit or a stop.

## One person, several jobs

The sections below describe the fuller role, directory and handoff design. Per-role capacity, acting delegates, task uploads and automated replacement comparisons are future work. The current desktop controls are described [above](#reporting-lines-in-the-desktop-app).

Keep three independent records. Changing one must never silently change the other two.

| Record | Example | What it controls |
|---|---|---|
| Account owner | Adam’s authenticated account | Recovery, security settings, credentials, hard limits, emergency stop and the power to restore leadership. These capabilities are outside normal business routing. |
| Employee | Adam · Human · E-01 | Identity, display name, contact route, availability, assigned work, desk, history and one **My work** queue. Human work does not launch a model. |
| Role assignment | Adam holds Designer. Julian holds CEO. | Job description, outcomes, manager, allowed decisions, intake rules, tools, workload and escalation. Each assignment has its own effective dates and revision. |

**Company → My job** starts with a named human CEO. Offer **Add role**, **Edit responsibilities** and **Transfer CEO**. Accept a suggested job description, edit it or start empty. Specify “What I do”, “What to send me”, “What I don't do”, hours, capacity, required lead time, substitutes and examples of good inputs and finished work. Preview three sample requests and their destinations before saving. Show fields that still need a decision. An employee may hold several roles while using one desk, identity and total capacity. A request to a person with no matching role stays with its original lead.

For each action record the acting employee and the particular role used. Do not pool permissions across jobs. A CEO who is also Designer cannot meet an independent review requirement by switching roles. Account administration requires an explicit settings action and an audit entry. An AI can hold CEO and direct business operations. It cannot become the owner of the human’s account.

### Transfer leadership

1. Choose a named active successor, human or AI. Show the responsibilities inherited, current reports, recurring reviews, decisions due, operating budget and exceptions the successor cannot resolve. Check the successor’s availability, working provider if AI, conflicts, access and costs. Offer a dry run of the first operating cycle.
2. Pick which jobs to keep. Reassign executive duties, reports and pending role-addressed tasks. Leave personal assignments with their named recipient unless explicitly transferred. Route human-only or independent decisions to a qualified role. Without one, show exactly which operations will wait or must be disabled.
3. In one transaction verify the organization revision, end the prior CEO assignment, activate its successor, update reporting links and Directory, and invalidate incompatible leases and unconsumed decisions. A failure leaves the previous leadership intact. A live company has exactly one active CEO role holder. Prevent circular reporting and vacancy on firing or demotion. For a CEO who also holds another job, reporting links connect distinct role assignments. Suppress self-directed handoffs and use another reviewer for any independent check.
4. Transfer preserves employee histories and external commitments. Routine escalations now go to the successor. The former CEO can keep only Designer, choose another job or opt out of all business intake. If the CEO is unavailable, use an explicitly designated acting delegate within their limits. Otherwise pause only affected decisions. **Recover leadership** lets the account owner appoint a replacement through a logged administrative action.

## Directory and handoffs

Every employee can find every active colleague in a company-scoped **Directory**. Search by name, job, output or responsibility. The human UI and the agent tool query the same revision. An employee card answers “What should I ask them for?” and “Where does their output go?” A role page shows its primary, backups and current coverage. Visibility of a card grants no access to files, credentials, private messages or model transcripts.

**Activation requires** a stable ID, display name, human or AI designation, department, job title and description, manager role except for CEO, accountable outcomes, accepted request types, exclusions, required inputs, promised outputs and review criteria. Include working hours, time zone, capacity, expected turnaround, backup route and decision bounds. Show disambiguating roles and IDs for identical names. Publish changes with the hire, transfer or termination. Bind the applicable [Library](office.md) reading list to each role. Use the same Directory to resolve [internal mail, messages and customer escalations](communications.md). Archive former staff for historical lookup only.

### How a worker finds the right colleague

An employee asks the Directory for a deliverable, constraints and due time. For example, Marco requests original cover art, PNG, 1600 × 900, by Thursday 14:00 in the company zone. A lookup returns eligible employee and role IDs, the rule that matched, required inputs, earliest available time, Directory revision and a reason for any gap. Search can suggest skills. Only a valid role assignment can accept work.

1. **Filter** by company, active assignment, ownership of that service, required skills, data clearance, human-only restrictions, accepted scope, separation of duties, availability and capacity. Respect an explicit named recipient. Ask before substituting where no fallback was authorized.
2. **Choose** the named eligible recipient, otherwise the designated service lead, then a qualified backup. Within a shared pool use earliest feasible completion, then least committed capacity and a stable ID tie-break. Conflicting exclusive owners require a decision by their common manager. A requester cannot invent an employee or grant access to make a match.
3. **Commit once.** Validate the Directory revision and reserve capacity atomically. Key the child assignment by parent work, output slot and occurrence. Two competing requests for the same slot return the existing work ID. A stale result triggers a fresh lookup. Never assign ten people because ten names matched.
4. **Acknowledge.** Carry requester, accountable lead, recipient and role, objective, constraints, permitted input references, required format, deadline, reviewer, dependency and fallback. Record delivery separately from acceptance. The requester retains responsibility for the parent outcome. An eligible AI accepts routine work automatically. A human can start, submit directly, request clarification or veto.
5. **Return evidence.** Validate the versioned result and notify its reviewer. Acceptance releases dependents once. Changes reopen the same assignment with a specific deficiency and revision history. Enforce correction limits. Never award completion for a promise to send a file.
6. **Repair.** On timeout or changed staff, recheck availability and the original authority. Use an approved substitute or fallback. Otherwise return the gap to the requesting lead, then the appropriate manager. Do not wait on a worker who has left. Detect self-dependencies and loops across departments. Escalate a blocked chain once with its evidence. Continue independent branches.

A duty may require an original from a specific human. An AI cannot silently generate a substitute. If a cover is optional, the requesting lead can proceed with a previously approved plain template. If an original is mandatory, the dependent release waits while analysis and copy can continue.

### Following up on a task

An authorized manager or the account owner can inspect the [AI employee’s task report](performance.md#task-mood-and-follow-up), check the evidence and save a short internal note. For example, “Miles needs the West warehouse count before the next stock check.” Bind the owner’s note to the exact self-report or observed blocker. Record the author, time, company, employee and work ID. Check current access on both read and save. Preserve the original author after a leadership change and keep history with the original employee after reassignment.

Saving a note records the follow-up once. It cannot change the employee’s account of the work, send a message, create a task or clear a blocker. A [delegated manager](runtime.md#delegated-management) chooses any further action within their grant. A manager must never use the presence, absence or content of a mood report to grade, rank or replace an employee. Human employees do not receive mood labels.

## My work

The top-right **My work** button shows the number of distinct items needing this human now, across all their roles in the current company. The same drawer opens over Office, Floor and Logic. A small role label explains why each item arrived. An item can be an assignment, a decision, a question or a review. Keep informational updates in activity history. Sort by blocked deadlines and urgency, then due time. Group repeat notifications under the same item. Respect quiet hours and show the next reminder.

| On the card | What the employee can do |
|---|---|
| **Provide cover art** · Marco, CMO · for Designer · due Thu 14:00 | Inspect the brief, intended use, source material, acceptance checks, time zone, affected work and whether the art is optional. Ask Marco for clarification in context. |
| **Upload** or drop a file | Stage a new version, show preview, name, size, type and validation results. Preserve failed uploads for retry. Replace or remove the staged file before submission. |
| **Submit** | Bind the selected bytes, digest, uploader, task revision and note. A repeated click returns the same submission. Show **In review** until the named reviewer or check accepts. Reach **Done** only after acceptance. |
| **Complete** | Available for a no-file duty. Capture the required answer, checklist, link or evidence. A file-required assignment cannot be closed with an empty acknowledgment. |
| **Veto** | Preview what stops and what may continue, optionally give a reason, then veto this request. A separate, explicit scope edit can prevent future requests of this kind. |

**Resolve only once.** A committed submission by the due time reserves the output slot for review. Opening the upload dialog does not reserve it. Configure a later review cutoff and an explicit unresolved-review branch. The submission deadline cannot expire an on-time submission under review. Serialize acceptance, veto and applicable timeout against the current slot revision. Exactly one outcome can release dependent work. Exact repeats return the recorded result only after rechecking the actor, scope and payload under the [command protocol](runtime.md). A later conflicting result offers a new revision under review.

A veto is binding on the request, including renamed duplicates and delegation attempts for the same outcome. Record it on the parent and notify the requester. Cancel unstarted work on that request and invalidate pending authority. Never reroute a vetoed request behind the human’s back. Continue only an explicitly permitted independent alternative. Reopening the same request requires the human’s deliberate action. A missed deadline follows its fallback and **never** counts as consent.

Validate actual file type, dimensions and safety in an isolated preview. Reject malformed files and active content. Keep drafts private until submission. A disconnected client can stage an upload locally. On reconnect, check task, role, deadline and revision before accepting bytes. Show a conflict if a fallback already ran. A late upload cannot silently replace an accepted artifact or notify the next worker twice. Keep the history available from both desks.

## Staffing without losing continuity

In the desktop app, active and paused [scheduled tasks](assignments.md#repeat-a-task) keep an employee on the roster. Cancel future runs before retirement, then resolve or reassign any open work. Reassigning one occurrence leaves the schedule with its original employee. Changes to the employee profile hold future runs for review.

**Manage** opens one compact menu with **Promote**, **Demote**, **Change model** and **Fire** for AI employees. Show only permitted operations. For the human, show **My job** instead. A promotion or demotion presets changes to title, responsibilities, reporting line, model, supported reasoning effort, task difficulty and limits. Preview old and new values, expected operating cost, active work and access changes. The user can change just the model or leave it alone. A title never grants automatic access. The user alone sets higher model or effort defaults. Managers can apply an approved role template within the current ceiling. Employees can voluntarily downgrade only as defined by the [routing rules](routing.md).

Use a versioned staffing command. Validate staffing authority, supported settings and budget before committing. Apply new model settings at the next safe checkpoint. Restrict revoked access immediately. Preserve employee ID, desk, open work, accepted memory and audit trail. If a model cannot resume the old thread, rebuild from verified context and show the change. Reject unsupported settings with a specific remedy. Never silently buy a higher tier.

**Fire** identifies orphaned duties, direct reports, active sessions, tools, upcoming meetings and pending transactions. Require a replacement, cancellation or documented hold for each. On confirmation revoke leases and grants, stop new work, preserve reconciliation and history, remove the active Directory entry and release the station. Never delete a shared API key or silently terminate a financial obligation. A successor receives only the needed handoff material. A delegated manager can retire an unnecessary AI position with no replacement, or run a [documented comparison](performance.md) before appointing a revised replacement. The human account holder is outside this process.
