# Agent Office

Give work to named employees, inspect the evidence they use and reopen a result after the browser closes. **3D office** lets you walk up to someone and talk. **2D office** shows a top-down plan of the same building. In **Logic**, rearrange the reporting lines or trace a workflow’s decisions. All three share the same employee, task and file records.

**Development build** · [Launch and recovery](docs/launch.md) · [Build evidence](dev/progress.md) · [Roadmap](dev/roadmap.md) · [Development docs](dev/README.md) · [Acceptance](dev/acceptance.md)

[Company setup](docs/screenshots/setup.png) · [Employee setup](docs/screenshots/team.png) · [AI source](docs/screenshots/ai-source.png) · [Office view](docs/screenshots/office.png) · [Walk-up conversation](docs/screenshots/conversation.png) · [Office commands](docs/screenshots/commands.png) · [My work](docs/screenshots/my-work.png) · [Meeting room](docs/screenshots/meeting.png) · [Floor plan](docs/screenshots/floor.png)

## Start locally

Extract the entire customer ZIP or clone this repository. Keep the bundled launchers, runtime and application files together. No development tools are needed to open the example.

| System | Open | Alternative |
| --- | --- | --- |
| Ubuntu x64 | **Agent Office** | `./run.sh` |
| Windows x64 | **Agent Office.exe** | `run.cmd` or `run.ps1` |
| macOS on Apple silicon | **Agent Office.app** | `run.command` or `./run.sh` |

These launchers are unsigned. Linux has been exercised on the build host. The Windows and macOS builds still require native system checks. Keep normal OS protections enabled.

The launcher opens the default browser and keeps a local SQLite runner on this computer. Keep the temporary launch link private. To reopen a window, use the launcher or the tray menu. **File → Keep working after close** lets this company continue while its tab is closed and the computer is awake. Use **Stop** in the title bar to stop this company and **Activate** in the same place to restart it. It keeps the background preference. **File → Stop all**, Company home and the tray can stop all loaded companies. **File → Quit runner** stops the service. Use **File → Save company** for a portable ZIP or **Back up company** for a read-only archive. Keep the passphrase safe.

## Try an assignment

The first launch opens **New company**. Select a template and name the company. Edit the purpose, office size, team and AI source before creating it. On **Employees**, use the arrows or select a name to move through the team. **Role template** fills in the primary role, job description and personality. Edit any of them or the shirt color. The same controls are available when hiring and managing staff.

For a team with working documents and an org chart, choose one of the [four business templates](templates/README.md). **GOOSNAV LLC** runs both brands under one owner. Choose a standalone team if you want its own records and budget.

| Template | Initial team |
| --- | --- |
| GOOSNAV LLC | 24 employees across Labs, Comics, client services, audience, finance and operations. Daniel coordinates the directors. |
| Goosnav Comics | 12 employees covering original artwork, editions, merchandise, the shop and reader service |
| Goosnav Labs | 13 employees covering discovery, engineering, product trials, release and support |
| Marketing firm | 14 employees covering client strategy, research, creative, acquisition, measurement and retention |
| Blank company | Start without employees |
| Inventory team | Analyst and independent reviewer |
| Writing team | Writer and editor |
| Small distributor | Inventory analyst, stock reviewer, operations manager and communications writer |
| Service desk | Support writer, reviewer and service manager |

On desktop, browse **Library → templates → START.md** for a first assignment. Choose a connected model for writing and review. You can enable team leads to review results at setup or later in **Management**.

**File → Save as template** downloads a plain-text `.office-template.json` with company details, active AI profiles, reporting lines, suggested objectives and the original handbook. Review descriptions and embedded characters before sharing. Choose **New company → Load…** to use it. The new owner starts as CEO. Select a model again. Existing work, messages, local files and permissions stay with the source company. For a protected copy of the records use **Back up company**.

On desktop, **AI source** prefers **Codex CLI** signed in with ChatGPT, then **Claude Code** signed in with a Claude plan. Otherwise it starts on **Local rules & Ollama**. Discovery makes no model call. Sign in through `codex login` or `claude auth login`, then choose **Check again**. In **AI model**, use **CLI default**, pick a detected model or enter an ID under **Other model…**. **High**, **Regular** and **Low** suggest models when available. **Test and use** sends one short synthetic task to confirm access.

