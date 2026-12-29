# Agent Office · Software requirements specification

**Archived at `c82f3f4`.** Follow the [active development index](../README.md) for the current architecture, build order and acceptance criteria.

**Design baseline 1.3 · 27 December 2026 · Proposed product, no implementation implied**

[Build roadmap](roadmap-1.3.md) · [Quality review](quality-control-1.3.md) · [Acceptance matrix](acceptance-1.3.md)

Run a company as one of its employees. Start as CEO, add a hands-on job, or put an AI in charge of operations and keep only the work you choose. Walk up to someone to see their work, direct a whole department from above, or edit the rules that route work between people. All three views address **one operating company**. Closing a window, changing an avatar or switching models must never erase a decision or create a second purchase.

![Three views of Miles at desk B4 share a stock check, a report and a pending purchase decision](../figures/one-company.svg)

## The first five minutes

Choose **16, 32 or 64 positions** when you create a company. Each position is for an AI employee. You walk the office and keep your own account and desk files without occupying a seat. Empty positions cost nothing to operate. Every plan includes the same services.

![The new company setup offers 16, 32 or 64 positions](../figures/choose-size.svg)

Connect one provider or open an isolated example. Hire Miles to check carton stock every weekday. Give him a data source, a target and a rule for when to ask for help. Run the check now. Click his desk, inspect the count and decide what he may do next. Tomorrow he should remember the decision, check for an outstanding order and tell you **what changed**.

The example company is Northstar. At 09:12 Miles has verified eight cartons against a target of twelve. His report is ready. Four cartons would cost USD 48.00. **The company has spent USD 0.00.** His screen, the floor plan and the approval node must agree on all four facts. A supplier receipt can establish that an order was placed. Only a later inventory observation can establish that the cartons arrived.

## What happens when you leave

Adam gives the CEO job to Julian and stays on as Designer. Marco, the CMO, needs cover art for Friday’s PowerPoint. He finds Adam in the Directory and sends one request. Meanwhile, the analyst spots incompatible reporting periods. The team meets, assigns a correction, rebuilds the deck and presents it without asking Adam to manage the process.

If Adam vetoes the optional art request, Marco uses the agreed plain template. If original artwork is mandatory, that delivery waits. No agent gets to reinterpret silence as permission. [Follow the meeting](../meetings.md) or [inspect the runnable example](../examples/marketing_review.py).

![The human’s My work panel with a cover assignment from the CMO, a staged upload and a veto](../figures/my-work.svg)

## How the office works under pressure

If Marco’s credits run out mid-report, save his progress and continue on an approved, qualified model when one is available. Other staff keep working. A worker waiting on a colleague can pick up another task at the appropriate effort. When nothing is ready, the model sleeps. With [Creative time](../office.md) enabled, employees can use a measured share of their own time and the company’s tokens to make something of their choosing.

The [square floor plan](../figures/office-plan.svg) gives each department a place to work. The Library holds approved guidance. The File Room holds the work itself. Reception takes customer cases. The Outbox tracks what actually left the company. You can call **All hands**, address everyone once, then release the office back to its prior work.

## How to read this specification

| Decision | Where to start |
|---|---|
| Where does everything go? | [Office plans, Library, Principles poster and break room](../office.md) |
| What happens when credit, time or a dependency runs out? | [Model selection, recovery, waiting and pacing](../routing.md) |
| How do people share files, communicate and serve customers? | [File Room, messages, Reception and Outbox](../communications.md) |
| How does a manager review work and offer help? | [Quality, cost, time, AI task reports and staffing decisions](../performance.md) |
| When might a manager ask an employee about a task? | [Employee interviews and leadership judgment](../leadership.md) |
| How do I interact with someone in any view? | [Employee menu, shared rooms and walkthrough](../experience.md) |
| What is my job and how do colleagues find me? | [People, Directory, handoffs and My work](../people.md) |
| How do employees produce files and decide things together? | [Deliverables, live meetings and all hands](../meetings.md) |
| How does a hire, graph edit or recurring job turn into work? | [Company model, execution and memory](../runtime.md) |
| How do existing agent harnesses connect? | [Mixed providers, Server Rack and Supply Corner](../integrations.md) |
| Who can change a store, control a computer or spend money? | [Authority, execution and recovery](../actions.md) |
| What survives a reboot or a move to another machine? | [Company file and continuity](../company-file.md) |
| What proves the system works? | [Release gates and acceptance tests](acceptance-1.3.md) · [Worked test data](../examples/stock-check.json) |

