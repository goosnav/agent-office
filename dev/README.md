# Agent Office · Software requirements specification

**Design baseline 1.1 · 27 December 2026 · Proposed product, no implementation implied**

Run a company as one of its employees. Start as CEO, add a hands-on job, or put an AI in charge of operations and keep only the work you choose. Walk up to someone to see their work, direct a whole department from above, or edit the rules that route work between people. All three views address **one operating company**. Closing a window, changing an avatar or switching models must never erase a decision or create a second purchase.

![Three views of Mina at desk B4 share a stock check, a report and a pending purchase decision](figures/one-company.svg)

## The first five minutes

Create a company. Connect one provider or open an isolated example. Hire Mina to check carton stock every weekday. Give her a data source, a target and a rule for when to ask for help. Run the check now. Click her desk, inspect the count and decide what she may do next. Tomorrow she should remember the decision, check for an outstanding order and tell you **what changed**.

The example company is Northstar. At 09:12 Mina has verified eight cartons against a target of twelve. Her report is ready. Four cartons would cost USD 48.00. **The company has spent USD 0.00.** Her screen, the floor plan and the approval node must agree on all four facts. A supplier receipt can establish that an order was placed. Only a later inventory observation can establish that the cartons arrived.

## What happens when you leave

Alex gives the CEO job to Jules and stays on as Designer. Mara, the CMO, needs cover art for Friday’s PowerPoint. She finds Alex in the Directory and sends one request. Meanwhile, the analyst spots incompatible reporting periods. The team meets, assigns a correction, rebuilds the deck and presents it without asking Alex to manage the process.

If Alex vetoes the optional art request, Mara uses the agreed plain template. If original artwork is mandatory, that delivery waits. No agent gets to reinterpret silence as permission. [Follow the meeting](meetings.md) or [inspect the runnable example](examples/marketing_review.py).

![The human’s My work panel with a cover assignment from the CMO, a staged upload and a veto](figures/my-work.svg)

## How to read this specification

| Decision | Where to start |
|---|---|
| How do I interact with someone in any view? | [Employee menu, shared rooms and walkthrough](experience.md) |
| What is my job and how do colleagues find me? | [People, Directory, handoffs and My work](people.md) |
| How do employees produce files and decide things together? | [Deliverables and live meetings](meetings.md) |
| How does a hire, graph edit or recurring job turn into work? | [Company model, execution and memory](runtime.md) |
| How do existing agent harnesses connect? | [Mixed providers, Server Rack and Supply Closet](integrations.md) |
| Who can change a store, control a computer or spend money? | [Authority, execution and recovery](actions.md) |
| What survives a reboot or a move to another machine? | [Company file and continuity](company-file.md) |
| What proves the system works? | [Release gates and acceptance tests](acceptance.md) · [Worked test data](examples/stock-check.json) |

**Scope.** The release target is an installable, local-first application for an individual owner operating multiple companies. A company may use a dedicated always-on runner. One runner owns live execution for that company at a time. The human employee can hold multiple jobs. AI colleagues can use different execution profiles concurrently. Technical control of the account stays with its human owner when operational leadership changes. Multi-human administration, simultaneous disconnected writers, payroll for human staff and a general game editor are outside this baseline. No particular merchant, cloud account, character library or source checkout is required to open a company.

**Reading convention.** The requirements below and the behavior in their linked chapters are mandatory for the full release. Suggested implementation choices, example values, visual sketches and numerical performance targets are identified separately. An early milestone delivers a subset. It cannot claim full support.

## Product contract

