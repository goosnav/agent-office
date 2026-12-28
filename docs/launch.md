# Agent Office desktop

The primary entry is **Agent Office** on Ubuntu x64, **Agent Office.exe** on Windows x64 or **Agent Office.app** on macOS arm64. Extract the entire ZIP to a new folder before opening. Read [the start card](launch-start.txt) for the first task and recovery. This development build has no publisher signatures. Keep normal system protections enabled. Independent clean downloads on all targets remain release checks.

## What runs

The GUI starts a bundled Node.js 24.21.0 engine and opens the default browser at `http://127.0.0.1:43851/`. A launch link contains a short-lived, single-use ticket. Treat the link as private. Use the launcher again to open another tab or recover an expired session.

The title-bar **Stop** button applies to the open company. The same button changes to **Activate**. **File → Stop all** and Company home can stop every loaded company. If a company cannot be stopped on disk, fix the storage problem and retry **Stop all** before restarting. Home shows the affected company file and offers recovery even when no company can open.

The tray menu shows the count of active companies and contains Open Agent Office, Stop all and Quit runner. The macOS menu bar uses **AO**. On Linux, the indicator needs a desktop with D-Bus StatusNotifierItem support. The browser remains usable if the indicator is absent. Stop all pauses dispatch and keeps the app available. Quit runner shuts down local work. Reopening starts the runner and reads the saved companies. Closing only the browser leaves the runner active. Only enabled background work can proceed while the client is away. A sleeping or powered-off computer cannot run scheduled work.

| Target | Application state directory | Alternative entry points |
| --- | --- | --- |
| Ubuntu x64 | `$XDG_CONFIG_HOME/Agent Office`, default `~/.config/Agent Office` | `run.sh` directly or via the system shell |
| macOS arm64 | `~/Library/Application Support/Agent Office` | `run.command` or `run.sh` |
| Windows x64 | `%LOCALAPPDATA%\Agent Office`, falling back to `%APPDATA%\Agent Office` if necessary | `run.cmd`, or `run.ps1` if permitted |

Completed meeting transcripts are copied to each participant’s `messages/` directory. The owner can inspect all meetings. Keep the state directory private. It contains the company databases under `companies/`, a per-user launcher key, two advisory lock files, the unpacked engine and the most recent runner log. Local databases use ordinary OS user-directory protection. Keep separate encrypted company backups. Never transfer the launcher key or live database to share work.

## Work from a terminal

The native launcher supports the same local account as the browser. On Ubuntu run these commands from the installation folder. On macOS use the executable inside the app at `Agent Office.app/Contents/MacOS/AgentOffice`. On Windows use `Agent Office.exe`.

```sh
./"Agent Office" --headless
./"Agent Office" --status
./"Agent Office" --list
./"Agent Office" --models
```

`--headless` starts or attaches to the runner, prints the companies path and exits without opening a tab or starting the tray. `--list` returns each ID, current revision and assigned folder. `--stop` pauses all companies. `--quit` shuts down the runner. Choose **Activate** on Home or enable **File → Keep working after close** for unattended operation. To enable this from a terminal, replace the example UUID and revision with values from `--list` and submit the following from the installation folder.

```sh
./"Agent Office" --command <<'JSON'
{"company":"00000000-0000-4000-8000-000000000001","request":"background-1","expected":1,"command":{"type":"background","value":true}}
JSON
```

Use a fresh request ID for each new operation. After an uncertain result retry the exact same envelope. The reply gives the committed revision and whether the runner recognized a replay. A conflicting revision requires a fresh read before making a new decision. Use `{"type":"pause","value":false}` as the command to resume a paused company. For a new company use a fresh UUID, expected revision zero and a [create command](../src/core/types.ts). For local AI, use the exact Ollama identifier from `--models`. Set up hosted connections in the desktop wizard or Server Rack. No connection key or browser session needs to be copied.

