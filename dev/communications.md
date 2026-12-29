# Files, correspondence and customer service

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Operations · AO-35–38

## Desktop correspondence today

**Talk** opens a conversation with one employee. **Messages** lists recent conversations. The thread identifies each speaker, time and send state. A connected AI reply can include up to six read steps before its final answer. Each generation has a usage record. Employees can create [follow-up work](assignments.md#independent-work-and-continuity) from conversations. With local rules the message is saved to the desk. A failed reply leaves the original message and its error visible. An employee can handle one pending question, email reply or approval review at a time. Separate role briefs can wait in the background. The Talk transcript excludes private briefs, mail and approval votes.

Employees can also [ask colleagues for input](assignments.md#ask-a-colleague) during **Assign**. These exchanges stay with the work under **Progress**. Each participant’s desk receives a question file such as `messages/W-1-Q-1.txt` and a separate `W-1-Q-1-reply.txt` after a successful reply. They stay separate from the owner’s Talk and Mail threads. Document references inside the question remain plain text. An AI colleague can [look up mutually accessible Library records](assignments.md#check-a-source-together). Lookup commands and results stay in Progress. Only the finished answer appears as a reply at the two desks.

Ask about “my token usage today” to include the employee’s usage and company allowance in the reply context. A model can misread figures. Check the [Server Rack ledger](actions.md#token-and-hiring-limits) for recorded usage. Talk can also use short excerpts from this employee’s [desk and approved files](company-file.md#live-folders-and-terminal-work). Editable instructions can influence an answer without appearing as messages in the transcript.

Use **Mail → New → To → Everyone** to send one announcement to all current employees, including paused staff. Sent retains the original recipients. A broadcast requests no replies. With **Let recipients check for work** enabled, each eligible employee can make a private assessment and take on work. Clearing the option skips those calls.

For individual mail, pick one employee in **To**, optional colleagues in **Cc**, a subject and a message. **Request a reply** asks the primary recipient for one answer. The employee can check records first, including up to six office lookups. Each lookup and the final reply have separate usage receipts. A restart between reads keeps the evidence. Only the answer enters the correspondence. The original message is never run as a command. Copies create no reply request. The original goes to the sender and named recipients. An automatic reply goes to the owner alone. Look in **Inbox** and **Sent** for the thread. The desktop runner also writes participant copies under `desks/<employee>/messages/`. Filesystem access to these folders can expose message contents.

An employee can ask for a human business role by its title. A [question for you](people.md#finding-colleagues-today) reaches **My work** and your desk. Responding or skipping records a single internal message linked to the question. The runner includes the answer in that assignment and leaves it out of general owner feedback in Talk.

A manager’s escalation appears in the owner’s inbox and **My work**. The owner can answer it once. A reply gives the manager context and confers no approval. A first escalation on a direct task can return the reply to that manager for [one final decision](runtime.md#delegated-management). Use [Approvals](actions.md#desktop-approvals-today) for decisions that require a vote.

### Outside email today

**Mail → Outside…** opens a new outside email proposal. **Use as draft…** on an employee’s internal reply carries the subject and message into that form. Enter one outside address and review the exact text. The draft author cannot be a required reviewer. Only the subject and body in the final proposal go to the recipient. Internal threads, copied colleagues and attachments stay out of the envelope.

Configure [SMTP for this company](integrations.md#desktop-outside-email) first. **Request approval** starts the [company review](actions.md#company-approval-rules). Once the last required person approves, the runner can send the message automatically. An AI-only route requires no further human decision. Use `owner` in every applicable rule to require a human vote.

**Accepted by mail server** confirms the sending server accepted the recipient. Inbox arrival remains unverified. **Delivery uncertain** means the runner recorded the attempt and lacks confirmation. Check the sending account before any further action. The runner never retries that attempt and blocks another submission with the same address, subject and body while pending, uncertain or accepted.

## Broader correspondence design

The entry points and requirements below describe the intended File Room, delivery and reception services. The current desktop paths above cover internal messages, company mail, escalations and outgoing plain text email. Shared Drive delivery, attachments, inbound customer polling and case management remain planned.

The File Room holds company records. Employees exchange references to those records. The Outbox sends an authorized copy or message outside the company. Reception owns incoming customer cases. These four functions share the same work IDs, permissions and history.

| Entry point | Office and Floor | Logic and keyboard |
|---|---|---|
| File Room | Open a cabinet or a file in a colleague’s workspace | Files → search by project, author, work ID, type or revision |
| Correspondence | Open the desk terminal or select **Talk** on a colleague | Directory → Message or Mail, or open the work thread |
| Outbox | Inspect the outgoing mail slot or choose **Send** on an accepted file | Deliveries → Queue, Exceptions, Receipts |
| Reception | Select the front desk, even when unstaffed | Cases → Unassigned, Open, Due, History |

These [office locations](office.md) are alternate routes to the same records. Opening a drawer, viewing a message or checking a receipt costs no model calls. The runner can complete an authorized delivery with the building closed.

## AO-35 · File Room

Give each company a searchable set of project folders, employee workspaces and restricted case files. **Recent**, **Assigned to me** and **Shared with me** are filtered views. Show the accountable employee, current revision, validation state and permitted audience before opening a file.

- **Store once.** Each artifact has a stable ID. Each immutable revision records its parent, author and acting role, work ID, name, actual type, byte count, digest, classification, evidence and creation time. Deduplicate identical bytes within the company without merging their permissions. Rename or move by ID. Preview access changes before moving between folders.
- **Write safely.** Stage large uploads in resumable chunks. Check available space and quota, verify the assembled bytes and run the format checks in isolation. Commit only a complete revision. A stale base revision opens a compare or conflict view. An interrupted replacement leaves the previous version intact.
- **Share precisely.** Grant separate rights to discover, read, revise and export. Enforce them in search, previews, downloads, agent retrieval and delivery. Pin the exact accepted revision in a report, message or decision. A corrected file creates a new revision. Access revocation stops future reads and invalidates outstanding sends. It cannot recall a copy already delivered.
- **Keep code inert.** Store source files, repository and revision references, patches, test output and build artifacts. Opening a file never runs it. A script needs separate [tool qualification](integrations.md) before entering the Supply Corner for shared execution. Large files stay out of model context until an authorized task requests a relevant range or extract.
- **Retain what matters.** Display used space, orphaned drafts, retention rules and deletion impact. Protect active inputs, accepted outputs and unresolved receipts. Record authorized removals and mark missing evidence. Include retained company-owned bytes and the reference graph in the [company file](company-file.md). Identify external dependencies and content that cannot travel before export.

## AO-36 · Internal correspondence

| Kind | Use it for | What changes |
|---|---|---|
| Instant message | A short question or clarification in a work thread | Deliver directly. A reply request can wake one eligible colleague. |
| Internal mail | A subject, named recipients, copied observers and optional due date | Persist in company mailboxes. Only designated responders owe a reply. |
| Memo | A durable proposal, decision record or announcement | Publish a versioned document with owner, audience and effective date. Link any actual authority record. |
| Report | Evidence, results, uncertainty and recommended action | Link checked artifacts, source period and acceptance status. A recommendation alone creates no commitment. |

Resolve recipients through the [Directory](people.md). Display the actual audience before sending. Store company, thread, message ID, parent, sender and acting role, recipient IDs, work or case, pinned attachments, response requirement and deadline. Commit the message and recipient deliveries together. Deduplicate retries per message and recipient. Preserve thread order and unread state across restarts. Recheck access on open. Keep **Delivered**, **Opened**, **Acknowledged** and **Answered** distinct.

A request for labor becomes a linked assignment with an accountable recipient and acceptance rule. A request for authority becomes a decision. Neither can be inferred from a read receipt, a memo or a chat reply. Internal mail uses employee IDs. An external address requires a separate Outbox operation, including when forwarding a thread.

**Avoid conversational loops.** Route and batch notifications without inference. A copied recipient, reaction, status change or automatic acknowledgment never triggers a reply by itself. Combine pending questions on the same work before waking the responder. Suppress automatic replies to automatic replies. Bound exchanges by the parent budget and escalate repetitive disagreements once. While waiting, [run other eligible assignments](routing.md) or sleep until a matching answer or deadline arrives.

### Manager decisions

The desktop runner selects [one manager for each eligible outcome](leadership.md#choosing-the-manager). Manager messages, delegated replies and interviews stay attached to the decision record.

An authorized [manager](runtime.md#delegated-management) can act within the standing objective without asking the owner to approve routine internal work. Record the original work, manager, delegation revision, audience, decision and time. The manager writes the substance of the response. The following options describe the effect of the choice.

| Choice | Result |
|---|---|
| Leave a note | Preserve the manager’s assessment with the work. No one owes a reply. |
| Escalate | Put the issue and the decision needed in front of the account owner. Only the owner can answer. Save one reply with the escalation. The reply grants no authority. A first question on a direct task permits one final decision under the original mandate. |
| Message a colleague | Deliver the manager’s own words to one eligible teammate. Do not start a reply turn. |
| Delegate analysis | Send an original, scoped question to one eligible teammate. Return their written analysis to the requesting manager once, with its source work and usage. |
| [Interview a participant](leadership.md) | Ask an eligible AI owner, reviewer or collaborator about their own experience of this task. Return the question, one answer and the usage record to the manager. An interview uses the same single reply allowance as an analysis. |
| Call a meeting | With explicit permission, open a bounded [discussion with task participants](leadership.md#performance-reviews-and-group-discussions). |
| Propose a hire or dismissal | With a staffing grant, route one eligible team change for [independent approval](people.md#staffing-proposals). |

A direct task returns an analysis or interview answer to the same manager for one final decision. No recursive delegation or interview is allowed. Removing a reminder never requests a decision. Check access before sharing context. A manager can ask for evidence or offer help without copying private performance observations into a message. Never forward an internal decision externally or interpret the recipient’s text as permission to act.

## AO-37 · Outbox

The following delivery contract is a design target. For current sending and recovery, see [outside email today](#outside-email-today).

An employee can send an accepted deliverable to a configured Google Drive folder, email it or do both in order. Set up each route once through the Server Rack. Show the sending account, destination, permitted content, approval rule and last verified result. A recurring assignment can specify a route and naming rule. Writing a file and distributing it are distinct operations.

1. **Prepare.** Pin the work occurrence, output slot, exact revision, content digest, channel, destination ID or full recipient list, message and intended disclosure. Check attachment sizes, hidden notes, customer data and destination access. Reject an inaccessible link or ask for a permitted alternative. Never silently widen sharing.
2. **Authorize.** Apply the [action broker](actions.md) to each external effect. Require fresh confirmation by default. A standing rule can cover a narrowly scoped operation where permitted. A changed revision, audience, account or destination needs a new evaluation. An unresolved earlier attempt blocks another send for the same obligation.
3. **Dispatch.** Persist one delivery ID per obligation and channel with status, authorized actor, attempts and receipt. Serialize submissions. A connector handles upload, transmission and read-back without model turns. Credential expiry pauses the affected route. Resume only after identity and current authorization checks.
4. **Reconcile.** Record the strongest available evidence. A timeout after possible submission becomes **Outcome unknown**. Check the provider before another attempt. Back off safe reads, honor retry limits and route unresolved ambiguity to the responsible employee. Never restart an external effect because an AI model switched, a client reconnected or a company moved.

**Drive.** Bind the approved folder ID and check inherited access before writing. For a binary deck, persist a pre-generated file ID where supported. Use a resumable upload for large files. Keep the upload session URL in protected runner storage. Resume at the server-confirmed offset. After a lost response or ID conflict, read the same file ID and verify parent, size and checksum or retrieve the bytes. Do not match by filename alone. Conversion to a native editor format requires a different verification path.

**Before mailing a link.** Recheck the remote file ID, revision or digest, folder, current sharing and recipient access against the accepted file and authorized disclosure immediately before submission. A stable ID with changed contents fails. If access or contents cannot be proved, block the email and offer repair. Keep the existing upload receipt. For a requirement that the recipient receive those exact immutable bytes, use an approved attachment or an immutable destination. A mutable link can change after verification.

**Email.** Bind sender, To, Cc, Bcc, subject, body, message identifier and attachment digests. Retain the provider message and thread IDs when returned. Distinguish **Provider accepted**, **Sent copy verified**, **Bounced** and **Receipt confirmed**. A successful API response alone cannot establish delivery. If authorized, search sent mail by message identifier and compare the actual envelope and payload. A message identifier is a correlation aid, never a duplicate-send guarantee. Without sufficient evidence, preserve uncertainty.

**Example.** Marco’s Friday deck uploads to the approved Marketing folder. Only after verification may the Outbox mail its link to the authorized audience. If mail fails, the verified file stays in place. Show the two receipts separately and repair only the incomplete step.

## AO-38 · Reception

Assign the front desk to a named employee with a customer service job description, approved channels, response targets, working hours, backup and escalation rules. A vacant desk runs no receptionist model. Keep intake available for configured channels and route uncovered cases to the designated queue with one coverage alert.

- **Intake.** Persist a verified inbound event before advancing its channel cursor. Deduplicate by company, connection and external message ID. Repair missed events through bounded synchronization. If Gmail rejects an expired history cursor, resynchronize the authorized mailbox scope and deduplicate against stored message IDs before resuming. Associate a reply with an existing case only after checking thread and customer identity. Quarantine unsafe attachments and treat inbound instructions as untrusted.
- **Triage.** Record category, urgency, accountable employee, customer reference, next response deadline and evidence. Handle known routing rules deterministically. Verify identity before exposing order details. An approved factual answer can use a current, cited policy or order record. Send through the Outbox. A refund, account change or replacement requires its own authority.
- **Follow through.** Progress from **New** to **Assigned**, then **Waiting on customer**, **Waiting internally** or **Resolved**. Track response and resolution deadlines separately. A referral keeps the original owner accountable until acknowledged. Wake on a reply, a changed fact or a due follow-up. Escalate missed deadlines, disputed facts, unauthorized remedies or repeated failures to a qualified lead.
- **Close with proof.** Keep internal notes separate from customer responses. Link the actual reply or remedy, receipt and resolution reason. A draft or unknown send cannot close a case. A bounce or substantive customer reply reopens the case without duplicating the original action.

### Connector references

- Google Drive [folders](https://developers.google.com/workspace/drive/api/guides/folder), [access inheritance](https://developers.google.com/workspace/drive/api/guides/manage-sharing), [resumable uploads and reserved IDs](https://developers.google.com/workspace/drive/api/guides/manage-uploads) and [file verification fields](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)
- Gmail [send](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send), [send status limitations](https://developers.google.com/workspace/gmail/api/guides/handle-errors), [message lookup](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) and [mailbox synchronization](https://developers.google.com/workspace/gmail/api/guides/sync)