| ID | The release must let the user… | Verification |
|---|---|---|
| AO-01 | Install on a clean supported computer, create or open a company and finish a guided first task without a terminal. | T01 |
| AO-02 | Connect a provider once per account and runner, reuse it across authorized employees, repair a lost connection once and see billing and capability limits. | T02, T03 |
| AO-03 | Switch among Office, Floor and Logic during a live task while retaining identity, selection, drafts and progress. Every view uses identical commands and permissions. | T04, T05 |
| AO-04 | Walk a first-person 3D office, find a named employee, talk to them, inspect their actual work and use personally imported 3D characters. | T06 |
| AO-05 | Manage a top-down 2D workplace by pointing, panning, zooming, selecting groups and assigning work, with no player character. | T07 |
| AO-06 | Build, validate, simulate, publish and trace typed workflows in a purely informational graph. Creating an employee creates exactly one staffed position across the views. | T05, T08 |
| AO-07 | Set objectives, delegate hiring within limits, inspect proposed prompts and recurring duties, reassign staff and retire roles without losing work. | T09 |
| AO-08 | Run one-off, scheduled, event-driven and continuous duties with explicit stop conditions, fair queues and downtime behavior. | T10, T11 |
| AO-09 | Resume the right provider session, recall verified decisions over long periods, correct memory and change models without transferring authority. | T03, T12 |
| AO-10 | Trace a claim to evidence, distinguish a blocked task from failure and correct drift before it propagates downstream. | T12, T13 |
| AO-11 | Read a real Shopify store and make a narrowly scoped, approved change with a verifiable result. | T14 |
| AO-12 | Watch, take over and immediately stop supervised work in an isolated computer or on an explicitly attached physical computer. | T15 |
| AO-13 | Permit real purchases, control model usage and spend independently, enforce limits under concurrency and reconcile uncertain outcomes. | T16, T17 |
| AO-14 | Pause one employee or the company, stop all companies in an emergency and reconstruct who authorized each effect. | T11, T18 |
| AO-15 | Keep multiple companies isolated, close the UI, restart a runner and recover acknowledged state without duplicate actions. | T19, T20 |
| AO-16 | Move a company in one file without copying the application, source repositories, passwords or provider installations. | T21, T22 |
| AO-17 | Operate by keyboard, on modest hardware and with a large roster, including when 3D rendering fails. | T23 |
| AO-18 | Assess company results, exceptions, outstanding decisions and costs from any view without paying for an agent to narrate them. | T13, T24 |
| AO-19 | Join as a named human CEO, hold multiple jobs or transfer leadership while retaining administrative recovery. | T25, T38 |
| AO-20 | Find every colleague by name and function, describe every job and route work to an eligible employee with clear accountability. | T26, T36 |
| AO-21 | Receive personal tasks in My work, provide requested files, complete no-file duties, request clarification and veto a task. | T27, T38 |
| AO-22 | Talk, check progress, assign work, inspect files and manage staffing or change models through one short menu across views. | T28, T29 |
| AO-23 | Add, test, rename, rotate and revoke scoped connections in the Server Rack without exposing credentials to employees. | T30, T38 |
| AO-24 | Mix CLI, direct API and local employees. Select reasoning and task difficulty, verify capabilities and recover interrupted tool calls. | T29, T31 |
| AO-25 | Register and qualify custom tools, let employees discover and use them in isolation and track temporary access. | T32 |
| AO-26 | Request real files including a checked, editable PowerPoint, inspect revisions, download the result and ask for a presentation. | T33, T35 |
| AO-27 | Let employees convene, speak, present and commit follow-ups without a human host. Join a live meeting from any view. | T34, T35, T38 |
| AO-28 | Give employees standing outcomes and let them initiate, coordinate, verify and stop bounded work while the user is away. | T26, T34, T36 |
| AO-29 | Set review by exception, define precise standing authority or opt into reviewing every action, with a preview of expected interruptions. | T16, T36, T37 |

## Design decisions that matter

1. **The employee outlives the model session.** A charter, responsibilities, evidence, decisions and open work belong to the company. A model can be replaced. Its recollection cannot be the only copy of a commitment.
2. **The graph is executable.** Each connection has a type, a condition and a consequence. A drawing change is harmless. A published routing change shows exactly whose work will change.
3. **The world reflects observed work.** A running task needs a live runner. A completed task needs evidence. An animated employee conveys no independent information about progress.
4. **A request, authorization, execution and verified result are separate records.** A manager can ask to hire. A worker can propose a purchase. A standing rule or a qualified reviewer can authorize work within the company’s limits.
5. **Portability covers the business record.** An imported company can explain itself offline. It must prove access to the correct accounts again before resuming live work.
6. **The default is management by exception.** Internal assignments, approved tools, analysis, meetings and internal delivery proceed within scope. The person receives the work they chose and the decisions that actually need them.

### First implementation milestone

Start with a real read-only assignment, a saved decision and a verified handoff to a second employee. Restart halfway through. Prove all three views can explain the result using the same IDs. Then enable real writes, spending and computer control through the same checks. The [release plan](acceptance.md) defines the demonstration required at each stage.
