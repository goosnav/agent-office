# The office as a working floor plan

[Specification](README.md) / Office, Floor and Logic · AO-33–38, AO-42–43

**New company → Choose office size** offers exactly **16**, **32** and **64** positions before the first hire. Choose one to preview its layout, eligible seats and free capacity. The selection is required. No size is silently applied. Keep the choice when navigating back in setup. Save it with the new company in the same transaction as the human’s station.

![Office size picker showing a user selecting 32 positions from 16, 32 and 64](figures/choose-size.svg)

All three plans use a square footprint, four conference rooms and the same services. Size changes the roster limit and floor geometry. It never changes the model budget or concurrent worker limit. Start with just the human’s station occupied. Empty desks consume no model calls, sessions or background jobs. Hiring fills an existing seat. The building never grows when a manager asks for more staff.

![Square office with 15 perimeter offices, four islands of cubicles, four conference rooms, reception, services, Library and Principles](figures/office-plan.svg)

## Seats and circulation

| Plan | Leadership offices | Cubicles | Reception | Maximum roster |
|---|---|---|---|---|
| 16 | 3, one each on north, west and east | 12, four islands of three | 1 | 16 |
| 32 | 7, three north and two on each side | 24, four islands of six | 1 | 32 |
| 64 | 15, five on each of the north, west and east walls | 48, four islands of twelve | 1 | 64 |

- Count one home station per active employee including the human. Holding two roles does not require two desks. Draft hires, archived staff, temporary model attempts, conference chairs and tool copies do not count. A paused employee retains a seat. After placing the human, the three plans have 15, 31 or 63 unoccupied positions respectively. Show reserved positions separately from seats immediately available for a given role.
- Reserve enclosed offices for the CEO, executives and managers by default. Keep reception available for a customer-service role. Managers may work from cubicles. If no suitable seat remains, show the available **eligible** count and the reason. The user can explicitly release a reserved seat for general use. A vacant front desk still routes cases. Changing seats never changes access or authority.
- Each island has a stable identity. On the illustrated plan A covers C01–12, B covers C13–24, C covers C25–36 and D covers C37–48. In the [stock example](examples/stock-check.json), Mina’s familiar B4 label is the fourth seat in island B, C16. Store stable station IDs, allow local display names and search both. Preserve employee IDs when moving.
- The cross aisles link all four conference rooms. A continuous outer aisle serves the offices. Keep the southern entrance, Library, poster, service counters and door swings clear. Validate walking routes to every seat and interaction point, including with the largest supported character bounds. Provide keyboard and search alternatives to walking.
- **Company → Floor plan** shows staffed, reserved and available positions by class. Preview edits in Floor and validate reachability before publishing. Changes update 3D geometry and 2D coordinates together. Logic shows seat IDs and capacity as information. A desk move has no workflow effect.
- Reserve all required seats transactionally with the [hire](runtime.md). Two managers competing for the last seat cannot both succeed. If a plan cannot fit, preserve it as **Needs space** with **Reassign**, **Change plan** and **Cancel**. No ghost worker may start billing. The user can later select another of the three plans with an explicit seat map, preview and rollback. Import restores the saved plan. A new company made from a template still offers all three sizes and checks any proposed staffing. Reject a smaller plan while anyone lacks a station. Never silently terminate, duplicate or reset staff.

## A short walk from the entrance

From the south doors, Reception is ahead. The Outbox sits beside it. Turn left for tools, infrastructure and the break room. Turn right for stored work. Walk toward the central aisle for the Library and the Principles poster. North, west and east offices look inward onto the team.

| Object | In Office or Floor | In Logic |
|---|---|---|
| Reception | Open the customer queue, service targets, current coverage and handoffs. A named receptionist is optional. | Cases |
| Outbox | Check the destination, open the exact final file, inspect delivery progress and resolve exceptions. | Deliveries |
| Supply Corner | Open labeled drawers of cassettes or discs. Inspect or check out an approved **tool**. | Settings → Tools |
| Server Rack | Inspect account health, shared credit incidents and permitted alternatives. Only authorized settings expose credential actions. | Settings → Connections |
| File Room | Open a project cabinet for **files**, code revisions, drafts, reports and receipts. | Files |
| Library | Read approved guidance, compare editions and pin the section that governs a duty. | Company → Library |
| Principles poster | Select a line to open its current source and effective date. | Library → Principles |
| Break room and corkboard | Browse permitted notices and optional creations. Post, unpin or archive according to rights. | Company → Board |
| Conference rooms | Join one active discussion or inspect a scheduled presentation. | Meetings |
| Shared hall | Start or join a [companywide announcement](meetings.md). | Meetings → All hands |

