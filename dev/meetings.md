# Deliverables and live meetings

[Specification](README.md) / Collaboration · AO-26–28, AO-42–43

## Desktop meetings today

Open **Meetings** from the company navigation or a conference room. In a desktop company, choose a **Chair**, invite one guest for a one-on-one or several for a group, and write an **Agenda** of up to 1,200 characters. **Select all** includes every eligible guest. Check the audience before choosing **Start meeting**. The owner can read the discussion as each speaker finishes and choose **End meeting**. Opening the inspector costs no model turns.

The chair and guests must be distinct, active AI employees with connected local models. A paused employee or someone already in another open meeting cannot join. At full occupancy the largest office allows one human owner, one AI chair and 62 AI guests. The owner observes and organizes. The example company and browser-only edition support the separate **All hands** text broadcast.

**What everyone receives.** The agenda, roster and prior remarks are shared within the meeting. If the owner links a completed or blocked **Related assignment**, the invitation shares its ID, title, status, owner and reviewer IDs, any fixed validation message about a missing or invalid count, and up to 240 characters from an available review. The runner checks that the linked outcome still matches before each turn. It does not attach the source files, drafts, private reports or raw error details. Each speaker also receives their own profile and applicable [local instructions](company-file.md#instructions-for-the-next-model-turn), including `prompts/meeting.md`. Keep sensitive material out of shared agendas and remarks. See [performance reviews and group discussions](leadership.md#performance-reviews-and-group-discussions) for the manager’s narrower invitation rights.

**Record of the discussion.** Show the attributed transcript first. Treat the chair’s final summary as an AI draft. Check claims against the previous remarks and source work before using them. A decision mentioned by the chair does not change an assignment.

**How the discussion runs.** The chair opens, each guest has one turn in roster order, and the chair writes the minutes. Each contribution comes from that employee’s own model turn. The [runner](../src/core/meetings.ts) saves the speaker, text and time. A speaker can disagree or decline to offer a view. For long discussions, the runner shortens earlier remarks to fit the context window. If necessary it keeps excerpts of the opening and four most recent remarks and tells the speaker how many it omitted. Check the transcript before relying on the minutes. A proposed next step creates no assignment, order or external message.

| Attendance | Maximum AI turns | Deadline from creation |
|---|---|---|
| Chair and one guest | 3 | 16 minutes |
| Chair and two guests | 4 | 18 minutes |
| Chair and 62 guests | 64 | 138 minutes |

The deadline includes ten minutes plus two minutes per possible turn, including waits. Each turn has up to 90 seconds, an 8,192-token context, 512 output tokens and a 2,000-character contribution limit. The runner reserves 8,704 ordinary business tokens for each admitted turn and reconciles actual usage. Other work, questions and management decisions can run first. A large invitation can exhaust the available time or budget before everyone speaks. A long agenda or local instructions can leave too little room for the prompt. The roster limit alone gives no guarantee of completion or summary quality.

**What survives.** **Past meetings** shows the transcript and, on completion, the chair’s minutes. The desktop writes a completed record such as `messages/R-1.txt` to each participant’s desk. An early stop, failed call, change of access or restart during a call can end the discussion with a partial transcript. Late usage can settle without adding a line. A restart between turns can continue eligible work within the original deadline. A read-only backup permits no further turns.

**All hands** lets the owner post one text address without generating replies. It pauses ordinary work and ends open discussions. **Adjourn** allows eligible work to resume. It does not reopen those discussions.

## Broader delivery and attendance goals

The remaining sections describe the target workflow. Editable slide decks, live audio and captions, human speaking turns, automatic follow-up assignments, scheduled broadcasts and a return to interrupted meetings still require separate qualification. The [desktop meeting checks](acceptance.md#desktop-meeting-checks-for-t34-and-t35) cover the text discussion only.

The goal is for a department to finish a report, present it to another department and act on the decision while the human is away. Opening the Conference room should let the human join work in progress. A meeting earns its cost by resolving a question, assigning work or exposing a specific missing input.

## Ask for a result

At Marco’s desk, choose **Assign** and enter “Bring me a PowerPoint on marketing progress every Friday. Show what changed, explain the largest gap and recommend what to do next.” The same form opens from Floor and Logic.

| Field | Weekly marketing review |
|---|---|
| Accountable employee | Marco, CMO |
| Deliverable | Editable `Weekly-marketing-review.pptx`, speaker notes, slide previews and linked source evidence |
| Coverage | Previous complete week in company time, comparison week, target, actual, gaps and proposed next actions |
| Due and audience | Fridays at 09:00 company time, internal recipients listed on the assignment |
| Acceptance | File opens, slides render, reported figures reconcile to dated sources, missing inputs are identified and the recommendation names its assumptions |
| Delivery | Save in Marco’s workspace, notify the requester and offer **Present**. Convene a meeting only when needed or explicitly scheduled. |

Work backward from delivery. Schedule preparation early enough for contributor deadlines, revision and verification. Show inferred values before saving the recurring duty once. Subsequent occurrences reuse the contract. Each gets a distinct period and work ID. A request for one deck defaults to a single assignment. Merely asking a question cannot create a recurring duty.

### Production and delivery

1. **Plan.** Resolve authorized sources, contributors and reviewers through the Directory. Pin the brief, period and input versions. Check that a tool in the Supply Corner can produce and validate the requested format. If missing, route that dependency to the responsible employee. A text outline cannot satisfy a PowerPoint request.
2. **Build.** Marco requests the source comparison from Miles. Each reported metric carries its definition, units, time window, observation time and source reference. Recompute differences from those inputs. Separate observed results, hypotheses and recommendations. Missing required data keeps the result in draft unless the contract expressly permits an incomplete section.
3. **Check.** Write an actual `.pptx` with editable headings and figures. Reopen the saved bytes with an independent reader, check slide count, embedded assets and notes, then render every slide in isolation. Reject unexpected active content, external fetches, broken references, empty slides and unreadable clipping. Verify the figures against the source table. A failed check returns the slide number and reason to Marco for bounded correction.
4. **Stage.** Save a private immutable candidate revision with file name, type, byte count, digest, author, work ID, audience, validation results and source links. Give reviewers previews from that exact revision. Requesting changes creates a linked revision with feedback. Keep rejected bytes out of final delivery.
5. **Accept and deliver.** Apply the specified checks and any required independent review. Atomically record acceptance and publish the pinned revision to its authorized audience. Expose **Open**, **Download**, **Present** and **Request changes** on the result. Older files remain tied to the meetings that used them. Routine internal delivery closes automatically on success. Only a contract that requires human judgment creates a review task in **My work**. Receiving a file, opening a preview and agreeing to a recommendation are separate events. External distribution follows the [action rules](actions.md).

The same contract supports design files, spreadsheets, code patches and other deliverables. Each format needs its own validator and acceptance criteria. A renamed extension never counts as verification.

## When employees call a meeting

Prefer a written handoff for a report, a status update or a question one employee can answer. Convene when a decision needs several roles, evidence conflicts across departments, a dependency stalls beyond its deadline or someone requests a live presentation. An authorized employee can do this without asking the human to host.

**Before inviting anyone**, record the parent objective, specific decision, organizer, decision authority, required contributors, optional observers, evidence revisions, agenda, time limit, turn limit and usage budget. Resolve names through the Directory. Check availability, data access and each participant’s permitted provider route. Merge duplicate requests for the same unresolved decision and evidence revision. Decline meetings with no actionable question unless explicitly requested as a briefing.

If required input already exists, use it asynchronously. If the decision maker is unavailable, use an authorized delegate or record a pending decision with a deadline. Optional absences never block work. A human-only design task can proceed separately from an executive meeting. No agent may invent what an absent person said.

### Target runner behavior

Apply [company policy](actions.md) before each AI turn and each handoff, including any user-selected review mode. A review wait releases the speaker’s execution slot and still counts toward the meeting deadline. Check both the speaker’s right to see evidence and the audience’s right to receive the proposed words and slides.

1. **Prepare.** Create a meeting ID, reserve a time slot and validate the agenda and allowable cost against current company limits. Check required participation for each decision. Join attendees using their employee IDs. Save their interrupted tasks at safe checkpoints. A meeting cannot open a second writer on a busy employee’s session.
2. **Discuss.** The chair chooses one question and speaker at a time. For an AI speaker the runner invokes the configured harness with the acting role and current revision, charter, permitted evidence, current slide and relevant prior turns. The response must identify a claim, challenge, question, proposal or abstention. Persist speaker ID, sequence, text, cited evidence and any structured proposal. Human turns accept only the person’s authenticated input. Skip optional silence after the allotted interval. Defer an item requiring human input if the person is unavailable. The chair cannot generate everyone’s answers. Only call a participant when their input can change the outcome.
3. **Decide.** Validate the proposed outcome against the latest evidence, role assignment and authority. Separate dissent and uncertainty from the decision. Consensus cannot raise a budget, bypass a veto or grant new rights. A decision outside the attendees’ authority becomes a request to the appropriate decision maker.
4. **Commit.** In one [company transaction](runtime.md), record the decision and rationale, dissent, referenced slides, follow-up assignments and notifications. Each assignment has one accountable employee, expected output, due time and verification rule. Use the meeting, decision and assignment IDs to suppress duplicates. Route any external effect through the action broker separately.
5. **Close.** Publish minutes linked to the work. Mark each question resolved, deferred with a named dependency, or unresolved with a specific reason. Release participants and resume eligible work. A follow-up check at the due time tests the result against the original objective.

Suggested starting limits are three active speakers, eight substantive turns and ten minutes. Stop earlier on resolution, exhausted budget, repeated arguments without new evidence or a revoked grant. Record outstanding questions and continue by written handoff. No automatic rebooking without new evidence, a scheduled review or an authorized request.

## Walk in while they are talking

| Surface | Join and observe |
|---|---|
| Office | Walk into the Conference room. Authorized visitors hear the current speaker, see the projected slide and can read synchronized captions. Press **E** at the screen to expand it. |
| Floor | Click the occupied room to open the same live presentation, attendees and transcript. Employees’ home desks show their current meeting and a link. |
| Logic | Select the meeting record to see agenda state, active speaker, slide, evidence, decision and downstream work. No avatar or navigation is required. |

Entering defaults to **Listen**. **Ask** queues a question at the next turn boundary. **Leave** returns to the prior selection without ending the meeting. The authorized chair can advance slides, invite a contributor or close the meeting. Local mute, scrolling back and reviewing an older slide affect only that viewer. **Back to live** restores the current point. **Present** also supports a one-to-one briefing with questions, without convening a committee.

The runner publishes ordered events containing meeting ID, turn, speaker, deck revision, slide, caption segment and presentation time. Join from a snapshot and consume later events once. Generate audible speech from the authorized speaker’s committed words using a permitted voice service or local speech synthesis. Keep captions available if audio fails. Suppress late audio from an earlier slide or speaker. An unattended meeting can progress through text alone. Walking into a room never launches another round of model calls.

Enforce access before sending any slide, notes, audio, captions or minutes. A closed room reveals only permitted occupancy information. Revoke live access on role change. No microphone capture by default. If the runner disconnects, freeze the last verified frame and mark it disconnected. Resume at the last committed turn after checking authority and limits. A replay is labeled **Replay** and cannot issue commands.

## All hands · Address everyone at once

The human can choose **Call all hands** from the shared hall, the Floor meeting control or **Meetings → All hands** in Logic. Keep this control available to the user after a CEO transfer. The CEO does not inherit the user’s administrative powers. Other organizers require an explicit broadcast grant. Choose **Now** or schedule a start, set a duration, preview the roster and any urgent customer deadlines, then speak, type or show an authorized deck or Library revision.

An all-hands is one broadcast with a temporary company-wide pause. It has no round-robin discussion requirement and does not need a working model provider. The ordinary meeting participant limit does not apply.

| Phase | Runner behavior | What the user sees |
|---|---|---|
| Gather | Acquire a unique company meeting ID. Snapshot active employee IDs. Close ordinary dispatch and new external submissions before interrupting workers. Persist the pause independently of manual pauses. | **Gathering** with counts for joined, finishing a safe step and unavailable. |
| Checkpoint | Save unfinished work, open decisions, waits, in-progress meetings, tool IDs and presentation cursors. Interrupt cancellable turns and fence old leases. For non-interruptible operations, record any uncertainty and reconcile. | Available staff stop work and gather around the shared hall and linked room screens. They do not have to finish walking for the broadcast to start. |
| Address | Record each authorized bulletin once with speaker, sequence, time, audience and pinned references. Fan it out locally to the employees’ contexts. | One speaker, live captions or text, the current slide and a roster. No generated audience reactions. |
| Adjourn | **End and resume** releases only this meeting’s pause. Re-evaluate work, role membership, dependencies, deadlines, budgets and permissions before dispatch. | Employees return to their desks or previous meetings. Show resumed, still waiting, paused and unresolved counts. |

**During the pause.** Keep inbound customer messages, tool receipts, timeouts, audit and reconciliation active. Hold ordinary new work, outbound sends and pending tool starts. Deadlines continue to pass. A dependency satisfied during the meeting becomes ready once. Pause other discussions at the last committed turn. Prevent a new hire or a newly connected runner from starting ordinary work during the pause. Never silently continue business behind the presentation.

**Listening costs zero model turns.** Deliver the same bulletin reference to each eligible listener. Do not prompt everyone to transcribe, summarize, acknowledge or respond. If the user chooses speech, obtain microphone permission and use a single authorized transcription stream with cost shown where applicable. Let the speaker confirm or correct the durable text. If transcription is unavailable, allow typed text or a prepared memo. Followers receive the relevant directive or source reference on their next ordinary turn. Meter any shared media processing once. Questions are opt-in and limited to the selected speakers.

**What changes after the talk.** A statement is a record of what was said. An instruction requiring operational change offers **Create assignment**, **Update schedule** or **Publish guidance** with the affected work and permissions shown. A speech cannot silently grant rights, override a veto, authorize a purchase or make a draft handbook binding. Publish a company-safe summary for absent staff. Show delivered, pending and explicitly acknowledged counts separately. Require missed mandatory guidance before affected duties continue, without a separate catch-up model turn.

**Failure and recovery.** Allow one active all-hands per company. Ordinary meetings may run concurrently in separate rooms outside the pause. Freeze the roster at gathering. Restrict each bulletin to that roster intersected with its authorized audience at publication. Recheck current access before delivery, including offline catch-up. Later hires use the current Library. Duplicate start, bulletin and end events are idempotent. A disconnected host can rejoin. Show the preselected end time and disconnected-host behavior before starting. Default to adjourn at that time unless an explicit hold or emergency stop is active. A runner restart restores the barrier before accepting work. Staff who were idle, manually paused, retired or awaiting an unresolved transaction never start merely because the meeting ended. Adjournment only returns eligible continuations to the queue. The [normal scheduler](routing.md) admits each under slot and burst limits.

[Inspect the all-hands model and checks](examples/all_hands.py) for checkpoint fencing, duplicate messages, late arrivals and safe return to work.

## Northstar while Adam is away

Miles also holds a Reporting analyst role with explicit access to campaign data. In that role he finds that two reports use different attribution periods. Marco’s draft deck highlights the mismatch. Julian, the AI CEO, joins Marco and Miles to decide whether to change campaign direction. Miles presents the definitions on a clearly labeled draft slide. Julian defers the change pending a comparable analysis, assigns Miles the corrected comparison and asks Marco to revise the affected slides.

Adam has relinquished CEO duties and works as Designer. No executive approval goes to Adam. For the optional new cover, Adam receives one **My work** item with the brief, a 1600 × 900 PNG requirement and a Thursday 14:00 deadline in company time. Everyone else continues working. If Adam submits a valid cover on time and it passes review, Marco includes that revision. On veto, a missed submission deadline or an unresolved review at its own cutoff, Marco uses the preapproved plain template. A veto prevents a repeat request. The team cannot substitute synthetic artwork for a human-only assignment.

On Friday Marco delivers the verified deck and presents it internally without waiting for Adam. If the source comparison still fails, he reports the unresolved discrepancy and keeps the affected deck in draft. The meeting can close with real work assigned and no claim that the campaign improved.