**Scope.** The release target is an installable, local-first application for an individual owner operating multiple companies. A company may use a dedicated always-on runner. One runner owns live execution for that company at a time. The human employee can hold multiple jobs. AI colleagues can use different execution profiles concurrently. Technical control of the account stays with its human owner when operational leadership changes. Multi-human administration, simultaneous disconnected writers, payroll for human staff and a general game editor are outside this baseline. No particular merchant, cloud account, character library or source checkout is required to open a company.

**Reading convention.** The requirements below and the behavior in their linked chapters are mandatory for the full release. Suggested implementation choices, example values, visual sketches and numerical performance targets are identified separately. An early milestone delivers a subset. It cannot claim full support.

## Product contract

| ID | The release must let the user… | Verification |
|---|---|---|
| AO-01 | Install on a clean supported computer, create or open a company and finish a guided first task without a terminal. | T01 |
| AO-02 | Connect a provider once per account and runner, reuse it across authorized employees, repair a lost connection once and see billing and capability limits. | T02, T03 |
| AO-03 | Switch among 3D office, 2D office and Logic during a live task while retaining identity, selection, drafts and progress. Every view uses identical commands and permissions. | T04, T05 |
| AO-04 | Walk a first-person 3D office, find a named employee, talk to them, inspect their actual work and use personally imported 3D characters. | T06 |
| AO-05 | Manage a top-down 2D workplace by pointing, panning, zooming, selecting groups and assigning work, with no player character. | T07 |
| AO-06 | Build, validate, simulate, publish and trace typed workflows in a purely informational graph. Creating an employee creates exactly one staffed position across the views. | T05, T08, T59 |
| AO-07 | Set objectives, delegate hiring within limits, inspect proposed prompts and recurring duties, reassign staff and retire roles without losing work. | T09 |
| AO-08 | Run one-off, scheduled, event-driven and continuous duties with explicit stop conditions, fair queues and downtime behavior. | T10, T11 |
| AO-09 | Resume the right provider session, recall verified decisions over long periods, correct memory and change models without transferring authority. | T03, T12 |
| AO-10 | Trace a claim to evidence, distinguish a blocked task from failure and correct drift before it propagates downstream. | T12, T13 |
| AO-11 | Read a real Shopify store and make a narrowly scoped, approved change with a verifiable result. | T14 |
| AO-12 | Watch, take over and immediately stop supervised work in an isolated computer or on an explicitly attached physical computer. | T15 |
| AO-13 | Permit real purchases, control model usage and spend independently, enforce limits under concurrency and reconcile uncertain outcomes. | T16, T17, T66 |
| AO-14 | Pause one employee or the company, stop all companies in an emergency and reconstruct who authorized each effect. | T11, T18 |
| AO-15 | Keep multiple companies isolated, close the UI, restart a runner and recover acknowledged state without duplicate actions. | T19, T20 |
| AO-16 | Move a company in one file without copying the application, source repositories, passwords or provider installations. | T21, T22, T62 |
| AO-17 | Operate by keyboard, on modest hardware and with a large roster, including when 3D rendering fails. | T23 |
| AO-18 | Assess company results, exceptions, outstanding decisions and costs from any view without paying for an agent to narrate them. | T13, T24 |
| AO-19 | Join as a named human CEO, hold multiple jobs or transfer leadership while retaining administrative recovery. | T25, T38 |
| AO-20 | Find every colleague by name and function, describe every job and route work to an eligible employee with clear accountability. | T26, T36 |
| AO-21 | Receive personal tasks in My work, provide requested files, complete no-file duties, request clarification and veto a task. | T27, T38, T58 |
| AO-22 | Talk, check progress, assign work, inspect files and manage staffing or change models through one short menu across views. | T28, T29 |
| AO-23 | Add, test, rename, rotate and revoke scoped connections in the Server Rack without exposing credentials to employees. | T30, T38 |
| AO-24 | Mix CLI, direct API and local employees. Select reasoning and task difficulty, verify capabilities and recover interrupted tool calls. | T29, T31 |
| AO-25 | Register and qualify custom tools, let employees discover and use them in isolation and track temporary access. | T32 |
| AO-26 | Request real files including a checked, editable PowerPoint, inspect revisions, download the result and ask for a presentation. | T33, T35 |
| AO-27 | Let employees convene, speak, present and commit follow-ups without a human host. Join a live meeting from any view. | T34, T35, T38 |
| AO-28 | Give employees standing outcomes and let them initiate, coordinate, verify and stop bounded work while the user is away. Delegate a manager’s objective and limits while leaving the response to their judgment, including whether to interview a participant or request an analysis. | T26, T34, T36, T65 |
| AO-29 | Set review by exception, define precise standing authority or opt into reviewing every action, with a preview of expected interruptions. | T16, T36, T37 |
| AO-30 | Continue from a saved step when a provider runs out of credit, isolate the fault and recover without duplicating an action. | T39, T40, T60 |
| AO-31 | Set defaults by employee and work class, permit voluntary downgrades and prevent unapproved upgrades or loss of required capability. | T41 |
| AO-32 | Wait for a real dependency, work on other ready tasks and resume once without model polling. | T42 |
| AO-33 | Choose a square 16-, 32- or 64-position plan at setup and enforce its capacity across all views. | T44, T45 |
| AO-34 | Switch genuine creative model use on or off, set time and token allowances, see actual charges and let employees share work on the corkboard. | T46, T56, T57 |
| AO-35 | Store, find, version and share work, large files and inert code separately from executable tools. | T47 |
| AO-36 | Exchange internal messages, mail, memos and reports with explicit ownership and no reply storms. | T48 |
| AO-37 | Send final deliverables to approved Drive folders or email recipients and verify each delivery independently. | T49, T63 |
| AO-38 | Assign a receptionist and track a customer case from intake through verified response or escalation. | T50 |
| AO-39 | Inspect each employee’s cost, active and waiting time, output quality, rework and contribution to business goals. See optional AI task mood in employee and manager reports, distinguish blockers from self-reports and record a follow-up without extra model calls. Keep agents’ written observations in the employee’s performance report, separate from grades. | T51 |
| AO-40 | Authorize managers to remove unnecessary AI roles or replace underperforming agents with tested improvements. | T52 |
| AO-41 | Pace inference across the working day, reserve capacity for essential work and bound sudden bursts. | T39, T43, T61 |
| AO-42 | Maintain an authoritative Library of operating documents and a wall poster tied to current principles. | T53 |
| AO-43 | Call the whole company together, address everyone, then resume prior work without losing waits, controls or commitments. | T54, T55, T64 |

## Design decisions that matter

1. **The employee outlives the model session.** A charter, responsibilities, evidence, decisions and open work belong to the company. A model can be replaced. Its recollection cannot be the only copy of a commitment.
2. **The graph is executable.** Each connection has a type, a condition and a consequence. A drawing change is harmless. A published routing change shows exactly whose work will change.
3. **The world reflects observed work.** A running task needs a live runner. A completed task needs evidence. An animated employee conveys no independent information about progress.
4. **A request, authorization, execution and verified result are separate records.** A manager can ask to hire. A worker can propose a purchase. A standing rule or a qualified reviewer can authorize work within the company’s limits.
5. **Portability covers the business record.** An imported company can explain itself offline. It must prove access to the correct accounts again before resuming live work.
6. **The default is management by exception.** Internal assignments, approved tools, analysis, meetings and internal delivery proceed within scope. The person receives the work they chose and the decisions that actually need them.

### First implementation milestone

Build one read-only business cycle with a real provider, an independently checked file, a human decision and a handoff that survives a forced restart. The [roadmap](roadmap-1.3.md) lists the first changes in order, then defines when to add the other views, more autonomy and live effects.
