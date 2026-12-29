# The office as a working floor plan

[Baseline 1.3 requirements](archive/requirements-1.3.md) / 3D office, 2D office and Logic · AO-33–38, AO-42–43

**New company → Choose office size** offers exactly **16**, **32** and **64** positions before the first hire. Choose one to preview its layout, eligible seats and free capacity. Review the selected size before continuing. Keep the choice when navigating back in setup. Save it with the new company in the same transaction as the owner and starting team.

![Office size picker showing a user selecting 32 positions from 16, 32 and 64](figures/choose-size.svg)

All three square plans have two conference rooms, **Conference N** and **Conference S**. This layout replaces the original four-room design to give the Server Rack its own room on the west wall and Supplies its own room on the east wall. Existing companies keep their station IDs, staff capacity and seat assignments.

Size changes the roster limit and floor geometry. It never changes the model budget or concurrent worker limit. In a blank company the owner walks the office and all employee desks are empty. Empty desks consume no model calls, sessions or background jobs. Hiring fills an existing seat. The building never grows when a manager asks for more staff.

![Square office with 15 perimeter offices, four islands of cubicles, two conference rooms, dedicated Server Rack and Supplies rooms, Reception, Outbox, File Room, break room and Library](figures/office-plan.svg)

## Seats and circulation

| Plan | Leadership offices | Cubicles | Reception | Maximum AI staff |
|---|---|---|---|---|
| 16 | 3, one each on north, west and east | 12, four islands of three | 1 | 16 |
| 32 | 7, three north and two on each side | 24, four islands of six | 1 | 32 |
| 64 | 15, five on each of the north, west and east walls | 48, four islands of twelve | 1 | 64 |

- Count one home station per active AI employee. The human walks the office without a stationary duplicate, portrait or reserved office. Keep the owner’s desk files and reporting role. Holding two roles does not require two desks. Draft hires, archived staff, temporary model attempts, conference chairs and tool copies do not count. A paused employee retains a seat. Before hiring, the three plans have 16, 32 or 64 unoccupied positions respectively. Show reserved positions separately from seats immediately available for a given role.
- Reserve enclosed offices for the CEO, executives and managers by default. Keep reception available for a customer-service role. Managers may work from cubicles. If no suitable seat remains, show the available **eligible** count and the reason. The user can explicitly release a reserved seat for general use. A vacant front desk still routes cases. Seat restrictions apply to new placements. An incumbent may keep an occupied office after a role change until it is vacated. A CEO transfer at full capacity needs no extra desk. Offer an optional atomic seat swap with a preview. Changing seats never changes access or authority.
- Each island has a stable identity. On the illustrated plan A covers C01–12, B covers C13–24, C covers C25–36 and D covers C37–48. In the [stock example](examples/stock-check.json), Miles’s familiar B4 label is the fourth seat in island B, C16. Store stable station IDs, allow local display names and search both. Preserve employee IDs when moving.
- The cross aisles link both conference rooms to the Server Rack and Supplies. A continuous outer aisle serves the offices. Keep the southern entrance, Library, poster, service counters and door swings clear. Validate walking routes to every seat and interaction point, including with the largest supported character bounds. Provide keyboard and search alternatives to walking.
- **Company → Floor plan** shows staffed, reserved and available positions by class. Preview edits in **2D office** and validate reachability before publishing. Changes update 3D geometry and 2D coordinates together. Logic shows seat IDs and capacity as information. A desk move has no workflow effect.
- Reserve all required seats transactionally with the [hire](runtime.md). Two managers competing for the last seat cannot both succeed. If a plan cannot fit, preserve it as **Needs space** with **Reassign**, **Change plan** and **Cancel**. No ghost worker may start billing. The user can later select another of the three plans with an explicit seat map, preview and rollback. Import restores the saved plan. A new company made from a template still offers all three sizes and checks any proposed staffing. Reject a smaller plan while anyone lacks a station. Never silently terminate, duplicate or reset staff.

## A short walk from the entrance

Enter through the south doors into the Lobby, with Reception on the left and the Outbox on the right. Along the south wall, turn left for the File Room and then the break room. Turn right for the Library, its Principles poster and then Conference S. Follow the west aisle to the Server Rack or the east aisle to Supplies. Conference N overlooks the central desks.

