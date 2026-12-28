# Company continuity and the single-file transfer

[Specification](README.md) / Persistence · AO-02, AO-09, AO-13–16, AO-19–28, AO-30–43

**Desktop transfer today.** Use **File → Save company** to create a passphrase-protected `.office.zip`. Open the intact file on the other computer through **File → Open ZIP or backup…**. Keep the original safe until the paused copy is verified. The fully coordinated move and backup rotation described below remain release targets.

## Everyday continuity

- Persist each accepted command before showing success. Store assets and evidence by content digest. Write and verify a new blob before committing references to it. Keep the last valid state through process crashes, disk exhaustion and interrupted upgrades. Never imply a lost write succeeded.
- **Close window** keeps work running when background execution is enabled. With background execution off, closing the last client on the local desktop follows the quit procedure. **Quit runner** pauses dispatch, checkpoints workers and lists affected schedules. Show a tray or menu-bar indicator for active companies. Make auto-start opt-in. An asleep or powered-off local machine cannot execute jobs. A separately designated always-on runner can.
- At start, acquire the writer lock, validate storage and schema, recover committed events, expire stale leases, reconcile uncertain actions and display missed duties. Restore unsent drafts locally, mark them as drafts and never auto-submit them. Show the source of each recovery decision.
- Isolate companies by store, artifact root, credentials namespace, provider workspace, tool grants, queues, search index, audit stream and cache. Never rely only on a UI filter. A shared provider profile can impose shared rate limits without sharing messages. Switching companies cancels the prior view subscription and rejects late frames. Use per-company backups and retention settings.
- Maintain automatic, encrypted, rotating local snapshots with age, size and **Test restore**. Show the last known good backup and unavailable evidence. A same-disk backup does not cover device loss. Offer a user-chosen second destination. Never start another live runner for a restore test.

## Reusable company templates

**File → Save as template** exports a versioned UTF-8 JSON file ending in `.office-template.json`. **New company → Load…** checks the file before changing the draft. Limit v1 to 24 MB and 64 AI employees plus the new owner. Review free text and embedded models before sharing. The file is unencrypted. Reject unknown fields, suspicious credentials or local paths, invalid or duplicate desks and external character references. Validate each distinct custom GLB in the character worker before accepting it.

Include the company name, purpose, zone, capacity and active AI employees with their job descriptions, roles, personalities, shirts, optional characters and desk preferences. A model name is only a hint. The owner starts as CEO with no physical desk. On load, release an old human station only after checking its identity and uniqueness. Preserve the employee ID, files and previous journal. Retain other roles for an outgoing AI CEO or use Advisor when no other role remains. Reassign displaced seats on a smaller plan and prevent an undersized office. Reconfirm the model locally before any generation. Do not copy identities, permissions, work, conversation history, AI role drafts, workflows, connections or workspace contents.

Three optional v1 fields support [business templates](../templates/README.md). Old templates leave them out.

- Employee `reportsTo` references a station in the same roster. Omit it for the owner. O01 refers to a real supervisor if assigned. In older templates with that office vacant, O01 still denotes the owner. Reject unresolved and cyclic links. Resolve the roster before reseating. Convert links into employee IDs on creation and back to the current roster's desk codes for export. Removing a supervisor during setup moves direct reports to that person's supervisor.
- Employee `objective` holds a suggested team brief of up to 600 characters. Retain suggestions separately from live policies. With a connected model the owner can enable the team leads during setup or accept or edit an individual suggestion in Management. Never import a live grant.
- Company `handbook` maps up to 16 distinct, simple Markdown filenames to nonempty text of up to 4,000 UTF-8 bytes per sheet. Reject nested paths, ambiguous case, private content and unsafe filenames. On desktop write the original sheets into `library/templates/` at new company creation only. Preserve edits and deletions on restart. Use the original sheets on template export. The encrypted company ZIP carries the current working files. Bundled sheets fit the 1,800-byte reference limit so employees can request a single sheet in a writing brief.

## Local desk files