See the [folder walkthrough](../README.md#edit-a-company-folder) for inbox requests, working files and repositories. The optional [Git review command](../dev/integrations.md#approve-one-github-review-branch) requires explicit authorization to send one accepted file to a new branch. Never use an approval file supplied by the repository itself.

## Set up the company

On first launch, enter your details and select a template to fill the team and purpose. Choose a name from the employee list or use the arrows to move between people. Use the green plus to add someone. **Role template** supplies a starting role, job description and personality that you can edit. Choose the AI source before creating the company. An offline demo is available only through **Demo** on the first page of an empty installation.

![Choosing GOOSNAV LLC in the New company wizard](screenshots/llc-wizard.png)

**GOOSNAV LLC** includes both brands and shared client services, finance, marketing and operations. **Goosnav Comics**, **Goosnav Labs** and **Marketing firm** each start a separate company. See the [team guide](../templates/README.md) for a first assignment and how to move to real work. Browse **Library → templates → START.md** on desktop. Start with the named writer and reviewer, or substitute someone in the same role if you edited the roster.

If you enable team leads during setup they can review and delegate work using the selected model. Leave the option unchecked to activate individual leads under **Management → Scope → Team** later. Select a lead to edit the proposed objective. Hiring, meetings, external actions and spending retain their separate controls.

**Develop profiles with AI** proposes objectives, responsibilities, limits and working relationships. This uses one budgeted call per new employee. The option starts checked for CLI plans and Ollama. Direct API billing requires a separate opt-in. The company opens while they work. If the model fails, check **Manage** for the reason. Your own entries still apply. View a successful draft in **Manage → AI role brief**. A new hire can use the same option.

**File → Save as template** downloads a reusable `.office-template.json` up to 24 MB. Choose **Load…** beside **Company template** in setup, enter the new owner's name and review the settings. The file is unencrypted. Inspect free text and any embedded characters before sharing. It includes setup details, active AI profiles, the current org chart, proposed objectives and the original handbook. Permissions, accounts, activities, local edits and conversation history remain in the original company. Use an encrypted backup for history.

The app opens the only live company automatically. Click **Agent Office** to open Home, activate or stop a company, start another, open a backup or confirm deletion. See [company storage](../dev/company-file.md#home-and-deletion). With several companies, Home opens directly. **Activate all** enables background work for all listed working companies. The control switches to **Stop all** when any is active or when a stop needs retrying. The red **×** on desktop Home asks to quit the runner. Use **File → New company…** to run setup again or **View → Open in new tab** for a separate view of the current company.

## Choose an AI source

On desktop use **Review company → AI source** or **Server Rack**. The wizard checks native login status without sending a prompt. It prefers a verified Codex login, then a verified Claude Code login. Otherwise it selects **Local rules & Ollama**. You can always change the choice.

| Source | Setup and usage |
| --- | --- |
| Codex CLI | Install [Codex](https://developers.openai.com/codex/cli/), run `codex login` and choose ChatGPT. The office checks the account and reported allowance before each request. A reported full window blocks generation. |
| Claude Code | Install [Claude Code](https://code.claude.com/docs/en/quickstart) and run `claude auth login` using your own Claude plan. Sign in directly in the original client. The office verifies the login before use. |
| Local rules & Ollama | Select **Local rules** for offline stock checks or choose a downloaded local model. Refresh after installing. Direct tool commands in chat require Ollama. In Assign, any connected model can request tools approved for its desk. Custom JavaScript runs only on a supported Linux host. |
| OpenAI API or Anthropic API | Select the runner environment (`OPENAI_API_KEY` or `ANTHROPIC_API_KEY`) or enter a session key. Choose **List models**, select one, then **Test and use**. Tests and work use API billing. |

For either CLI, click **Check again** after signing in. Leave the model empty for the native default or enter a model name your account supports. Click **Test and use** to run one short synthetic request. Complete setup within ten minutes. In Server Rack, click **Connect**, then choose the execution profile in each employee’s **Manage** panel. Existing employees keep their current selection. After changing the CLI, account or model, retest and select the new profile. A pasted key stays in runner memory. After quitting, reconnect with the same key and model. Disconnect removes access for that company.

Plan work uses the current subscriber’s allowance. Weekly limits, account credits and paid extra usage depend on the provider and account settings. Disable optional paid usage at the provider if needed. The company token ledger records confirmed usage and reserves uncertain turns. It cannot enforce a provider bill. [Codex pricing](https://developers.openai.com/codex/pricing/) and [Claude subscription use](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) describe those allowances.

Hosted work sends the task, relevant instructions and selected file excerpts to the provider. This includes background work and requests dropped into the company inbox. Use local inference for private material. A missing credential, expired login or failed request stops that turn. The runner never substitutes another provider or switches to API billing.

## Find an employee’s files

In a live desktop company, select the employee and choose **Workspace**. Click **Local desk folder** to select the path. Copy it into the address bar of your file manager or use **Go to Folder** in Finder. The web edition, example and read-only backups have no local desk folders.

For example, Miles’s folder might end in `companies/company-001/desks/E-101`. Moving a desk or changing a name keeps the same folder. Go up two levels to the numbered company folder for its `README.md` and shared `prompts/`. Leave the numbered folder and its hidden `.company-id` in place.

When two companies share a name, the switcher shows the folder first, such as **company-002 · Bluebird**. Entries without a folder use a short company ID to distinguish matching names.

| To change or inspect | Open |
|---|---|
| Instructions for one AI employee | `job.md` inside that desk. **Manage** still controls the employee’s live profile. |
| Background for that employee | `context.md` inside the desk |
| Shared instructions | `prompts/company.md` inside the company folder |
| Optional AI role brief | `role.md` in that desk after generation. Keep it under 2,048 UTF-8 bytes. Edit to guide conversations, meetings and management or empty to omit. |
| One activity | `profile.md`, `task.md`, `inventory.md`, `writing.md`, `talk.md`, `manager.md`, `interview.md`, `analysis.md` or `meeting.md` in `prompts/` |
| Local copies of authored work and correspondence | `files/` and `messages/` inside the desk. For personal performance reports use **Performance → Download report**. |

Edit the instruction files in a text editor and save as UTF-8 Markdown. For example, add “Check the current house style before drafting public copy” to `prompts/task.md`. The next relevant model turn reads the company and activity instructions plus the employee’s job and context. Keep key instructions first. The runner trims optional text to fit the activity. Short local Talk questions start at 2,048 context tokens with a 320-token output limit. Longer messages and explicit references get more room. Ask about `@self/profile.md`, `@self/job.md`, `@self/context.md` or `@self/role.md` for a short passage. Local rules ignore these files. Saving a file never starts a model call.

In **Assign**, a connected employee can look up relevant pages in their own job, role, context and working documents. Place text, Markdown and CSV files under `desks/E-101/files/` for that employee. The selected model receives the excerpts it requests, including when that model runs outside this computer. Shared Library documents still require explicit references or grants. See [search and tool limits](../dev/assignments.md#company-files-and-tools).

Keep secrets out of instructions and shared documents. They cannot grant access to your computer or another company. Editing a desk copy leaves verified work unchanged.

## Save and reopen

Use **File → Save company** or **Ctrl+S**. Store the passphrase separately and keep the source until you have opened the ZIP successfully. Use **File → Open ZIP or backup…** on the destination and select the intact ZIP. A live company opens under a new ID, paused. Reconnect model accounts, review staffing permissions and set the new approval rules before resuming. Keep one operating copy to avoid duplicate work. Legacy `.office` files and examples open for inspection.

The ZIP includes the operating record and [selected text documents](../dev/company-file.md#copies-and-recovery). Keep a separate copy of local edits, tools, repositories and files outside those limits. Never copy a live SQLite database without its journal. To make a full cold copy, quit the runner first and preserve the private state directory.

## Use Office commands

Press **Esc** in **3D office**. Choose a workspace on the left. To return to the room use the red **×**. The next time you open commands, the same workspace opens for that company.

- **My work** opens a scrolling checklist. Select a row and choose **Respond** to send a note or attach a text, Markdown or CSV file up to 128 KiB. Use the green back arrow for the list. Checking or deleting a reminder notifies the assigned employee and retains the original request. Review outstanding approvals separately.
- **Library** contains starter folders for templates, branding, art, policies and reference material. See [office furnishings and personal pictures](../README.md#decorate-the-office). Click a folder name to work in the desktop file manager. Select the adjacent Browse arrow to stay in Agent Office. Use the path field to copy the current directory if your file manager cannot open it.
- **Meetings** opens invitations and transcripts. Attendees walk to the meeting. Select a caption to speak to them. A chair can close the meeting early. Only invited employees receive a transcript in their desks.

## Give a manager responsibility

1. In **Management → Organization**, choose the lead. Set **Rank** to Manager or Executive and enable **Allow staffing proposals** if appropriate. Choose each direct report and set **Reports to**. Specialists and operators have no staffing authority. Managers can staff those two ranks up to seven direct AI reports. Executives can also staff managers up to twelve direct AI reports. Only the owner can dismiss an executive.
2. Set a **Team** standing objective for the supervisor and enable it. The nearest active team policy covers new completed or blocked work, with the optional **Company** objective as fallback.
3. In **Server Rack → Adjust token limits…**, review daily tokens, reserve and the hiring allowance. New companies limit billed APIs and record local and CLI plan usage separately. Existing explicit limits still cover all models until you clear **Also limit local and CLI plan models** and save. Set the hiring allowance to zero to disable manager hires. All managers share a cumulative limit of one by default. Enter both planning rates to enable manager hires on billed APIs. Ask an employee about their token budget in Talk.
4. Open **My work → Approvals → Approval rules & email setup**. Edit the listed `PRL.csv` in a spreadsheet to name one or more independent reviewers. Each listed person must agree. Current owner-only defaults also cover email, payments and tasks. Payment and task records never execute transfers or launch work. [Approval rules and delivery](../dev/actions.md) cover the separately configured SMTP service.

Share an approved tool pin or a document grant with one rank in `permissions/manager.txt` or the corresponding file for that rank. This includes future hires. Individual grants belong in `desks/E-101/tools.txt`. [See tool permissions](../dev/integrations.md#desktop-folder-tools). Changing rank interrupts affected work, creates a new profile revision and requires reviewing any active objective again.

## Recovery

- **No browser window.** Set a working default browser, then retry. Use the temporary local link in the error dialog immediately or relaunch for a fresh one.
- **Port busy.** The launcher declines an unrelated service. Leave unknown processes alone. Resolve the conflict on port 43851 before retrying. The port stays stable so browser preferences remain available.
- **Already running a different version.** Use the tray or File menu in the old version to quit. Wait for it to exit, then open the new folder. An in-place replacement during a session can mix static files and runner versions.
- **Damaged package or interrupted extraction.** Extract a fresh copy into a new folder. The launcher verifies and replaces its own damaged cached engine. Ensure at least 160 MiB of free space in the state directory for the new engine.
- **Startup failed.** Review `runner.log` in the state directory. Check disk space, access rights and build compatibility. Preserve existing databases and backups. A stale lock file alone does not block a new launch. The operating system releases its lock automatically when the process exits.
- **Missing desk files.** Check available space, permissions and that you are using regular files without links. Quit the runner and reopen. It recreates missing templates and work copies without replacing existing edits. Recover your edits from your own copy. If the company identity check fails, restore the original numbered folder and its original `.company-id` together.
- **System trust block.** Keep the security settings intact. Request a build signed and tested for your system. No CLI, runtime installer, provider account or password is needed to start the example.

## Builder instructions

The native launcher supplies the state directory above as `AO_HOME`. A development runner started directly with Node uses `AO_HOME` if set and otherwise `~/.agent-office`. Use a separate temporary directory for tests.

Launchers are built separately from the changing web and runner code. Rebuild them when their protocol, runtime, platform, icon or dependencies change. The tracked binaries and compressed runtime streams let a source checkout start with its tracked `dist/` and `build/runner.cjs`. A customer ZIP contains only the runtime, notices, launchers and frozen application.

The build host uses Go 1.27.1, Node.js 24.21.0, Python 3.10+, Info-ZIP and the Goosnav Productization 2.0 skill. Its two checks run from `~/.agents/skills/goosnav-software-productization-2-0` or the directory set in `GOOSNAV_PRODUCTIZATION`. No development tools are required on a customer's computer.

```sh
npm ci
npm run check
(cd launcher && go vet ./... && go test ./...)
python3 scripts/package.py
```

`package.py` writes a versioned archive, detached SHA-256 digest and both web tree audit reports under `release/`. The filename includes a hash of the frozen inventory. It validates both launcher roots using `local_release.py check`, verifies file contents and executable bits after extraction, compares both packaged web trees against the same `dist/` and performs a missing-launcher negative check. The macOS payload is self-contained inside Contents/Resources so moving the bundle cannot separate it from its web and engine resources.

On Ubuntu, point these commands to the exact generated ZIP. Inspect any changes to the product before running an archive. Both commands are for locally built, trusted inputs.

```sh
python3 scripts/package.py --check "$archive"
python3 scripts/package-smoke.py "$archive"
```

The second check runs inside a private D-Bus session. It extracts under a path containing spaces, Unicode and shell punctuation. It removes the Mac shell alternative and makes the payload read-only. The native executable, independent shell routes, tray menu and authenticated runner run with only system path utilities and instrumented browser and dialog handlers on PATH. The test creates a disposable company and exercises replay refusal, lock reuse, browser error recovery, pause, quit and a full restart. Test the real default browser and a clean download separately. Never treat this instrumented smoke as OS trust or GUI interaction proof.

For launcher developers only, `python3 scripts/package-native.py` cross-builds all three executables. The Node.js binary hashes live in `launcher/runtimes.go`. Refresh the engine only with `python3 scripts/package-native.py --refresh-runtimes`. This verifies pinned [Node distribution checksums](https://nodejs.org/dist/v24.21.0/SHASUMS256.txt), keeps just the runtime and license, and updates the expected digests. The tray artwork comes from the Fieldwork monitor icon under `public/icons/`.

## Launcher evidence

On Ubuntu 24.04 x64, native protocol tests verified rejection of an unrelated listener, lock recovery, launch tickets, stale builds, tray actions and recovery of damaged runtime bytes. Extracted-package tests against the compiled runner from 9fbed02 and a minimal HTML entry reached an authenticated API in 2.83 seconds, then verified replay refusal and persisted a paused company across separate runner processes. This was a protocol test before the full UI build. A prior test found that an idle tray HTTP connection could keep a closing server alive. The launcher now closes connections between requests. The rerun observed exit of both processes.

Windows PE GUI and macOS arm64 executable headers were inspected after cross-build. Windows Explorer, SmartScreen, command scripts, macOS Finder, Gatekeeper, notarization, both Mac scripts, Linux file-manager behavior and first-run speed on clean hardware remain unverified. The clean-machine acceptance matrix and end-to-end app results belong in the project progress record.