| Object | In Office or Floor | In Logic |
|---|---|---|
| Reception | Open the customer queue, service targets, current coverage and handoffs. A named receptionist is optional. | Cases |
| Outbox | Check the destination, open the exact final file, inspect delivery progress and resolve exceptions. | Deliveries |
| Supplies (Supply Corner) | Open labeled drawers of cassettes or discs. Inspect or check out an approved **tool**. | Settings → Tools |
| Server Rack | Inspect account health, shared credit incidents and permitted alternatives. Only authorized settings expose credential actions. | Settings → Connections |
| File Room | Open a project cabinet for **files**, code revisions, drafts, reports and receipts. | Files |
| Library | Read approved guidance, compare editions and pin the section that governs a duty. | Company → Library |
| Principles poster | Select a line to open its current source and effective date. | Library → Principles |
| Break room and corkboard | Browse permitted notices and optional creations. Post, unpin or archive according to rights. | Company → Creative time or Board |
| Conference rooms | Join one active discussion or inspect a scheduled presentation. | Meetings |
| Shared hall | Start or join a [companywide announcement](meetings.md). | Meetings → All hands |

**Interaction rule.** One selection opens the underlying record or action. The same permission, command and audit entry apply in every view. Use Find for direct access. A tool checkout may show a worker retrieving a cassette. The real operation proceeds independently of the animation. No supply inventory game, room maintenance or extra confirmations.

