# Working in Agent Office

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Experience · AO-01–07, AO-10, AO-12–14, AO-17–43

The user should be able to answer three questions from any view within one selection. **Who owns this? What changed? What needs me?** The default screen gives most of its space to the current view. A single inspector opens on demand. No tutorial dialogue, idle chatter or artificial rewards interrupt work.

## Opening a company

The first launch opens the same setup wizard as **File → New company…**. Cancel leaves the working company unchanged. No company or desk is created until the final confirmation. Offer a small **Demo** link only on the first setup screen when there are no saved companies. Keep the offline example out of the template list, company picker and other menus. A template fills in a real purpose and editable employees with roles, responsibilities, personalities and shirt colors. It contains no sample tasks or history. A fresh launch opens one live company directly. For multiple live companies, show **Agent Office · Companies** directly, with one list for opening and controlling companies. Use the same screen when returning Home. Exclude review copies and examples from this count. Refreshing a tab preserves its own company and view.

Use **Load…** beside the template list to preview a [company template file](company-file.md#reusable-company-templates). In **Employees**, provide a roster with a current position, previous and next buttons and selection by name and role. Preserve each person's edits across switches. Offer the same navigation in **Hire** and **Manage** and guard unsaved changes when switching employees. A [role preset](people.md#starting-a-role) can be applied independently of the company template.

In **Review company**, share the AI source picker with **Server Rack**. Check native sign-in automatically, prefer the authenticated Codex plan then Claude Code plan, and otherwise offer local rules with installed Ollama models. Never preselect a billed API. Show model selection, data sharing, billing and one explicit synthetic test in the existing dialog. Align adjacent buttons with their field, exclude the label from vertical alignment and keep touch targets reachable on narrow displays.

**View → Open in new tab** opens another view for the same human owner. Keep the active company, selection and view independent in each tab. Share the authoritative revision, worker leases, budget and command receipts. Opening another view creates no employee or new model work. A stale write requires review and retry. The following full delivery requirements extend the current setup.

1. **New company · Open company file.** A recent company shows last contact with its runner and whether schedules are active. The example uses deterministic records, a persistent **Example** banner and disabled real connectors. Switching to a real company never converts sample approvals or tasks.
2. **Name and purpose.** Ask for a name, business time zone and one outcome. Offer an office without AI staff or a starter duty. Choose [16, 32 or 64 positions](office.md) before creating the company. Preview all three with all physical positions available to AI employees. All services remain available. Only occupied roles have work assigned. Default to the machine’s zone, show the next local run and let the owner change it. Currency and spending limits become required before the first purchase. Spending starts disabled. Create the user’s named employee entry as CEO. Show **My job** to add other roles, edit scope or transfer leadership after appointing a successor. Default to **Exceptions only** for human review. Offer **Review every action** and custom rules in [Company policy](actions.md).
3. **Connect a provider.** Offer a direct API connection or show detected Codex, Claude Code and OpenCode installations, a supported setup action for each missing dependency, the account or local model, and who will be billed. Test a no-effect task with disclosed usage. Offer **Set up later** for offline planning. Link to the optional [Creative time](office.md) switch beside usage limits. Enabling it previews real model use before saving. [Connection behavior](integrations.md) applies to every company.
4. **Hire the first AI employee.** Ask for a name, responsibility, a source and an observable definition of done. Show a generated duty, its schedule, tools, maximum usage and one example output. The owner can edit the plain-language instruction and the structured fields together. Unresolved conflicts block activation. **Save draft** requires only a name and a role. The [Directory](people.md) lists the hire as active only after the job description, route and duties are complete.
5. **Run once.** Use the same duty and checks as the schedule, display the source and result, then offer **Enable schedule**. Show the next three due times, host and what happens while the laptop sleeps. Example data stays in the example company.

On return, restore the last view and selection. A compact **Since you left** list leads with uncertain transactions, decisions due, missed duties, failed checks, then verified results. Opening the app never launches a paid recap.

## One control surface

| Always available | Behavior |
|---|---|
| Company switcher | Company name, Live / Example / Paused / Disconnected, runner and last successful sync. Switching keeps other companies’ schedules intact and clears the prior inspector and drafts from the screen. |
| 3D office · 2D office · Logic | Click or use configurable shortcuts 1 / 2 / 3 outside text entry. Restore each camera independently. Focus a selected employee in the destination without issuing a command. |
| Find | Search name, role, project, task, evidence or decision ID. Enter opens the inspector. **Locate** reveals the desk or node. A hidden selection offers **Reveal** instead of silently changing filters. |
| My work · top right | Open personal assignments, questions, reviews and decisions across your roles. Show a single item for a shared blocker. Open its brief, attach a deliverable, complete the task or veto it. [View the interaction](figures/my-work.svg). |
| Directory | Look up any colleague by name, role, service or output. Inspect coverage, availability and handoff requirements. Open their workspace or route a request. |
| Status and stop | Current active workers, spend committed and pending, connection health, one **Stop** or **Activate** button with a symbol for the current company. **File → Stop all**, Company home and the system tray provide the global action. The tray remains available during a modal or renderer fault on supported desktops. |

Use stable selection keys `company / employee / work / action`. Preserve the open inspector section, unsent text, selected report, filters and draft graph edits on view switch. A selected rule with no desk highlights affected staff and opens its rule panel. A decision stays open on the same immutable revision. No extra submit occurs on focus, movement, tab change or reconnect.

**Offline behavior.** Show the time of the last reliable observation and visibly mark stale data. Allow reading and local drafts. Disable dispatch, approvals and claims of current activity until the runner has caught up. Explain the blocked action in place. Never queue a blind approval.

### Desktop command workspaces

[Office commands](../docs/screenshots/commands.png) has one navigation column and one workspace. Select Directory, Messages, Mail, Meetings, My work, Library, File Room, Management or Controls. Icons retain their names at small widths. Remember the last workspace for this company in the current browser tab. A returning browser can use the last saved preference. Switching tabs inside the popup preserves an unsent letter or invitation while the window is open. Keep the scene mounted and release the pointer. Opening commands alone has no scheduling effect.

[My work](../docs/screenshots/my-work.png) lists requests for input, blocked assignments, results to review, escalations and approval decisions. Scroll and select a row for its details on the right. At narrow widths, details occupy the list area. A green back arrow or **Escape** returns to the list. The single red **×** closes the entire window. Respond with a note and optionally one UTF-8 `.txt`, `.md` or `.csv` up to 128 KiB. The assigned employee gets a durable message and the file in their own desk. Responding to an escalation answers the manager. A regular job reply leaves the reminder open.

For **Question for you**, the employee and your job title identify the request. Inspect the linked assignment, then choose **Respond** or **Skip**. Either closes that question once. The employee can continue when the company is active. Skipping tells them they received no answer. Neither choice grants permission to take an outside action.

A checkbox changes the owner's reminder. Marking it complete, reopening or deleting it notifies the active recipient without starting a model call. Delete removes the reminder from the list after confirmation. The original work, evidence and history remain inspectable. A later stage of the same job produces a separate reminder. Approval requests and uncertain deliveries never have reminder checkboxes. Use **Approvals** to inspect or decide them.

### Owner decisions in the desktop app

Open **My work → Approvals** to see requests and votes. **Approval rules & email setup** shows the active company’s `PRL.csv` path and the sending account when configured. Preview the exact text, target, amount where applicable and required reviewers before choosing **Request approval**. Every named reviewer must agree. A rule may require only employees, in which case the owner gets no further confirmation. Meeting remarks and chat messages cannot count as votes.

For **Outside email**, unanimous approval authorizes one submission. **Accepted by mail server** records the server’s response. **Delivery uncertain** means check the sending account before taking further action. The runner does not retry automatically. **Payment** and **Task** requests record a decision. Payment and starting the task remain separate steps.

In **Management → Organization**, select a colleague to review **Reports to** and, for an AI employee, **Allow staffing proposals**. That permission lets a manager propose a hire for the team or dismissal of a direct AI report under the company’s approval rules. A **Team** objective applies through reporting lines. For a completed or blocked assignment, the nearest supervisor with an active Team objective takes precedence over the **Company** objective. Permission to call meetings is a separate choice.

## One employee menu in all three views

Approach the person in **3D office** and press **E** or click. Right-click a cubicle or sprite in **2D office**. Open the context menu on a named employee node in **Logic**. Keyboard users can open the same menu with Shift+F10. In Office, interacting with a person or their occupied station opens Talk. Select Progress for work details. A single click on a Floor desk or a Logic node opens progress directly. Each entry resolves the same employee ID and command set.

Use a small dialogue panel anchored to the employee with their name, role, one current status line and at most five choices. Never cover the thing being inspected. Arrow keys or the pointer select an action. Escape backs out. No nested administration console appears during a conversation.

| Choice | First thing it does |
|---|---|
| **Talk** | Address the employee in context. Ask a question without interrupting their current job. |
| **Progress** | Show the last verified change, current work, next action and blocker. Open evidence or [Performance](performance.md) for costs, time, quality, delays and optional AI task reports. |
| **Assign** | Enter an outcome. Choose a requested file or other deliverable, due date, recurrence and acceptance rule. Preview only the choices needing attention. |
| **Workspace** | Show the employee’s queue, correspondence, versioned files and tools in use. Open, download or present a completed report. |
| **Manage ▾** | One staffing menu for promotion, demotion, model changes and firing. Review the [impact on duties and access](people.md) before committing. |

Omit choices unavailable to the acting role. An authorized manager can pause or reassign work from Progress. Inside Workspace, show job description, memory and access on demand. Opening a folder exposes only authorized company records. Inspecting the human’s own station opens **My work** and **My job**. Presence follows the signed-in user. No AI impersonates that user when they are away.

In a live desktop company, **Workspace** includes one read-only **Local desk folder** field above the files. Selecting the field selects the full native path for copying to a file manager. Resolve it through the authenticated runner for the active company and employee. Clear it immediately on a switch and discard late replies. Keep the path out of File Room, the web edition, the example and review copies. If access fails, give a repair step and leave the verified files available in the app. See [local desk files](company-file.md#local-desk-files).

### Checking how a task is going

From **Progress → Performance** or **Company → Performance**, select the AI employee and choose **Download report**. Keep [task mood](performance.md#task-mood-and-follow-up) in the written report. The app can identify a check-in by assignment and date for follow-up. Distinguish a check-in from an observed blocker and a request for help. Keep the next action visible even if mood is unknown.

Keep [agents’ written accounts](leadership.md#writing-the-performance-report) in the employee’s performance report. Identify the manager’s observation and the employee’s own words by author, assignment and date. Do not add leadership controls, scores, stage diagrams or a separate assessment view.

Let the authorized manager or owner save a short follow-up against the selected employee and task. Keep the note beside the evidence. Opening a report, changing views or saving a note never wakes an employee. No extra menu choice, pop-up, badge count or automatic message is needed.

## Shared rooms

[View the annotated floor plan](figures/office-plan.svg) · [Seats, Library and optional breaks](office.md) · [Storage, mail and customer service](communications.md)

Use a classic white arrow on desktop, a pointing hand for clickable controls and an arrow with an hourglass over the loading area. Preserve native editing and resize cursors and the System preference. Keep controls small. A green plus adds something and a white arrow in a green box advances setup. Retain words on consequential actions and distinguish stopping all companies from pausing just one. Use SVG symbols, accessible names and short tooltips in tight toolbars. Keep template selection to one list on the first page. Additional business templates should supply the purpose and employee profiles through data alone.

Keep the five employee actions. Room controls belong at the corresponding object and in Find. A companywide text address starts at **Meetings → All hands**. It pauses ordinary work and closes open discussions. Use a regular meeting when you want replies.

### Attend a discussion

From **3D office**, press **Escape** and choose **Meetings**. Choose the chair, guest list, agenda, optional assignment and turn limit. **Start meeting** sends the invitation and walks you to the room. For a discussion already in progress, open **Meetings** and choose **Join at** the named location. From **2D office** this frames the same gathering overhead. From **Logic** it takes you to Office. You can also stay in the panel to follow the exchange.

Only invited staff leave their desks. Each conference table has space for five AI employees and the owner’s place. The owner faces the table on arrival. Larger groups gather in the open hall by the Lobby, as do groups arriving when Conference N and Conference S are both busy. Office and Floor use the same [routes and timing](../src/views/spatialMovement.ts). An attendee appears in one place at a time. An imported standing model uses the employee’s standard character and shirt color while away and returns to the imported appearance at the desk. Reduced motion skips employee travel. The discussion can continue in any view. Enable **File → Keep working after close** for work to continue after all views close, with the runner still active.

Click the caption above the scene to open **Meetings**. Type a **Meeting message** and choose **Send** to address everyone in that discussion. The caption follows the newest text by time. The transcript preserves the order in which remarks became available to speakers. Use **Hide conversation** to dismiss the caption or **End meeting** to stop the discussion. Staff stay together briefly after a normal close, then return to their desks. The [meeting guide](meetings.md#desktop-meetings-today) covers privacy, turn limits, one-on-one reports and draft minutes.

### Room design targets

These goals extend the current text meetings and room controls.

| Place | 3D office | 2D office | Logic |
|---|---|---|---|
| **Server Rack** | Walk to a rack with an exposed motherboard, slot labels and health lights. Press E to open a scrolling list. | Click the rack in its room on the west wall. | Settings → Connections |
| **Supply Corner** | Browse a cabinet of labeled cassette or CD cases. Select one to inspect its purpose, version and required access. | Click the shelves in Supplies on the east wall or a checked-out tool at a desk. | Settings → Tools, or inspect a duty’s tools |
| **Break room** | Open the board or select Creative time to see the current piece and its meter, subject to access. | Click the room for activity, limits and posts. | Company → Creative time or Board |
| **Conference room** | Enter to listen, read captions or inspect the live projection. | Click an occupied room to follow the presentation. | Select a live meeting to inspect the discussion, file and decisions. |

The rack supports **Add**, **Test**, **Rename**, **Rotate** and **Disable** through the [same connection manager](integrations.md). A key is pasted only into a protected field. Screens in the world show safe labels and health. A worker collecting a tool animates a successful checkout. Two people may use a copy of the same approved package. Walking, a locked room, a missing animation or a closed client cannot change execution. Each function also has a direct keyboard route through Find.

An activity is visible because something happened. A handoff changes the receiving desk’s queue. A tool checkout points to an operation. A discussion has real participants, a question and a [live record](meetings.md). Selecting the activity shows the underlying event. **Creating** links to a metered [creative turn](office.md) and its allowance. **Idle** carries no inference charge. Avoid fake typing, ambient model calls, status chatter and wandering purely to suggest productivity.

## Everyday assignments

An employee’s Assign action opens a blank request for that employee. Allow one connected employee and no prescribed deliverable. Offer independent review explicitly. Keep inventory in Tools or the isolated demo. The [direct assignment contract](assignments.md) covers desk sources, tools and the limits of the runtime.

Clicking the brand opens Home. Select the company name to open it. Show **Activate** or **Stop** per company and a separate confirmed delete action. Put the quit **×** in the desktop title bar. Keep the status bar usage control available in all three views. Management and Logic use the same top-down reporting tree. Paired branches preserve the actual supervisor of every employee, including larger teams.

## A morning at Northstar

[Illustrated selection](figures/one-company.svg) · [Exact example records](examples/stock-check.json)

Northstar uses the 64-position plan. Station C16 is labeled B4. Other companies allocate an eligible seat on their chosen plan. In this example the human is still CEO and has chosen to review purchases. This walkthrough uses a simulated store and supplier, a USD 75.00 example daily limit and an owner authorized to approve simulated purchases. No real account is connected. In a live company the owner must enable spending, bind an authorized supplier and set limits first. Miles can propose a purchase. Only the action broker can submit it after the owner decides.

1. In **Logic**, add an Employee named Miles, set the role to Inventory analyst and connect the weekday 09:00 trigger. His duty checks available cartons for one item and location, includes outstanding orders and proposes a replenishment up to twelve. Choose **Publish**. The preview shows one hire, one desk, one schedule, read access and no purchase authority.
2. In **2D office**, select B4. At 09:12 Miles shows **Awaiting approval**. Open `stock.csv`. It records eight available, none incoming and a target of twelve. The shortfall is four. An attached supplier quote totals USD 48.00. Both the count and quote have times and sources.
3. In **3D office**, walk up to B4. The monitor shows the same report. Ask “Why four?” Miles links the three inputs and the calculation. Ask “What if I wait?” The response must distinguish the known quote expiry from any prediction of future demand. These questions cannot submit the order.
4. Open **Review purchase**. The confirmation names the company, vendor, item, destination, total, payment alias, quote expiry, evidence and remaining limit. The example offers **Simulate approval**, **Reject** and **Request changes**. A live confirmation uses **Approve USD 48.00 once** and identifies the real account. Recheck price, available stock and outstanding orders before submission. A changed price invalidates this decision.
5. Simulate approval once in any view. The others immediately show the same pending submission. If the supplier times out, show **Outcome unknown · Check supplier**. No second Buy button appears. When a verified receipt arrives, display **Ordered · Awaiting delivery**. The next check includes that open order. It must never turn the original eight into twelve simply because a purchase succeeded.

## A second company · A software studio

The owner switches from Northstar to a studio, connects a repository and asks its engineering lead, “Keep the export feature working after every change. Prepare fixes. I handle releases.”

1. In 2D office, the lead proposes a maintainer to reproduce failures and prepare patches, plus a reviewer to run an independent export check. The owner sees the two charters, approved paths, test commands, model limits and zero deployment access before hiring. A shared login supplies inference. The workers get separate sessions and workspaces.
2. In Logic, the owner connects a change event to the check. A passing test ends the duty without starting a model. A failure opens one job per failing revision. A maintainer may attempt two fixes before escalating. A reviewer receives the exact patch and a fixture with the expected output.
3. At the maintainer’s desk in 3D office, the owner can open the failing output, inspect the diff and ask why the patch changed a particular file. The reviewer’s monitor shows the new export and the independent comparison. A green test against an obsolete revision is visibly stale.
4. **Review patch** shows the base revision, changed files, check evidence and whether the target has moved. **Open pull request** is a separate authorized action. The owner still controls merge and release. The next event can prove whether the fix reached the target. Northstar’s store connections remain inaccessible throughout.

## What each view is good at

### 3D office · Visit a person

Use the full work area for the 3D scene. The directory and inspector stay closed while walking. Clicking an employee or pressing **E** opens a conversation over the room, with access to the same actions as Floor and Logic. Escape or the red **×** returns to the same camera pose. Keep directory search available through **Ctrl+F** and the View menu. Opening a conversation or switching views alone never calls a model.

Build a continuous, human-scale, first-person workplace. Use believable eye height, floor contact, sight lines, light, materials, collision and spatial audio with independent mute. Keep stylized imported characters legible in realistic lighting. A clear entry aisle leads to named rooms. Each room groups work for a project or department. The wall display shows its objective, current result, due date and unresolved decisions. The selected plan fixes the perimeter and station count. The user can explicitly change plans after previewing where every employee will sit.

- On touchscreens use a circular joystick for proportional movement. A separate finger can drag to look while walking. A tap interacts. Ignore incidental movement near the center. Release movement on interruption, loss of capture, blur or a blocking panel.
- Walk with WASD or the arrow keys. Hold either **Shift** key to run at twice walking speed. Release it to keep walking. Shift alone leaves automatic routes and the idle view unchanged. Click open space to engage free mouse look. Where supported the pointer locks to the room, including in Safari. In Safari click open space again after closing a menu. If the browser denies capture, hold the pointer just inside a side edge to keep turning or click open space to retry. Aim the crosshair and click or press **E**. A first click directly on a nearby person or service opens it immediately. Remappable keyboard controls are available under **Office commands → Controls**.
- **Escape** releases mouse look and opens **Office commands**. Use movement controls to visit a desk or switch to 2D office. While walking to a meeting, open commands to choose **Stop walking** or move manually to take control.
- Walk past a desk without opening it. The nearest visible target receives a single outline and nameplate. Walls block interaction. Interact with the employee to open **Talk** or use **Progress** or **Workspace** to read a report.
- The active display faces the employee. From the aisle the visitor sees the casing and vents. At the desk, a monitor shows the most recent authorized artifact, timestamp and check result. No artifact yet means **No report yet**. Inside report history, A/D or the on-screen controls step through dated results. Movement stops while inspecting. Escape backs out one layer and restores the previous view direction.
- Select **Talk** to address this employee in their work context. Typing never moves the player. Use **Messages** to speak to a colleague remotely. No user has to walk to reach a time-sensitive decision.
- Characters may turn to speak, work at a desk or walk to a room. Movement is cosmetic. When an assignment is waiting but its employee is working elsewhere, show the current work and a separate waiting count. A completely blocked employee shows the reason and elapsed time, even without a matching animation. Pathfinding failure cannot hold up a task.

**Character import.** Ship an original generic pack. Let the owner select local self-contained GLB files, preview and save a private company pack. Preserve the original proportions of short, tall, humanoid and non-humanoid rigs. Validate size, mesh and texture budgets, orientation, scale, supported extensions, skeleton, clips and bounds in an isolated importer. Reject external resource loads and executable content. Offer a standing station for rigs without a seated pose. Map idle, walk, work, speak and wait clips explicitly. Apply root motion or locomotion once. Missing clips use a still pose. Bake or supply a matching top-down sprite and portrait. Replacing an asset leaves employee ID, desk, work, permissions and history unchanged. Test with owner-supplied game exports without requiring access to a private repository.

### 2D office · Direct a department

Present a fixed overhead, tile-based office with clear walls, doors, workstations and small directional sprites. **There is no controllable player.** Mirror the Office floor plan. At the widest zoom show department totals and blocked counts. Zoom in to see employee names, state symbols and task titles.

- Drag empty space to pan, wheel or pinch to zoom around the pointer, click to inspect, shift-click or shift-drag to select several workers. Double-click a room to frame it. Provide fit, keyboard navigation and an equivalent list.
- Drag an employee to a vacant desk to reseat them. Drag a task onto a worker to preview reassignment. Use different handles and previews. Neither gesture changes reporting lines. Reassignment names the previous owner, current checkpoint and work that must stop first.
- Group actions show counts, ineligible recipients and expected usage. **Assign once** creates one shared assignment with a single accountable lead. **Give each a copy** creates N tasks only after showing N and the aggregate cost bound. Never multiply a purchase or approval this way.
- Select a manager and use **Assign → Staffing plan**. Where review is required, inspect a proposed team as outlined desks and a matching graph diff. The preview occupies no real seats. Accept the whole plan, edit it or reject it. A manager operating within a standing delegation can commit directly. New staff receive real desks and appear in all views together.

### Logic · Design and diagnose

Render only typed nodes, ports, values, statuses, clocks, run IDs and labeled edges. No avatars or office geometry. Use time-ordered traces to answer why a transition fired. Selecting an edge reveals its predicate, last input, last result and blocked reason. A table alternative exposes all nodes, links and commands.

1. Add a trigger, employee, work request, meeting, check, decision, effect or outcome. The Employee control creates a named employee with a role assignment. **Assign existing** references an existing employee. Checks and timers have no artificial headcount. Move a node without changing execution or moving a desk.
2. Connect compatible ports. Annotate a branch with its explicit rule. Mark the timeout, reject and error destinations. Inline validation points to invalid edges and offers a specific repair. See [execution semantics](runtime.md).
3. **Test with snapshot** traces the draft using recorded or supplied values without model calls, network access, hiring or writes. Display missing inputs as unknown. **Publish** shows new jobs, retired links, rights requested, cost bounds and affected live work. Preview and live are unmistakable.
4. In **Live**, follow a token of work through each check and inspect the exact evidence. **Pause here** stops future transitions at a safe boundary. **Revise** opens a new draft. Restoring an older plan publishes a new revision and preserves already executed effects.

## The employee conversation

**Talk** opens a dated thread for the selected employee. The desktop shows whether a message is queued, receiving a reply, saved or failed. Scroll up to read earlier messages and use **Latest** to resume following new ones. Expand **Check the cited file** when an answer links evidence. A connected AI reply uses the employee’s selected model. An offline saved message stays in the record without generating a response. Use **Meeting message** for a remark intended for everyone in a discussion.

Talk and Progress share the employee inspector. Its header shows name, active role, manager, current duty, status and freshness. Show a model’s summary separately from tool evidence. Never display private model reasoning.

| User intent | Example | Result |
|---|---|---|
| Inspect | “What changed?” | Open the last verified diff at no inference cost. A separately labeled AI explanation may use the configured model. |
| Ask | “Why four?” | A reply with evidence or an explicit unknown. The message cannot change the duty. |
| Assign | “Check again at noon today.” | Preview one job with absolute local date, zone, owner, inputs and budget. **Assign** commits once. |
| Change standing instructions | “Make twelve the new target.” | Show old and new values, author, start date and affected jobs. Require confirmation of a charter revision. |
| Delegate | “Hire two people to check late orders.” | Return a structured staffing plan with responsibilities and limits. Apply the [hiring rules](runtime.md). |

An **Ask** message runs against a read-only snapshot in a separate context. It cannot steer an executing worker or invoke a write tool. Turning an answer into an assignment requires a separate confirmation. A work instruction sent during a run shows **Queued**, **Delivered** or **Needs attention**. Deliver at the next safe checkpoint or offer an explicit interruption. Do not let competing sessions change the same work. A project review can gather the current evidence and blockers for selected staff without calling every model. Use **Assign** to turn a proposed follow-up into a traceable task.

## Running the business

**Credit incident.** The rack might show “Primary balance exhausted · 6 employees affected · 4 continued · 2 waiting.” Select a name to inspect the saved step, current model, reason, remaining budget and next check. Repair one connection for everyone. No separate dialogs for each retry. A user can change defaults in **Manage → Change model**. A worker can only step down within the [approved range](routing.md).

Begin with the decision that matters most. For each blocked task show the colleague who can unblock it and one next action. A worker’s heartbeat only proves contact. Show the last meaningful milestone separately. Use measured counts such as “6 of 10 files verified” when the denominator is known. Otherwise show the current step and elapsed time. Never interpolate a progress bar from time or tokens.

The company summary shows each outcome’s target, last observed value, change over the selected period, source freshness, owner and next check. Separate open commitments, settled spend, estimated model charges and actual reported fees. Show **Unknown** when a source is missing. A completed run and a business outcome are different measures.

Use text plus shape for state, high contrast, scalable labels, remappable controls, reduced motion and visible focus. All authorized commands, especially stop and review, remain accessible without fine pointer control, audio, color perception, pointer lock or a functioning 3D renderer.

**Reference.** The [supplied clip](https://x.com/bloomjpg/status/2137059735203418442/video/1) informed the brief. Direct playback was unavailable. Published descriptions of [desk reports](https://antihype.com.br/c/ia/xqc-escritorio-virtual-agentes-de-ia/) and [project rooms](https://neongamewall.com/news/xqc-ai-office-mouse-cheese-wheel-game) informed the interaction design. The execution and safety design here is independent.
