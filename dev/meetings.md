# Deliverables and live meetings

[Specification](README.md) / Collaboration · AO-26–28

A department can finish a report, present it to another department and act on the decision while the human is away. Opening the Conference room lets the human join real work in progress. A meeting earns its cost by resolving a question, assigning work or exposing a specific missing input.

## Ask for a result

At Mara’s desk, choose **Assign** and enter “Bring me a PowerPoint on marketing progress every Friday. Show what changed, explain the largest gap and recommend what to do next.” The same form opens from Floor and Logic.

| Field | Weekly marketing review |
|---|---|
| Accountable employee | Mara, CMO |
| Deliverable | Editable `Weekly-marketing-review.pptx`, speaker notes, slide previews and linked source evidence |
| Coverage | Previous complete week in company time, comparison week, target, actual, gaps and proposed next actions |
| Due and audience | Fridays at 09:00 company time, internal recipients listed on the assignment |
| Acceptance | File opens, slides render, reported figures reconcile to dated sources, missing inputs are identified and the recommendation names its assumptions |
| Delivery | Save in Mara’s workspace, notify the requester and offer **Present**. Convene a meeting only when needed or explicitly scheduled. |

Work backward from delivery. Schedule preparation early enough for contributor deadlines, revision and verification. Show inferred values before saving the recurring duty once. Subsequent occurrences reuse the contract. Each gets a distinct period and work ID. A request for one deck defaults to a single assignment. Merely asking a question cannot create a recurring duty.

### Production and delivery

1. **Plan.** Resolve authorized sources, contributors and reviewers through the Directory. Pin the brief, period and input versions. Check that a tool in the Supply Closet can produce and validate the requested format. If missing, route that dependency to the responsible employee. A text outline cannot satisfy a PowerPoint request.
2. **Build.** Mara requests the source comparison from Mina. Each reported metric carries its definition, units, time window, observation time and source reference. Recompute differences from those inputs. Separate observed results, hypotheses and recommendations. Missing required data keeps the result in draft unless the contract expressly permits an incomplete section.
3. **Check.** Write an actual `.pptx` with editable headings and figures. Reopen the saved bytes with an independent reader, check slide count, embedded assets and notes, then render every slide in isolation. Reject unexpected active content, external fetches, broken references, empty slides and unreadable clipping. Verify the figures against the source table. A failed check returns the slide number and reason to Mara for bounded correction.
4. **Deliver.** Publish one immutable revision with file name, type, byte count, digest, author, work ID, audience, validation results and source links. Generate previews from that exact revision. Expose **Open**, **Download**, **Present** and **Request changes** on the result. Requesting changes creates a linked revision with feedback. Older files remain tied to the meetings that used them.
5. **Accept.** Apply the specified checks and any required independent reviewer. Routine internal delivery closes automatically on success. Only a contract that requires human judgment creates a review task in **My work**. Receiving a file, opening a preview and agreeing to a recommendation are separate events. External distribution follows the [action rules](actions.md).

The same contract supports design files, spreadsheets, code patches and other deliverables. Each format needs its own validator and acceptance criteria. A renamed extension never counts as verification.

## When employees call a meeting

Prefer a written handoff for a report, a status update or a question one employee can answer. Convene when a decision needs several roles, evidence conflicts across departments, a dependency stalls beyond its deadline or someone requests a live presentation. An authorized employee can do this without asking the human to host.

**Before inviting anyone**, record the parent objective, specific decision, organizer, decision authority, required contributors, optional observers, evidence revisions, agenda, time limit, turn limit and usage budget. Resolve names through the Directory. Check availability, data access and each participant’s permitted provider route. Merge duplicate requests for the same unresolved decision and evidence revision. Decline meetings with no actionable question unless explicitly requested as a briefing.

If required input already exists, use it asynchronously. If the decision maker is unavailable, use an authorized delegate or record a pending decision with a deadline. Optional absences never block work. A human-only design task can proceed separately from an executive meeting. No agent may invent what an absent person said.

### What the runner executes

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

## Northstar while Alex is away

Mina also holds a Reporting analyst role with explicit access to campaign data. In that role she finds that two reports use different attribution periods. Mara’s draft deck highlights the mismatch. Jules, the AI CEO, joins Mara and Mina to decide whether to change campaign direction. Mina presents the definitions on a clearly labeled draft slide. Jules defers the change pending a comparable analysis, assigns Mina the corrected comparison and asks Mara to revise the affected slides.

Alex has relinquished CEO duties and works as Designer. No executive approval goes to Alex. For the optional new cover, Alex receives one **My work** item with the brief, a 1600 × 900 PNG requirement and a Thursday 14:00 deadline in company time. Everyone else continues working. If Alex submits a valid cover on time and it passes review, Mara includes that revision. On veto, a missed submission deadline or an unresolved review at its own cutoff, Mara uses the preapproved plain template. A veto prevents a repeat request. The team cannot substitute synthetic artwork for a human-only assignment.

On Friday Mara delivers the verified deck and presents it internally without waiting for Alex. If the source comparison still fails, she reports the unresolved discrepancy and keeps the affected deck in draft. The meeting can close with real work assigned and no claim that the campaign improved.