Keep [task mood](performance.md#task-mood-and-follow-up) inside the authorized performance reports. Leave desks, nameplates, sprites and avatars free of morale meters or mood badges. Clothing, movement, time in the break room and idle poses say nothing about how an assignment is going. A real blocker remains visible through the usual work status.

Each conference table seats five AI employees and the owner. Reserve one available room per discussion and keep that choice for the meeting. Hold the room for 20 seconds after closing so attendees can leave. When both rooms are busy or the group is larger, gather in the open hall by the Lobby. Keep each group’s invitations, transcript and access controls separate.

## The Library and operating principles

The Library is a curated index of approved [File Room](communications.md) revisions. It uses the same stored bytes and access rules. Put the employee handbook, founding documents, operating principles, brand guide, department procedures, examples of accepted work and policy references on named shelves. A draft saved in a folder does not become guidance automatically.

1. **Publish.** A designated publisher names the responsible role, audience, applicable work types, effective date, source revision and document it supersedes. Show a diff and affected duties. Record approval, retain earlier editions and separate draft, scheduled, active and retired versions. An uploaded document cannot grant a permission.
2. **Orient new staff.** On activation, assemble the employee’s required reading list and job-specific excerpts. Record the revision supplied and any required acknowledgment or demonstration. Delivery alone cannot establish understanding. If a required operating procedure is missing, block only dependent work and ask its maintainer once.
3. **Use during work.** Resolve the current applicable versions at planning and before relevant actions. Load only required sections and relevant examples. Reuse cached extracts by content digest and authorization scope. Cite the source, revision and section in consequential decisions and artifact checks. A brand task can load the approved mark and typography guidance without copying the entire handbook into each prompt.
4. **Handle changes.** Supersession invalidates affected extracts, plans and checks. Revalidate unfinished work at its next checkpoint. Require an immediate recheck for revoked access, changed external commitments or sensitive data. Preserve historical references. Do not republish old output automatically. Flag conflicting authoritative documents to their owners. The recorded company policy and role grants remain the enforcement boundary.
5. **Display the essentials.** Let the publisher pin a short ordered selection of company-visible principles on one wall. Each line links to its authoritative section. Edits to that edition update the poster without regenerating text. Hide withdrawn or restricted material. If a source is unavailable, mark it stale and provide a repair link. Post an announcement to the board or call an all-hands for a material change.

## Furnishings and personal art in the current build

The pixel chimera marks the application. The three view buttons use a building, a saturated four-pane grid and a circuit. Keep the same keyboard shortcuts and saved view IDs. The [3D office](../docs/screenshots/office-desk.png) and 2D plan share seat identifiers and collision rectangles. Plants occupy designated footprints. Changes to dividers, signs and art cannot narrow the route. The [wall finish](../docs/screenshots/office-finish.png) uses a single 256 × 256 matte texture with a small brightness change near the top and bottom. No repeating edge shadows.

Use the [existing Talk, Messages and Corkboard controls](../README.md#decorate-the-office). The latest valid decor instructions determine the layout. A furnishings request is a single metered decision. A pin is a validated reply attributed to its employee. The latest pin in each scope follows that author, with one personal and one shared picture at most. Archived employees leave no active pins. A move, reload or simultaneous view must not invoke another model. The shared print switch leaves desk pictures alone.

An explicit desk auto request lets an employee append a drawing to a later direct reply. Only that employee can update that desk. A successful one-time desk request ends this permission. Model output cannot grant itself access to images or the network. Drawing data has up to 16 bounded shapes. The desktop gallery exposes titles only, reads a single choice and stores a fresh JPEG of at most 96 × 72 pixels. The web option permits one selected direct image from the owner's list. Visiting a room never contacts the source. Keep a copy under the desk's files and retain the pin in the operating record. Failures preserve the previous picture.

The renderer packs artwork into one texture for the room. Missing optional art must leave walking, meetings and picking available. Verify the real model path separately from browser fixtures. Scheduled creative time below is still a separate requirement.

## Creative time

At the **Break room** or **Company → Creative time**, the owner can let employees spend actual tokens on their own ideas. **Off** is the initial setting until the owner opts in. **On** offers a positive allowance, the selected model, the maximum company exposure and the next opportunity before saving. A saved policy permits repeated sessions without asking again unless strict review is enabled. Show the same switch, usage and stop control in every view. A passive break or a walk consumes no inference and never earns an entry in the creative log.

**What the owner sets.** Offer minutes and tokens per employee per company day, a shared daily creative token limit, an allowed model and a window for free time. In the details, set frequency, turn timeout, allowed creative tools and narrower role or individual limits, including exclusion. Show the effective minimum, available and reserved amounts, reset time, expected price or unknown cost, and the reason an employee cannot start. Time, tokens and any financial limit all apply. A zero limit disables the affected activity. Validate that at least one bounded turn fits.

**What an employee does.** At an eligible opening the runner starts a real creative turn. The employee chooses the activity, such as composing a poem, making a sketch with a drawing tool or solving a puzzle. Let them keep the work private or pin an allowed result. A decision to pass still costs the actual inference used. Avoid scripted minigames and a second model call asking whether they want the first. A client can be closed throughout.

1. **Offer once.** Use a durable opportunity ID per employee, company day and scheduled window. A request made at a normal checkpoint can use the next eligible opening. A timer or work completion may trigger the same opening exactly once. When several employees qualify for a small shared pool, prefer the least recently served and rotate ties across days. Check all ready work, customer coverage, pauses and outstanding holds first. Skip an expired opening. Never run a backlog of missed breaks.
2. **Reserve.** Use the [normal admission path](routing.md) with purpose `creative`. Atomically hold maximum input, cached and output usage including reasoning counted once, active seconds, tool cost, a worker slot and applicable spend capacity. Check the employee, creative pool, unprotected company inference budget, shared account and pacing limits together. Exclude protected capacity. Require bounded, metered routes, including local ones. Never silently substitute a paid route.
3. **Create.** Set a real timeout. Charge active execution from dispatch through completion or confirmed termination, including tool work. Use an isolated scratch space and separate session with only the employee’s permitted creative context and tools. No customer data, business memory writes, external sends, arbitrary code execution, purchases or task creation. An internal post uses the board permission. Ordinary paid design assignments follow their business brief and remain business work.
4. **Interrupt.** Ready business work for that employee, all hands, a pause, revocation or switching Off cancels the turn, fences late output and gives business work first claim on available capacity. Recheck authorization before pinning. Preserve prior valid posts. A canceled session cannot restart on adjournment or re-enabling.
5. **Settle.** Record actual tokens, time and charges once by request and receipt, even on failure or cancellation. Release unused holds on proof. Keep uncertain usage reserved and block another creative turn for that employee until resolved. Count overruns in full, pause creative starts and alert the owner. Preserve receipts, holds and used opportunities on restart, transfer and settings changes. Reset once at the next company-day boundary with no rollover. Attribute a crossing session to its start window and carry unresolved exposure against new capacity until settled. A clock or time-zone change cannot mint an extra window.

**Example settings.** Marco has 1,000 tokens and five minutes. The whole team shares 1,500 creative tokens today. He reserves 600 tokens and 60 seconds, uses 180 input and 300 output tokens in 45 seconds and saves a poem. His panel reads **520 tokens · 4m 15s left**. The team has **1,020 tokens** left. The [metering example](examples/creative_time.py) exercises these figures and a race for the last shared tokens. The model price and caps there are synthetic.

**Corkboard.** Expose `board.read`, `board.pin` and `board.unpin` as scoped tools. A pin references an authorized version with author, audience, time and expiry. Limit size and frequency, support moderation and archiving. An announcement can remain available with Creative time off. Reading a pin grants no authority, starts no work and triggers no automatic replies. [Report creative costs separately](performance.md).

### Local objects in the desktop office

In a live desktop company, Library also browses `library/`, Supply Corner browses `tools/` and an employee’s Workspace browses that desk’s `files/`. Reuse the existing panels. Refresh the current folder while visible and show a copyable reference beside a text preview. Use the verified root for each company. Keep working files distinct from checked assignment records. Listing a file confers no policy or execution privilege. See [live folders](company-file.md#live-folders-and-terminal-work).