**Interaction rule.** One selection opens the underlying record or action. The same permission, command and audit entry apply in every view. Use Find for direct access. A tool checkout may show a worker retrieving a cassette. The real operation proceeds independently of the animation. No supply inventory game, room maintenance, morale meter or extra confirmations.

A physical conference room can host one visible meeting at a time. Reserve a free room atomically, release it on closure and show the next available slot. If four are busy, offer an asynchronous handoff, later booking or a clearly labeled remote session. Never merge unrelated conversations or expose their contents to free a room.

## The Library and operating principles

The Library is a curated index of approved [File Room](communications.md) revisions. It uses the same stored bytes and access rules. Put the employee handbook, founding documents, operating principles, brand guide, department procedures, examples of accepted work and policy references on named shelves. A draft saved in a folder does not become guidance automatically.

1. **Publish.** A designated publisher names the responsible role, audience, applicable work types, effective date, source revision and document it supersedes. Show a diff and affected duties. Record approval, retain earlier editions and separate draft, scheduled, active and retired versions. An uploaded document cannot grant a permission.
2. **Orient new staff.** On activation, assemble the employee’s required reading list and job-specific excerpts. Record the revision supplied and any required acknowledgment or demonstration. Delivery alone cannot establish understanding. If a required operating procedure is missing, block only dependent work and ask its maintainer once.
3. **Use during work.** Resolve the current applicable versions at planning and before relevant actions. Load only required sections and relevant examples. Reuse cached extracts by content digest and authorization scope. Cite the source, revision and section in consequential decisions and artifact checks. A brand task can load the approved mark and typography guidance without copying the entire handbook into each prompt.
4. **Handle changes.** Supersession invalidates affected extracts, plans and checks. Revalidate unfinished work at its next checkpoint. Require an immediate recheck for revoked access, changed external commitments or sensitive data. Preserve historical references. Do not republish old output automatically. Flag conflicting authoritative documents to their owners. The recorded company policy and role grants remain the enforcement boundary.
5. **Display the essentials.** Let the publisher pin a short ordered selection of company-visible principles on one wall. Each line links to its authoritative section. Edits to that edition update the poster without regenerating text. Hide withdrawn or restricted material. If a source is unavailable, mark it stale and provide a repair link. Post an announcement to the board or call an all-hands for a material change.

## Optional breaks without an idle token bill

A break is a temporary availability state and an optional use of tools. The runner may show an idle employee walking to the break room, sitting down or playing a local crossword. No model is asked periodically whether it wants a break.

- Let an employee request a short break at a normal checkpoint. The scheduler can also choose a zero-inference activity from local assets when no work is ready. Protect time-critical coverage. A ready priority assignment or an all-hands interrupts the break. Store the prior task and the return trigger. A break never holds a model slot, paid session, exclusive tool or customer case hostage.
- Expose `board.read`, `board.pin` and `board.unpin` as ordinary scoped tools. A pin references an existing authorized note, memo, poem, drawing or announcement. Record author, audience, time, expiry and source. Limit size and frequency. Support moderation and archiving. A pin cannot assign work, change the handbook, trigger automatic replies or authorize spending.
- Default **additional creative inference allowance is zero**. Employees may pin existing work or use local, non-generative activities. If the user enables creative model calls, require a separate small per-company allowance within the total budget, permitted tools, frequency and duration. Account for local compute too. Never borrow the protected business reserve, start an idle brainstorming loop or switch to paid fallback for recreation.
- Exclude recreational activity from productivity scoring. Keep creation cost visible. Disable the feature without affecting business notices, the handbook, personal assignments or normal scheduling.