CLI work uses the installed client and its signed-in account. Provider limits and any enabled paid extras still apply. The runner never falls back to an API key. OpenAI API and Anthropic API are separate choices with their own billing. [Connection setup and data sharing](docs/launch.md#choose-an-ai-source) covers existing companies, cost controls and reconnection.

When a Codex plan reaches a confirmed limit, work stays queued. Look in **Messages** or **Server Rack → Adjust token limits…** for the reason and next check. The runner checks again at a known reset and retries a timed-out account check once. If asked to reconnect, check your CLI sign-in, choose the original model in **Server Rack**, then **Test and use → Reconnect**. A different login or installation requires updating the employee’s model. Work on other available connections can continue.

Before creating a company, review two separate options. Both start checked for Ollama and CLI plans. Billed APIs require opt-in. **Local rules** makes no model calls.

- **Develop profiles with AI** uses one call per employee to draft responsibilities and goals. Read the draft in **Manage → AI role brief**. Edit or clear `desks/E-101/role.md` to change what that employee uses.
- **Start independent work** lets each active employee choose an initial task and review goals hourly when idle. Each decision and follow-up uses model allowance. Change this in **Server Rack → Independent work**. [Set individual goals and review intervals](docs/launch.md#control-independent-work).

Use **File → New company…** for another company. A fresh launch opens your only live company automatically or asks which to open on **Agent Office · Companies** when you have several. **View → Open in new tab** keeps you signed in to the same company. Each tab can show a different view. They share work and one owner. The small **Demo** link on first launch opens a separate offline example.

### Give someone a task

Choose any employee with a connected model, open [**Assign**](docs/screenshots/assignment.png), describe the work in **Task** and click **Assign now**. One employee can run it. The employee chooses how to respond. For example, ask a producer to draft a welcome note for an event, or ask an engineer to identify a risk in `@library/reference/design.md`. The file must exist in that company. Check the result under **Progress** or **My work**, or read `desks/E-101/files/F-…-result.md` for that employee. The app records what the employee returned. Check the substance before relying on it.

You can also ask in **Talk**. An employee can answer immediately, start a task or pass work to an eligible colleague. To split a project, give a manager a direct assignment such as “Plan the launch and give each direct report a concrete next step.” Use **View task** in a reply and **Next task** or **Previous task** in **Progress** to follow the work. Each employee’s turns count toward usage.

For a recurring assignment on desktop, select [**Repeat**](docs/screenshots/schedule.png), check the next three dates in company time and choose **Schedule task**. A single employee can work daily, on weekdays or weekly. For unattended work, choose **Activate** on the Companies screen and keep the computer awake with the local runner running. See [Repeat a task](dev/assignments.md#repeat-a-task) for missed runs, usage and recovery.

During **Assign**, employees can [ask a colleague for input](dev/assignments.md#ask-a-colleague) and continue their own work when the answer arrives. Try “Ask the freight coordinator for the loading time, then draft a note for the crew.” AI colleagues need local models or the same remote model connection. A colleague can [check a shared source](dev/assignments.md#check-a-source-together) before answering. Both employees need access to that Library record. In **Manage**, list each employee’s main job first, then jobs they can cover. To take questions yourself, add a business role such as Designer to your own roles. Choose **Respond** or **Skip** in **My work**. The employee keeps the assignment. Open **Progress** to see who asked, who replied and how many tokens each call used.

**Employees can act on ordinary requests.** Ask about an email, a brief or a checkout in the Library. [Supported CLI sessions](dev/codex.md) can inspect the actual company with a shell without waiting for permission prompts. Codex can also work on drafts in its own desk folder. Give a Library folder by name or refer to it in chat or an assignment as `@library/reference`. The employee can inspect it as needed. Check the desk after interruptions. The runner checks registered deliveries and approvals for actions it handles. [Full computer access](docs/launch.md#full-computer-access) lets supported CLI employees run commands outside those controls. Use a dedicated isolated machine for this mode.

**Desks share company files.** In ordinary desktop **Talk**, **Assign** and requested internal mail replies, connected employees of every rank can search and read supported text throughout their numbered company folder, including other desks’ files and message copies. No per-file grant is required. Paths and excerpts may go to the employee’s provider and remain in company history. Keep secrets outside this folder. Use separate machines for isolated work when full computer access is enabled. [Read limits and permissions](docs/launch.md#find-an-employees-files).

An employee can [save several files](dev/assignments.md#deliver-files) on one assignment. Try “Create a welcome note in welcome.txt and a matching entry list in guests.json from @library/reference/visitors.md.” When the task finishes, review each version under **My work** or **Progress** and choose **Download files (.zip)**. Source code stays text on the employee’s desk. Check the contents before running or sharing anything.

For an independent editorial review of a draft, select **Request a review** and choose the reviewer. To give several employees the same independent task, select them together on the 2D office plan.

### Manage companies and usage

Click the **Agent Office** name or logo for [**Home**](docs/screenshots/home.png). Choose a company to enter it. **Activate** enables background work and resumes that company without opening it. The desktop runner must stay on. **Stop** interrupts work. Choose **Activate all** to enable background work in all listed working companies. When background work is active the same control becomes **Stop all**. The red **×** in the desktop Home title bar quits the runner after confirmation. **Delete** asks for confirmation and stops the company. On desktop its database and workspace move into a hidden `.deleted-…` folder under `companies/`. Browser-only deletion is permanent. Save a ZIP before deleting if you may need a portable copy.

The bottom bar shows all-time confirmed employee tokens and estimated API spend when applicable. Click the count for **Usage and reports**, including company and global breakdowns. Rates are set in Server Rack. Plan and local tokens are counted separately from priced API traffic. Connection tests are outside company ledgers. Imported working copies retain their history, so opening a second working copy can count that history twice.

For additional company figures, open **Metrics** there. A person or a scheduled export can supply CSV files in `library/metrics/`. Employees can prepare updates through the reviewed Library delivery feature. See [agent-maintained figures](dev/metrics.md).

### Optional inventory calculation

**Tools → Inventory…** opens a specialized two-employee calculator. To try it, choose an Inventory team and paste the following rows. Leave the target blank, assign the check and supply 12 in **My work**. This workflow also works with Local rules.

```csv
sku,location,available,order_id,incoming
FILTER-87,East,8,,0
```

This input is four units short. Try two identical rows with `PO22,4` in the last two columns. The checker counts that outstanding order once and finds zero shortfall. Supply one item and location per file. Counts expire after 24 hours. Correct reusable targets in **Library**.

**Talk** can request a metered answer about the employee’s work. Generated commentary can be wrong, including when the stock calculation is correct. Verify important claims against the source.

## Recheck inventory from a file

On desktop, put a current UTF-8 CSV in the company’s Library, for example `library/reference/stock.csv`. In **Tools → Inventory… → Publish inventory workflow…** select **Read from Library on each run**, enter `reference/stock.csv`, choose the two employees, and preview the count. Select **Weekdays** and a local time for recurring work. Publish to approve this item and location. Use a regular file under 128 KiB outside repositories. The file modification time is the observation time. Replace the file with an actual fresh export at least daily.

Each run reads one snapshot. A missing, invalid or stale file produces one blocked task. Correct the file to continue. A weekday check with unchanged stock, order identities, quantities and target records the observation in Activity without waking either model again. Manual runs request a fresh review. After moving a company by ZIP, preview and publish again to reconnect its local file.

## Run the office

- Press **1**, **2** or **3** to switch between **3D office**, **2D office** and **Logic**. Click inside the room once to look with your mouse. Walk with WASD or the arrow keys. Hold **Shift** to run. Interact with **E** or a click. On touchscreens, use the circular joystick and swipe the room to look around. **Esc** releases the pointer and opens Office commands. Select a workspace on the left. It opens on the right and is remembered per company. The red **×** closes the window. Work continues while it is open.
- **My work** is a scrollable checklist. Select a row to review the request, respond or attach a UTF-8 text, Markdown or CSV file up to 128 KiB. The green back arrow returns to the list. Checking, reopening or deleting a reminder sends a private notification to the active employee and preserves the original assignment. Approvals require their own decision.
- **Talk** and **Messages** share a conversation. Ask about token usage, work or a document such as `@self/role.md`. In **Mail**, **Let recipients check for work** starts checked. Each eligible recipient, including CCs, can use one turn to decide whether to start a task. A requested reply from the primary recipient can start work even if you turn off checks for CCs. **Outside…** needs a configured sending account and approval under the company’s rules.
- Use **File → Save company** or **Ctrl+S** to save an encrypted ZIP. Keep its passphrase separately. **File → Open ZIP or backup…** creates a paused copy with a new identity. Reconnect before resuming. See [what moves](dev/company-file.md#copies-and-recovery).
- **Performance → Download report** gives you dated results, usage, task check-ins and written observations. A task mood costs no separate call. The employee’s words and manager’s assessment have separate authors. Treat them as fallible views of that assignment.
- In **Logic → Employees**, drag an employee onto a highlighted supervisor. Their team moves with them. Press **Esc** to cancel. Select a name to open **Manage**, edit **Rank**, **Reports to** or **Model**, then **Save profile**. Connect more models in **Server Rack**. [Compare ranks and staffing permissions](docs/launch.md#give-a-manager-responsibility).
- **Allow staffing proposals** starts checked when you hire or promote a manager or executive. Check existing employees in **Manage**. Ask an authorized lead in **Talk** to propose a hire or dismissal. Open **Review** on the reply or **My work → Approvals** for the decision. By default the owner reviews proposals. Use `PRL.csv` to require independent reviewers. Only the owner can dismiss an executive.
- For ongoing review, enable a **Team** objective in **Management**. The nearest enabled supervisor reviews new completed or blocked assignments. A **Company** objective can cover everyone else. A direct staffing request works without an objective.
- **Server Rack → Adjust token limits…** controls the daily allowance, protected review tokens, burst and cumulative manager hires. By default the token limits apply to billed APIs. Ollama and signed-in CLI plan turns are counted without an office quota. Previously saved company limits remain in force. Clear **Also limit local and CLI plan models** and save to switch those companies to API-only limits. All managers share one hire by default. Pending requests hold a slot. Dismissal never restores it. For models subject to limits, allow one full task turn per covered employee and enough remaining capacity for the new hire. Owner hires remain manual and separate. API estimates use the company rates in effect at each turn. Set both rates to allow manager hiring on an API. Unpriced usage and CLI plan usage are identified separately. Provider billing and plan limits remain independent.
- **Meetings** lets you choose a chair and 1–63 guests. Attendees walk to the meeting in both office views. Join the group, speak or leave. Speakers choose who responds next. Listeners may stay silent, and the chair can close early. The default is eight turns, adjustable from 3 to 64. Only attendees receive desk copies. A completed one-on-one appears in the guest's performance report. Check draft minutes against the transcript. See [meeting controls](dev/meetings.md#desktop-meetings-today).
- The [manager](src/prompts/manager.json) and [interview](src/prompts/interview.json) prompts hold the optional management methods. Change the wording and rebuild to try a new approach. Each new management policy saves its guidance. The manager can leave someone fully independent from the start. See [employee reports and leadership](dev/leadership.md).
- Browser-only hosting uses a separate IndexedDB store, local rules and the example. It has no desktop model connection or unattended runner. Browser site-data removal can erase its records. External mail, payments and supplier writes are disabled. See [native CLI evidence and limits](dev/codex.md).

## Decorate the office

The [main aisle](docs/screenshots/office.png) has open and walled desks, potted plants and [warm ivory walls](docs/screenshots/office-finish.png). Walk up to an AI employee in **3D office**, or open **Messages**. Try one request at a time.

| Message | What the employee can do |
| --- | --- |
| `@decor Give people more privacy. Choose the plants and prints.` | Choose the company furnishings in one reply. |
| `@art desk Draw a sunset over the mountains.` | Make a small original picture for their own desk. |
| `@art desk auto Pick something you like.` | Also allow new drawings in later direct replies, with no background calls. |
| `@art wall Design an aviation poster.` | Hang one shared picture. The most recent pictures get the available frames. |
| `@art desk photos Pick a favorite.` | Pick from JPEGs and PNGs in the desktop company's `library/art/` folder. |
| `@art wall web Choose a landscape.` | Include pictures from the owner's list of web sources. |

A picture follows its employee when they move. To take it down, ask the same employee for `@art desk remove` or `@art wall remove`. A successful one-time desk request ends the automatic updates. Simple shapes keep the drawings small. A model can miss the subject or produce an invalid drawing. A failed request leaves the last picture in place.

For an online choice, add a line such as `Caption | https://…` to `library/art/sources.txt`. Use direct HTTPS image links on Wikimedia Commons (upload or thumb) or images.unsplash.com. Choose files you can use. The model gets up to eight short titles. Only a selected online picture is fetched, without redirects. Local and web images must be JPEG or non-interlaced PNG, up to 2 MiB, 2048 pixels per side and 3 megapixels. The company saves a thumbnail. Keep your original files separately.

See the [employee's drawing](docs/screenshots/employee-art.png), the [shared wall](docs/screenshots/office-wall.png) and [both replies](docs/screenshots/art-talk.png) from the local model trial. The wall photograph is NASA's [Blue Marble](https://commons.wikimedia.org/wiki/File:The_Blue_Marble_(remastered).jpg).

To set the furnishings directly, open **Directory → Corkboard** from Office commands or use **Corkboard** in **2D office**. Post `@decor plants=lush cubicles=mixed prints=on` or just the settings you want to change. Plants accept `off`, `classic` (room pots) or `lush`. Cubicles accept `mixed`, `open` or `walled`. Turning shared prints `off` keeps personal art visible. Post `@decor default` to restore the furnishings without a model call.

## Edit a company folder

A local program can [send signed events to named employees](dev/integrations.md#signed-local-events). Each source needs an owner-approved file in `permissions/events/`. Keep the sender’s private key outside the workspace.

On desktop select an employee and open **Workspace**. Click the local desk path to select it, then copy it into any editor or file manager. Go up two folders to open the company. The first three live companies get independent directories such as `company-001`, `company-002` and `company-003`. Names and seat changes leave those paths intact. The application repository ignores company data, backups, launcher keys and database files. Each numbered workspace also gets its own `.gitignore`. An independent Git repository cloned inside the Library or tools folder can still track its own content.

```text
companies/company-001/
  README.md
  FOLDERS.md
  PRL.csv
  inbox/
  receipts/
  library/
    templates/
    branding/
    art/
    policies/
    reference/
  tools/
  permissions/
    events/
  prompts/company.md
  prompts/profile.md
  prompts/inventory.md
  prompts/writing.md
  prompts/talk.md
  prompts/manager.md
  prompts/interview.md
  prompts/analysis.md
  prompts/meeting.md
  desks/E-101/
    job.md
    initiative.md
    role.md  (after an AI role brief)
    context.md
    tools.txt
    inbox/
    files/
    messages/
```

In **Office → Esc → Library**, click a folder name to open it in the desktop file manager. The small arrow beside the name browses in the app. Click a supported text file to preview it and see how to refer to it in a brief. **Open folder** opens the current directory. Stock these folders however you like. A document in `library/templates/` stays a shared business document. The setup wizard loads company templates through **Load…**.

For [terminal operation](docs/launch.md#work-from-a-terminal) on Ubuntu, run `./"Agent Office" --headless` from the installation folder. It prints the companies directory. Open the assigned folder in your editor. Read `FOLDERS.md` for examples. **Library**, **Supply Corner** and **Workspace** show local files and Git checkouts without an import. Employees can read supported text in these folders. Running code requires separate approval.

With a running company, background work enabled and two connected employees, try this from its numbered folder. Use your actual employee IDs.

```sh
mkdir -p library/brain
printf '%s\n' 'The dispatch office closes at 4 pm on Friday.' > library/brain/hours.md
printf '%s\n' 'When does the office close? Read @library/brain/hours.md' > 'inbox/E-101 Hours.txt'
printf '%s\n' '@save/brain' 'Write a staff notice using @library/brain/hours.md' > 'inbox/E-101+E-102 Staff notice.md'
```

You can also run `git clone <your-repository> library/brain` into an empty location. Use a named file from that checkout in place of `hours.md`. Questions go to one desk. Writing briefs go to a writer and independent editor. Watch `receipts/`, `desks/E-101/messages/` and `desks/E-101/files/`. The first line `@save/brain` opts into saving only an accepted draft as a new file under `library/brain/agent-office/`. It leaves the Git index and remote unchanged. To authorize a single new branch for a reviewed file, see [GitHub review approval](dev/integrations.md#approve-one-github-review-branch).

For an open assignment, save a request in the company inbox. Employees can find ordinary company documents by name or keyword.

```sh
printf '%s\n' 'When does dispatch close on Friday? Check the Library and cite the source.' > 'inbox/E-101 Dispatch.task.md'
```

During a consultation, a colleague can use `@tools/reference` only for shared Library grants. For example, add `read library/brain/hours.md` to both desks’ `tools.txt` files, or `browse library/brain` for the whole folder including future files. Removing a grant limits that reference tool. Ordinary company searches in **Talk** and **Assign** remain available.

For custom tools, install `tools/name.js` or clone into `tools/name/` with an `office-tool.js` entry. Review the code and [pin the version](dev/integrations.md#desktop-folder-tools) for one desk in `desks/E-101/tools.txt` or for a whole rank in `permissions/manager.txt`. Rank grants include future hires. **Supply Corner → Plugins** lets you review and grant local skill instructions. [Shopify access](docs/launch.md#grant-a-skill-or-shopify-access) is a separate, read-only permission for each Codex employee.

Managers and employees doing delegated analysis weigh **people, planet and profit** when comparing options. Edit or clear `prompts/manager.md` or `prompts/analysis.md` to change the guidance for one company. It uses the existing decision or reply. See [sustainability in everyday decisions](dev/leadership.md#sustainability-in-everyday-decisions).

Keep the entire directory private. Anyone who can write to `inbox/` can submit work as the owner. A short `.md` or `.txt` note in `desks/E-101/inbox/` can trigger a model check and a task. Edit instructions as UTF-8 Markdown in `prompts/` or the employee’s desk. The next relevant turn uses a bounded excerpt. Editing a desk copy leaves the verified record unchanged. Back up repositories, tools and local changes separately. The [portable ZIP](docs/launch.md#save-and-reopen) includes eligible text files only.

## Build and verify

Use Node 24, npm and Python 3.10+ for development. The committed launcher consumes the same production build as the customer ZIP.

```sh
npm ci
npm run check
npm start
```

Open the one-use URL printed by the development runner. It uses a separate development store. For a browser-only preview run `npm run dev`. To test the production UI install Playwright Chromium for this checkout and run `npm run test:browser`. The optional `node scripts/navigation.mjs 300` diagnostic exercises each view for five minutes with 64 occupied seats. It reports observed frame counts and tests recovery after WebGL context loss.

**Open-ended work on a Codex plan** · `npm run test:task` checks a new employee’s use of desk files and a pinned local tool. `npm run test:team` gives a production team a fresh workload survey. The manager chooses how to respond. A hire proposal needs an independent decision. Each trial uses a disposable desktop company, one real connection check and up to four or six employee calls respectively.

**Live subscription test** · `npm run test:plan` uses the signed-in Codex CLI and a disposable company. It runs one connection check and two real employee turns on synthetic stock data. `npm run test:plan -- claude` selects Claude Code. Both require a verified native login and use provider allowance. Neither runs during the ordinary suite. `npm run test:sources` checks the wizard and runs one local Ollama test.

For live decoration checks, use `npm run test:decor` and `npm run test:art` with local `llama3:latest`. Adding `-- --web` to the art trial also requests one real Commons image and verifies the saved result after removing its source list and restarting.

After building, `node --import tsx scripts/schedule.ts` checks recurring assignments in Chromium with a local fixture. The separate `npm run test:schedule-live` uses your signed-in Codex plan for one connection check and one real employee assignment. It schedules a task in an isolated company, closes the browser, changes the source file and checks the result and usage after restarting.

Run `npm run test:storage-load` to verify 240 assignments, four SQLite reopenings and an encrypted ZIP transfer with synthetic receipts. This check isolates scheduling and storage from model speed. `npm run test:task-ui` checks an actual local response through the browser, including the requested one-sentence format. It defaults to `llama3.2:1b` and accepts `AO_TASK_MODEL` for a different installed model.

Run `npm run test:desk` with a signed-in Codex CLI to check independent lookup in a long working document, the saved result and usage after restart. It uses one connection probe and at most four work turns. `npm run test:directory` uses GPT-6.1 Terra on a signed-in Codex plan to resolve two colleagues with the same name and retrieve a random code from page two of a granted reference. This separate test uses one probe and up to seven work turns in a disposable company. `npm run test:consult` checks a real exchange between two Terra employees across restarts, using one probe and at most six work turns. Two separate signed-in trials check [a backup covering a paused employee](scripts/live-coverage.ts) with `npm run test:coverage` and [a human answer through My work](scripts/live-human-role.ts) with `npm run test:human-role`. Each uses one connection probe and up to three employee calls.

Other opt-in live checks use disposable companies and installed local models. After building, `npm run test:profiles` creates two employee briefs with `llama3.2:1b`, restarts and verifies a third call uses an edited desk file. `npm run test:live` exercises two inventory handoffs, a forced process kill, saved targets and a question on `llama3.2:1b`. `npm run test:manager` checks delegation and restraint. `npm run test:interview` checks a real manager and employee exchange. Both use `llama3:latest` unless `AO_MANAGER_MODEL` selects another installed model. `npm run test:budget` asks a local `qwen3:0.6b` employee for a fresh daily limit and checks that the ledger agrees with the Ollama response. Set `AO_BUDGET_MODEL` to try a different installed model. `npm run test:staffing` gives a manager a specific staffing need and asks an independent reviewer to decide. The two replies come from installed Ollama models. `npm run test:mail` checks internal replies and `npm run test:approvals` checks local decision records. After building, `npm run test:meetings` checks a one-on-one and a three-person discussion, the owner’s comment and a cold restart. The live trial allows up to eight speech turns and ten separate follow-up calls using `llama3:latest` or the installed model named by `AO_MEETING_MODEL`. `npm run test:review` gives a manager permission to call a one-on-one after a blocked count and checks four local calls on `llama3:latest`. On a compatible Linux host, `npm run test:tools` checks a real model choosing from two approved tools. `npm run test:folders` checks live folder changes, two model answers after browser close and a sandbox receipt. `npm run test:headless` exercises the native terminal launcher, two AI employees, local Git delivery and a restart. See [packaging](docs/launch.md) for a frozen build. Test that ZIP on Linux with `python3 scripts/package-smoke.py "$archive"` followed by `node scripts/package-writing.mjs "$archive"`.

For AI editing and meetings, select a model you have checked on representative work. In local trials the 1B model sometimes missed changed facts or added claims to minutes. The 8B model caught a changed destination in a controlled comparison. Always check proposals against the underlying brief or transcript.

The [pixel chimera](https://github.com/goosnav/gsnv-paint/blob/a28cec60e4b0721af9d22ad9a41c936d14fef4de/src/shared/goosnav-mark-pixels.png) identifies the app and its setup wizard. The interface uses [Goosnav Fieldwork](https://github.com/goosnav/goosnav-labs-design). The [Goosnav 3D kit](https://github.com/goosnav/goosnav-3D-assets/tree/main/environments/agent-office) contains the layouts, rig sources and supporting models. The application loads local GLBs and renders on demand.