The desktop runner keeps a private directory for each live company under `AO_HOME/companies/`. See [launcher locations](../docs/launch.md#what-runs). The local database binds the company ID to a numbered folder such as `company-001`. Its `.company-id` must match on every access. Do not use display names, seat numbers, imported snapshots or browser-supplied paths to choose a directory. A missing or mismatched identity blocks access to that folder. The example, web edition and review copies have no disk workspace.

For identical labels in the company switcher, prefix the display name with the assigned folder number. Use a unique company ID prefix for entries without a folder. Resolve all requests by the full company ID. Only the latest selection may replace the visible company, even when an earlier request finishes late.

Each employee, including the owner, has a stable directory such as `desks/E-101/`. A transfer, rename or retirement keeps its history. The authenticated workspace request accepts only the company ID. Return the verified company directory and any recovery advice. The employee’s [Workspace](experience.md) appends the employee ID under `desks/` using the host separator. Never accept a path from a model, grant arbitrary file browsing or provide shell access.

### Instructions for the next model turn

Read four regular UTF-8 Markdown files for the active AI employee and activity. Read them again on the next applicable turn. A text-editor save requires no restart and starts no work.

| File relative to the numbered folder | Purpose |
|---|---|
| `prompts/company.md` | Company-wide instructions |
| One file in `prompts/` | `profile.md` for a new role brief, `inventory.md` for inventory, `writing.md` for drafts and reviews, `talk.md` for questions, `manager.md` for decisions, `interview.md` for answers, `analysis.md` for delegated analysis or `meeting.md` for meeting contributions |
| `desks/E-101/job.md` | Additional job instructions for this employee. The live profile remains in **Manage**. |
| `desks/E-101/context.md` | This employee’s background and preferences |

An accepted [initial role brief](people.md#starting-a-role) seeds `desks/E-101/role.md` in the corresponding employee folder. Preserve the original reply as correspondence. Read this optional background after resolving all owner references. Never expand references, approve actions or invoke a tool from a brief. Omit an empty, missing, invalid or oversized copy, or a brief that would crowd out the current task. The optional limit is 2,048 UTF-8 bytes. A missing file can be rebuilt from the original reply at restart. An intentionally empty one stays empty.

Seed `prompts/manager.md` and `prompts/analysis.md` with the [sustainability guidance](leadership.md#sustainability-in-everyday-decisions). On upgrade, an untouched old placeholder receives the default at read time. Keep the actual file intact. Edited files and blank files take precedence. Drop the unchanged default if necessary to fit the owner's instructions within the local notes limit. Preserve the context digest and use the remaining space for work excerpts.

When a meeting finishes, write a transcript including minutes to `messages/R-<number>.txt` in each attendee's desk. Keep it out of other desks. A transcript is a local reference copy, never automatic prompt input. The owner can inspect all meetings. Desk folders share the owner's OS account.

Ignore template comments. Bound the context by activity and remaining model space, shortening optional instructions at UTF-8 boundaries. A short local Talk turn uses a 2,048-token window and up to 800 bytes of instructions. Skip optional documents above 128 KiB. Retain the latest question in full. Explicit references must resolve safely. Never follow links or search unrelated folders. Desk text cannot expand authority, budgets or checked results. See [desk instructions](../docs/launch.md).

### Home and deletion

Home reads the company list without registering an office visit. **Activate** enables background work and resumes the company in one recorded action. **Activate all** uses the visible IDs and revisions of working companies only. It reports failures by name. Confirm the resulting state per company. **Stop all** replaces it while background work is enabled and running, or when a stop needs retrying. The red title-bar **×** on desktop asks to quit the runner. Delete requires the selected revision, stops the company and refuses to remove an active worker, publishing session or mismatched workspace. Desktop moves the SQLite file and its numbered folder to `.deleted-<identifier>-company-NNN/` under the companies directory. The runner reserves retired identities and folder numbers on restart. Deleted data remains on disk. The supported portable recovery path is a previously saved ZIP. Browser deletion clears the IndexedDB records, documents and receipts and retains a marker against stale recreation.

## Copies and recovery

Commit the business record before writing local copies. Place authored work under the author’s `files/`, for example `F-2-stock.csv`. Place correspondence in the participating desks’ `messages/`, keyed by message or decision ID. Keep private performance observations and raw model responses out of these copies. The owner can [download the employee’s report](performance.md#task-mood-and-follow-up) separately.

Create missing files once and preserve later edits. Changing a copy never rewrites verified evidence, sends a message or adds instructions. On restart rebuild missing templates and copies from the database without repeating a model call. Surface incomplete writes and recovery guidance independently of the company’s committed record.

**Save company** creates an ordinary ZIP containing public reading instructions and an encrypted payload under 30 MB. The payload includes company records and supported editable files. Eligible text has a combined 2 MiB and 512-file limit. Company and activity prompts plus desk `job.md` and `context.md` are limited to 6,144 bytes each. Desk `role.md` is limited to 2,048 bytes. Supported personal notes under `desks/<id>/files/` and `library/` use `.txt`, `.md` or `.csv`, up to 128 KiB each. Keep a separate backup of working trees, tools, edited projections, links, binaries and anything outside the allowlist. See [portable limits](../src/core/portable.ts).

Restoring a live ZIP creates a separate company and folder. Accounts are disconnected, background execution is off, pending requests are canceled and the destination starts paused with fresh owner-review rules and no manager staffing grants. Ranks and reporting links are retained. Per-desk and rank tool grants stay on the original computer. Check external effects and stop the old instance before resuming the new one. Examples and legacy `.office` files open read-only. The remaining transfer requirements below describe the release target.

## Three distinct operations

| Choice | Source | Destination |
|---|---|---|
| **Back up** | Remains active. Capture a consistent point in time. | Opens in review mode. Older state cannot silently overwrite newer state or reactivate spending. |
| **Move** | Stop dispatch, checkpoint, drain or mark unknown effects, disable unattended activation and record a handoff. Leave a read-only recovery copy. | Restore the same company ID and history. Rebind and prove execution authority before activating. |
| **Make a new company from this one** | Unchanged. | Assign a new company ID and new operational IDs. Copy selected role templates, workflows, layouts and allowed assets. Omit live work, personal data, sessions, spending history, secrets, decisions and active schedules. |

The standard move includes the entire retained business record and all owned dependencies needed to inspect it. A template is intentionally a different operation.

## File contract

Use a documented versioned container with authenticated encryption from a maintained library and a portable passphrase or recovery key. Use the library’s supported password-hardening and randomness facilities. A device key alone cannot unlock a portable file. Ask the owner to confirm the unlock method and explain that a forgotten passphrase without a recovery mechanism prevents restore. Do not store the secret in the file. The owner transfers one file and remembers the unlock secret.

| Section | Contents |
|---|---|
| Envelope and encrypted manifest | Format and schema versions, minimum reader, archive and company IDs, export kind, source generation, snapshot sequence and time, object counts, sizes, content digests, dependencies and exclusions. Authenticate the manifest and contents. |
| Company snapshot | Objectives, named human and AI employees, role history and current CEO, Directory coverage and intake rules, charters and prompt revisions, execution profiles without secrets, manager links, approved review and autonomy policies, graph versions and drafts, schedules with zone and consumed occurrences, workspace aliases, office layout, view preferences and selection. |
| Work and memory | Assignments and My work status, submissions, vetoes, deadlines, fallback routes, checkpoints, conversations, handoffs, observations, corrections, decisions and continuation summaries. Include pending drafts with their original status. |
| Collaboration | Meeting agenda, authorized turns, pinned deck revision, slide position, minutes, follow-up IDs, tool registry and pinned versions. Never transfer a live speaker, camera, tool or input lease. |
| Operations | Seat plan and reservations, Directory IDs, Library editions and assigned guidance, poster and board references, notice expiry, mailboxes and response states, case ownership, deadlines, active all-hands barrier, delivered bulletins and interrupted work. |
| Continuity | Provider incidents and cooldowns, usage reservations, pacing state, meter records, creative policy, consumed opportunities, active time and unresolved creative charges, review history, pending output slots, Drive file IDs, mail correlation keys and delivery receipts. Preserve decisions and commitments even when native sessions cannot transfer. |
| Authority history | Approval and denial records, action IDs, business keys, dispatch history, holds, commitments, settlements, external references and deduplication state. Retain proof of past authority. Invalidate all old execution rights, including authority bound to a reservation. Retain consumed decisions as history. |
| Artifacts | Submitted files, accepted decks, slide previews, retained reports, restricted receipts, redacted screenshots, approved work products, pending patches, imported character models, textures and sprites that the owner can transfer. Deduplicate content. Include provenance and unresolved dependency markers. |
| Reconnection map | Server Rack aliases and non-secret connection IDs, model, adapter and runner requirements, approved tool manifest digests, intended merchant and environment, expected scopes and repository identities with revisions. References are descriptive and confer no access. |

**Excluded.** Passwords, provider tokens, cookies, browser profiles, SSH keys, live session credentials, resumable upload URLs, native provider databases, executable plugins, running processes, machine paths, the application, full source checkouts, VM images and model weights. Do not export an entire home directory to recover context. Scan intended exports for embedded credentials, including logs and attachments. Block suspect files pending redaction or removal. Show exact omissions and consequences before export. If required business material is missing, require repair or explicitly label the backup incomplete. A normal complete move cannot silently omit it.

For custom tools, retain the manifest, version, tests and permitted source as inert evidence. Importing a company must never execute or automatically trust a package. Restore the authorized distribution or rebuild from inspected source, then requalify before use. Report unavailable versions instead of silently choosing the newest release. A personal draft still staged on one client needs explicit inclusion or a visible omission warning.

For coding employees, capture permitted uncommitted changes as patches and required new work products with a base revision. Show conflicts or missing private repositories after import. Reattach a matching checkout or fetch it through the owner’s authorized connection before continuing. A company is inspectable offline even when a task cannot yet execute.

## Making the file

1. Show export type, roster and record counts, sensitive contents, unavailable files, approximate size, destination capacity, reconnections and in-flight work. For a move, block new execution first and obtain a durable handoff state. Ask the operator to resolve or explicitly carry uncertain effects as holds.
2. Snapshot the database and associated immutable artifacts at one sequence. Pin referenced blobs until verification completes. A live backup must include committed transactions still in a write-ahead log. Use a supported [SQLite backup mechanism](https://www.sqlite.org/backup.html) or equivalent consistent snapshot.
3. Stream a temporary encrypted file. Reopen, authenticate and validate manifest, sizes, counts, references and digests. Publish by atomic replacement only after verification. A cancelled or failed export leaves the previous file intact and reports whether the source remains paused.
4. Display **Backup verified** or **Ready to move**, the capture time, snapshot sequence and the receiving steps. Never delete the source as a side effect of export.

## Opening and activating

**Desktop calendar tasks.** A working ZIP copy preserves [schedules](assignments.md#repeat-a-task) and their assignment history. Stop the original before moving work. The copy starts stopped with disconnected models and all schedules paused. Reconnecting and activating the company leaves each schedule paused until you choose **Resume** or **Save and resume**. Review any previously queued scheduled task and retry it explicitly if still needed. A pending question to you stays in **My work** until you act on it. These controls do not stop the original machine.

1. **Inspect safely.** Treat the file as untrusted. Authenticate before interpreting records. Enforce supported versions, entry and expanded-size bounds, path confinement and unique names. Reject links, traversal, duplicate IDs, dangling mandatory references and invalid graphs. Never load startup hooks, provider configuration, scripts or unreviewed plugins. See [OWASP file processing guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).
2. **Stage a separate copy.** Run versioned migrations in temporary storage, rebuild derived indexes and validate all counts, ledger totals, consumed occurrences and reachable records. For a newer unsupported format show the required app version. Corruption, a wrong key or a migration failure cannot modify an existing company.
3. **Preview differences.** Show company identity, export time, current and imported sequence, missing assets, open decisions, unknown actions and required reconnections. Duplicate company IDs offer **Inspect**, **Restore with backup** or **Make new from template**. Never merge two histories implicitly. Preserve the original file and snapshot the destination before replacement.
4. **Open paused.** All three views can inspect the same restored records. Show **Reconnect once** for each missing profile or integration. Verify provider account, shop identity, scopes and workspace revision. Recreate sessions from the recorded checkpoint where native resume is unavailable. Bind the authenticated account to its existing human employee ID. Preserve the actual CEO assignment, even when it belongs to an AI. Rebuild My work from assignment IDs. Resume interrupted meetings only after checking current participants, authority and time limits. Keep vetoes, accepted submissions and committed follow-ups effective. Rebuild the Library and mail indexes under current access rights. Restore the all-hands pause before scheduling. Validate the saved 16-, 32- or 64-position plan and seat assignments. Never silently resize an imported company. For a legacy file with no plan, show a migration preview of eligible sizes and require a choice before activation. Never infer a fresh daily allowance, creative budget, mailbox or delivery obligation from a machine change. Review imported prompts, capabilities, schedules and payment settings before trusting them.
5. **Establish one live writer.** A move ends the old runner’s authority. With a shared controller, atomically advance a generation and reject stale generations at the dispatch boundary. For a standalone move require the old runner to be deactivated and old live credentials revoked or rotated where they could still act. Confirm the new machine holds the sole active grants. If this cannot be established, retain inspection and planning only. Copying a file cannot remotely disable another disconnected machine.
6. **Reconcile before resume.** Look up external activity since the snapshot, including pending orders, recent sends, deployments and unsettled charges. Preserve holds and block affected operations until outcomes are known. An older backup needs an explicit review of the missing interval. No old authorization can dispatch after activation. Recheck funding scopes and unconfirmed charges. Match pending Drive uploads and emails against their original external IDs before any retransmission. Re-establish inbox cursors without redelivering past mail. Preview missed triggers and require **Activate company** with the selected schedules and limits.
7. **Verify the move.** Report matching employee, role, task, submission, meeting, policy, graph, evidence and ledger counts, explain any migration differences and run a no-effect connection check. The original recovery copy stays read-only. To roll back after activation, stop the new runner and perform a new handoff with the latest state.

### Action recovery by last recorded phase

| Saved phase | Deactivated source with a final checkpoint | Earlier snapshot, source could have continued |
|---|---|---|
| Proposed or authorized | Retain history. Re-evaluate under the new generation before reserving. | Check for later dispatches for that business need and any new obligations in the missing interval. |
| Reserved | After fencing the source, prove no submission occurred, void the dispatch and release that unsent hold. Require a fresh decision. | Keep the hold. A reservation may have crossed the boundary after export. Reconcile before deciding whether it can be released. |
| Submitted or unknown | Preserve the ID and hold. Reconcile by authoritative evidence. | Same, plus reconstruct later adjustments and other missing actions. |
| Verified or settled | Carry commitments and settlements forward once. | Reconcile later changes without rebooking the original charge. |

When the missing interval cannot be reconstructed, keep the affected connections and resources blocked. A restored file alone cannot establish absence of a dispatch.

### Recovery criteria

A fresh computer with no developer tools must be able to open the Northstar example file offline, locate Miles at B4, inspect `stock.csv`, explain the shortage and see any outstanding hold. Reconnecting a different store must fail the identity check. A lost native thread may change the session ID. It cannot change the employee, create a second work item or erase a supplier obligation.

### Live folders and terminal work

In a working desktop library, create the optional `templates/`, `branding/`, `policies/` and `reference/` directories at setup or upgrade. Preserve existing names and contents. Skip collisions, links and checked-out repository roots. Users can create additional directories without registration. **Library** shows visible files and folders dynamically. Use a folder name to open the OS file manager or the adjacent Browse arrow to navigate within the app. Only the desktop owner session can request this handoff. It accepts a relative directory beneath the selected company's Library. If the file manager is unavailable, keep the folder path available for copying.

An attachment to a My work reply belongs to the internal message. Write a dispatch copy to `desks/<recipient>/files/M-<number>-<name>`. Limit it to one UTF-8 text, CSV or Markdown file up to 128 KiB. The next Talk turn can see brief feedback on ordinary reminders. For a role question, the assignment receives a quoted excerpt of the message and attachment within a combined 1,800-byte limit. A pending human question survives a company stop and encrypted transfer. The restored copy can record its own answer while paused. Including a filename in an attachment never authorizes a tool or a second read. Keep generated attachment copies out of the extra ZIP note collection. A restored company reconstructs the file from its message.

On upgrade create missing `library/`, `tools/`, `inbox/`, `receipts/`, `FOLDERS.md` and per-AI-desk `tools.txt` without replacing anything the owner edited. The [native terminal commands](../docs/launch.md#work-from-a-terminal) and all browser tabs act for the same account. The signed-in catalog accepts a company ID, one of three roots and an array of individual path components. The desk root resolves only inside the selected employee’s `files/`. Show files, ordinary folders and local checkouts. Inspect only the Git marker type. Never load repository configuration, import a module or run hooks for discovery.

- Refresh the visible directory and selected preview every two seconds while visible. Scan at most 2,048 children and return at most 256 visible entries per level. Indicate a partial listing. Exclude unsafe names, common secret files, temporary files, devices, links, hard-linked files and device crossings. Reject common credential formats on preview. The filter cannot identify every secret. Allow supported UTF-8 text and source files up to 128 KiB. Other eligible files still appear by name.
- Use `@library/brain/README.md`, `@desk/hours.txt` or `@"guide/tool name/README.md"` in an owner question, a writing brief or an instruction file. The guide prefix reads the tools folder as text. Only a direct reference is resolved. The three named sources per input share 1,800 UTF-8 bytes, with partial excerpts identified. Keep the existing model limits. Freeze writing excerpts from the writer’s desk and the shared folders in the owner’s brief at assignment. Both employees and subsequent authorized readers see those excerpts. A retry of an identical submitted request uses its original receipt. Other questions and role references read current content on their turn. Never follow references inside an excerpt, answer or draft.
- While the company is eligible, scan `inbox/` at most once every three seconds. Accept complete regular UTF-8 files after two matching reads. Use `E-101 Subject.txt` for a question or `E-101+E-102 Subject.md` for writing with a second employee as editor. Both accept .txt or .md. Move the complete file into place. Editing in the inbox can create another command. Limit questions to 1,200 characters and briefs to 4,000 including excerpts. Keep fewer than 256 pending or retained items. Archive old files elsewhere. Invalid filenames, unsafe paths, empty or unreadable files and files larger than 16,000 bytes stay untouched.
- Digest the company ID, filename and trimmed text into the normal command ID. A committed event prevents a repeat even after deleting a receipt. A rejection is terminal for that exact file while its receipt remains. Owner edits can submit a fresh request. Write outcomes under `receipts/` and correspondence under `messages/`. No pending work runs just because a tab is closed. Background permission, budget and pause still apply.
- With `@save/brain` alone on the first line of an owner brief, pin the existing top-level Library folder to this submission. At acceptance create `library/brain/agent-office/E-101-W-1.md` once from the verified draft. Refuse a changed directory, link, existing different file or rejected draft. Never replay a save into a checkout on startup. If the disk failed during delivery, recover the verified draft from its desk and inspect the destination before copying. The [Git delivery](integrations.md) decision is separate.

Portable transfer uses the text allowlist under [copies and recovery](#copies-and-recovery). Tool grants, repositories, inbox items and operational receipts stay on the source machine. Embedded writing excerpts and correspondence remain in the verified record.

### Keep private state out of Git

The source repository excludes `companies/`, numbered company folders at any depth, the development state directory, SQLite files and sidecars, `.office` backups, employee report exports, launcher credentials, locks and extracted engines. A live company's own `.gitignore` starts with a rule covering every item. Create it on initial setup or the next open of an existing company. Preserve any owner changes. Test discovery from an enclosing checkout and verify a nested Library repository can still stage its own content. These rules avoid accidental additions. They cannot remove previously committed data or prevent an explicit force-add.
