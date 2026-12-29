# Deliverables and live meetings

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Collaboration · AO-26–28, AO-42–43

## Desktop meetings today

In a working desktop company, use **Meetings** in the Directory. From **Office**, press **Escape** and choose **Meetings**, or interact with a conference table. Opening the panel, joining the room and reading a transcript cost no model turns.

1. Choose an AI **Chair** and invite at least one other AI employee. For individual feedback, invite just that person. **Select all** adds every eligible guest. The largest office fits the human owner, a chair and 63 guests.
2. Write an **Agenda** of up to 1,200 characters. Optionally link a completed or blocked **Related assignment**. Linking a completed direct task shares the beginning of its result. Check that everyone invited may see the agenda and the shared outcome.
3. Set **Turn limit** between 3 and 64. The default is 8. Choose **Start meeting**. The chair opens, passes the floor to a guest and writes the closing minutes when the discussion ends.

Only active employees with connected models who are free of other open meetings can be invited. Employees may use different providers. Check the recipients and model routes before sharing sensitive information. **All hands** is a separate text broadcast available even in the example and browser-only edition.

### Join and speak

Starting a meeting in **Office** walks the owner to the room. For a meeting already under way, choose **Join meeting** in the room or **Join at Conference N** or the other location shown in **Meetings**. When several meetings are open, the live meeting count opens the list. A short meeting stays accessible through **View meeting** for up to 20 seconds after it ends. From **Floor**, the same action frames the room overhead. From **Logic**, it opens Office. The transcript and message field also work directly in the panel.

The chair and guests leave their desks and take places around the table. Up to five AI employees fit beside the owner’s place. Simultaneous meetings use **Conference N** and **Conference S** as available. Larger groups and overflow gather in the open hall facing **Lobby**. People who were not invited keep their desks. Shared space grants no access to another group’s conversation.

The room caption shows the agenda and then the most recent contribution by time. Open it to read **Transcript**. Write a **Meeting message** and choose **Send** to address the whole meeting as yourself. A meeting accepts up to 64 owner remarks of 1,200 characters each. These remarks use no AI turns. The next eligible speaker receives the remark. A speaker already answering keeps the prompt they received, so the transcript places the new remark after that turn. A remark sent while the chair is closing stays on record without reopening the meeting.

**Hide conversation** dismisses the caption. **Stop walking** cancels the owner’s route. Neither ends the discussion. Use **End meeting** to stop it early. After a normal close, attendees briefly stay together so a short meeting is visible before they return to their desks. The runner never waits for travel or a viewer.

### Speakers and limits

The chair can present evidence, ask a question or frame a decision. Each speaker chooses who speaks next from the eligible invitees. Employees can return to a previous speaker, disagree, say they have no input or listen throughout. The model returns its contribution and the next speaker’s ID. The prompt leaves wording and length up to the speaker within the turn budget. Only the chair can close. The [runner](../src/core/meetings.ts) restricts handoffs to leave room for minutes and can stop a meeting if a response names an invalid next speaker. The turn limit covers the opening, discussion and closing together. A large roster does not require a turn from every guest.

| Turn limit | Example use | Deadline from creation |
|---|---|---|
| 3 | One question, one guest reply and minutes | 16 minutes |
| 8 | Default discussion, including manager invitations | 26 minutes |
| 64 | Maximum allowed exchange | 138 minutes |

The deadline includes ten minutes plus two minutes per possible turn, including waits. Each speaker has up to 90 seconds, an 8,192-token context, 512 output tokens and a 2,000-character contribution limit. The runner reserves 8,704 business tokens for each admitted turn and reconciles reported usage. Assignments and urgent questions can run first. A meeting can run out of time or budget before the chair closes. Older records without a turn limit keep their original roster order and do not accept owner remarks.

Meeting limits count speech, including minutes. After the meeting, each participant, including anyone who only listened, can privately review a short excerpt and decide whether to take on work. These assessments and any resulting tasks are separate metered turns.

Local Ollama assessments allow up to 180 seconds for a CPU to process the discussion. The model returns a structured choice to pass or propose one task for itself. The usual task checks still apply. Signed-in CLI and API assessments retain the 90-second limit. The extra time leaves the token budget unchanged. A timed-out assessment does not reopen the discussion or silently run a second time.

The [live trial](../scripts/live-meetings.mjs) checks the audience, token counts, response evidence, owner interjection and restart. It compares each local model decision with the actual assignment and its saved brief, and checks that a pass created no work.

### Audience and record

The shared record includes the agenda, invited roster and prior remarks. A linked assignment adds its ID, status and assignee. What else the speakers receive depends on the work.

- **Direct tasks.** When the owner links a completed task in the invitation, each speaker can see up to the first 240 characters of `result.md` and the requester’s ID. Leave the link empty to discuss the agenda alone. A manager’s permission to call a meeting allows sharing the task’s status and participant IDs. It does not authorize sharing the result. The task title stays private because it can contain the first line of the request.
- **Reviewed work.** Speakers receive the title, reviewer’s ID, any fixed validation message about a missing or invalid count, and up to 240 characters from an available review.

The runner rechecks the outcome before each turn. For a direct result it checks the invitation against the recorded audience, agenda and file version, including when loading a backup. Linking work grants no access to the original brief, tool observations, source files, drafts, private reports or raw error details. Each speaker uses their own profile, applicable [desk instructions](company-file.md#instructions-for-the-next-model-turn), including `prompts/meeting.md`, and any permitted references in those instructions. Review the shared text first because a result or a speaker’s remarks may repeat sensitive information.

When space is tight the runner shortens remarks. It can retain just excerpts of the opening, the latest owner comment and the four most recent remarks, and tells the speaker how many remarks it omitted. A long agenda or local instructions can still leave too little room. Read the attributed transcript before relying on **Draft minutes · AI**. A proposal in the discussion creates no assignment, approval or external message.

### Giving managers permission to meet

When creating a company from a template, enabling team leads to review and delegate work also enables meetings with task participants. Clear **Allow team leads to call meetings** to opt out. For a new objective in **Management**, **Allow meetings with task participants** starts checked. Existing companies keep their saved settings.

Open **Management** and check **Meetings on** or **Meetings off** beside the objective. The nearest supervisor’s active Team objective takes priority over the Company objective. Expand the objective and select **Change meeting permission**. Applying the change replaces that objective and ends its open reviews, pending staffing approvals and manager-led meetings. Wait for them to finish if you want to keep them.

A new completed or blocked assignment can trigger a manager review. The manager can choose to invite an eligible participant or the eligible task team and chair a meeting about that outcome. Ordinary chat and assignment replies cannot start meetings directly. Earlier outcomes stay closed when a permission changes. A meeting can use eight additional speaker turns. **Manager request** links back to Management. See [performance reviews and group discussions](leadership.md#performance-reviews-and-group-discussions).

### Transcript and minutes

**Past meetings** keeps the transcript and any minutes. The owner can read all company meetings. On completion the desktop writes the record, including owner remarks, to each invited participant’s desk under a name such as `messages/R-1.txt`. The guest’s written performance report includes completed one-on-ones with dated contributions from the chair, guest and owner. It marks only the chair’s closing line as draft minutes. Group meetings stay out of employee reports. An early stop, failed call, change of access or restart during a call can leave a partial transcript. Late usage can settle without adding a line. A restart between turns can continue eligible work within the original deadline. A read-only backup permits no further turns.

**All hands** lets the owner post one text address without generating replies. It pauses ordinary work and ends open discussions. **Adjourn** allows eligible work to resume. It does not reopen those discussions.

### Checking the current behavior

Run [the room check](../scripts/meeting-room.mjs) with `node scripts/meeting-room.mjs` after building. It uses an isolated desktop runner, a disposable company and three synthetic replies to check auto-join, Escape, the rendered attendees, compact and full layouts, the owner’s message and returns to desks. [Travel tests](../tests/meetingTravel.test.ts) cover all office sizes, concurrent rooms, reduced motion and early cancellation. The [desktop meeting checks](archive/acceptance-1.3.md#desktop-meeting-checks-for-t34-and-t35) cover separate live model trials. A successful visual check says nothing about the quality of a model’s advice.

## Broader delivery and attendance goals

The remaining sections describe target workflows. Editable slide decks, live audio and synchronized speech captions, automatic follow-up assignments, scheduled broadcasts and a return to interrupted meetings still require separate qualification.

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
