# Agent Office

Give work to named employees, inspect the evidence they use and reopen a result after the browser closes. **Floor** is a walkable top-down plan. **Office** is a low-poly 3D view of the same building. **Logic** shows the selected workflow and the decisions it took. All three share the same employee, task and file records.

**Development build** · [Launch and recovery](docs/launch.md) · [Build evidence](dev/progress.md) · [Roadmap](dev/roadmap.md) · [Requirements](dev/README.md) · [Acceptance](dev/acceptance.md)

[Company setup](docs/screenshots/setup.png) · [Employee setup](docs/screenshots/team.png) · [AI source](docs/screenshots/ai-source.png) · [Office view](docs/screenshots/office.png) · [Walk-up conversation](docs/screenshots/conversation.png) · [Floor plan](docs/screenshots/floor.png)

## Start locally

Extract the entire customer ZIP or clone this repository. Keep the bundled launchers, runtime and application files together. No development tools are needed to open the example.

| System | Open | Alternative |
| --- | --- | --- |
| Ubuntu x64 | **Agent Office** | `./run.sh` |
| Windows x64 | **Agent Office.exe** | `run.cmd` or `run.ps1` |
| macOS on Apple silicon | **Agent Office.app** | `run.command` or `./run.sh` |

These launchers are unsigned. Linux has been exercised on the build host. The Windows and macOS builds still require native system checks. Keep normal OS protections enabled.

The launcher opens the default browser and keeps a local SQLite runner on this computer. Keep the temporary launch link private. To reopen a window, use the launcher or the tray menu. **File → Keep working after close** lets this company continue while its tab is closed and the computer is awake. **Stop all** pauses work. **File → Quit runner** stops the service. Back up companies separately with **File → Back up company**. A backup opens as a separate, paused review copy. Keep its passphrase safe.

## Try an assignment

The first launch opens **New company**. Select a template and name the company. Edit the purpose, office size, team and AI source before creating it. On **Employees**, use the arrows or select a name to move through the team. **Role template** fills in the primary role, job description and personality. Edit any of them or the shirt color. The same controls are available when hiring and managing staff.

| Template | Initial team |
| --- | --- |
| Blank company | Just your desk |
| Inventory team | Analyst and independent reviewer |
| Writing team | Writer and editor |
| Small distributor | Inventory analyst, stock reviewer, operations manager and communications writer |
| Service desk | Support writer, reviewer and service manager |

**File → Save as template** downloads a plain-text `.office-template.json` with company details and active AI profiles. Review descriptions and embedded characters before sharing. Choose **New company → Load…** to use it. The new owner starts as CEO. Select a model again. Existing work, messages, local files and permissions stay with the source company. For a protected copy of the records use **Back up company**.

On desktop, **AI source** prefers **Codex CLI** signed in with ChatGPT, then **Claude Code** signed in with a Claude plan. If neither login is verified it starts on **Local rules & Ollama**. Discovery makes no model call. Sign in through `codex login` or `claude auth login`, then choose **Check again**. Leave **AI model** blank for the CLI default or enter an available model name. **Test and use** sends one short synthetic task before company creation.

CLI work uses the installed client and its signed-in account. Provider limits and any enabled paid extras still apply. The runner never falls back to an API key. OpenAI API and Anthropic API are separate choices with their own billing. [Connection setup and data sharing](docs/launch.md#choose-an-ai-source) covers existing companies, cost controls and reconnection.

With a CLI plan or Ollama, **Develop profiles with AI** is on by default. With a billed API, opt in separately. Each new employee gets one budgeted call to describe responsibilities, a concrete objective, boundaries and working relationships. View the initial draft in **Manage → AI role brief**. Edit `desks/E-101/role.md` for that desk or empty the file to stop using the draft. It guides conversations, meetings and management. Writing and inventory rely on your approved job and source material. The employee keeps the original job instructions. Reopening a company does not repeat the calls. **Local rules** skips generation.

Use **File → New company…** for another company. A fresh launch opens your only live company automatically or asks which to open when you have several. **View → Open in new tab** keeps you signed in to the same company. Each tab can show a different view. They share work and one owner. The small **Demo** link on first launch opens a separate offline example.

1. Select **Inventory team**, enter your name and choose a 16, 32 or 64 position office.
2. Test a signed-in CLI, choose an installed Ollama model or use **Local rules** for an offline stock calculation. You can connect models later in **Server Rack**. Change the purpose in **File → Company details…**.
3. Click **Create company**. Miles and Julian have their own desks. Use **Manage** to edit an employee or the green plus in the Directory to hire someone else.
4. Select Miles, choose **Assign**, and upload a read-only CSV or paste the rows below. Leave the target blank. In **My work**, enter 12 and optionally save it for this item and location. After the handoff, download the checked report and review from **File Room**.

```csv
sku,location,available,order_id,incoming
FILTER-87,East,8,,0
```

This input is four units short. Try two identical rows with `PO22,4` in the last two columns. The checker counts that outstanding order once and finds zero shortfall. Supply one item and location per file. Counts expire after 24 hours. Correct reusable targets in **Library**.

With two connected employees, **Assign → AI writing** produces a text draft and separate editorial review with at most one revision. **Talk** can request a metered answer about the employee’s work. Generated commentary can be wrong, including when the stock calculation is correct. Verify important claims against the source.

## Run the office

- Press **1**, **2** or **3** to switch between Office, Floor and Logic. Walk with WASD or arrows and drag to look. On touchscreens, steer with the circular joystick, drag anywhere else in the room to look around and tap to interact. Approach someone in Office and click or press **E** to talk. **Esc** returns to the same spot. Use **Ctrl+F** to find a colleague or service. On Floor, pan and zoom, select desks or use the list. Built-in AI staff walk to reassigned desks and all hands. Movement never holds up work.
- **Performance → Download report** gives you dated results, usage, task check-ins and written observations. A task mood costs no separate call. The employee’s words and manager’s assessment have separate authors. Treat them as fallible views of that assignment.
- **Management** lets you give a connected AI employee, including an HR lead, a standing objective. On a new completed or blocked outcome the manager may keep a note, send an internal message, raise an owner question, request analysis or interview a participant. You can read the correspondence in Management and respond to escalations in **My work**. By default management is off. Enabling it allows a decision and up to one reply per distinct outcome within budget. You can separately allow the manager to call a meeting with one or all available AI participants in that assignment. This adds the meeting turns in place of the single reply.
- **Meetings** on desktop lets you choose a chair, one guest for a review or up to 62 guests for a group discussion. Supply an agenda and optionally share a completed or blocked assignment. The chair opens, each guest responds once and the chair writes minutes. Each contribution uses the speaker’s selected model. Check the minutes against the transcript before acting. The owner can read all discussions. Only participants get desk copies and only the guest's downloaded performance report includes a completed one-on-one.
- The [manager](src/prompts/manager.json) and [interview](src/prompts/interview.json) prompts hold the optional management methods. Change the wording and rebuild to try a new approach. Each new management policy saves its guidance. The manager can leave someone fully independent from the start. See [employee reports and leadership](dev/leadership.md).
- Browser-only hosting uses a separate IndexedDB store, local rules and the example. It has no desktop model connection or unattended runner. Browser site-data removal can erase its records. External mail, payments and supplier writes are disabled. See [native CLI evidence and limits](dev/codex.md).

## Edit a company folder

On desktop select an employee and open **Workspace**. Click the local desk path to select it, then copy it into any editor or file manager. Go up two folders to open the company. The first three live companies get independent directories such as `company-001`, `company-002` and `company-003`. Names and seat changes leave those paths intact. The application repository ignores company data, backups, launcher keys and database files. Each numbered workspace also gets its own `.gitignore`. An independent Git repository cloned inside the Library or tools folder can still track its own content.

```text
companies/company-001/
  README.md
  FOLDERS.md
  inbox/
  receipts/
  library/
  tools/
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
    role.md  (after an AI role brief)
    context.md
    tools.txt
    files/
    messages/
```

For [terminal operation](docs/launch.md#work-from-a-terminal) on Ubuntu, run `./"Agent Office" --headless` from the installation folder. It prints the companies directory. Open the assigned folder in your editor. Read `FOLDERS.md` for examples. **Library**, **Supply Corner** and **Workspace** show the actual folders while open. A plain file, folder or Git checkout appears without an import. Source files remain inert until you name them. Add a reference to a role prompt to reuse it on each applicable turn.

With a running company, background work enabled and two connected employees, try this from its numbered folder. Use your actual employee IDs.

```sh
mkdir -p library/brain
printf '%s\n' 'The dispatch office closes at 4 pm on Friday.' > library/brain/hours.md
printf '%s\n' 'When does the office close? Read @library/brain/hours.md' > 'inbox/E-101 Hours.txt'
printf '%s\n' '@save/brain' 'Write a staff notice using @library/brain/hours.md' > 'inbox/E-101+E-102 Staff notice.md'
```

You can also run `git clone <your-repository> library/brain` into an empty location. Use a named file from that checkout in place of `hours.md`. Questions go to one desk. Writing briefs go to a writer and independent editor. Watch `receipts/`, `desks/E-101/messages/` and `desks/E-101/files/`. The first line `@save/brain` opts into saving only an accepted draft as a new file under `library/brain/agent-office/`. It leaves the Git index and remote unchanged. To authorize a single new branch for a reviewed file, see [GitHub review approval](dev/integrations.md#approve-one-github-review-branch).

For tools, install `tools/name.js` or clone into `tools/name/` with an `office-tool.js` entry. Review the code and pin the version for one desk. See [permissions and usage](dev/integrations.md#desktop-folder-tools). Treat paths in loose text notes as descriptions. They never grant access outside the company. Keep the entire directory private. Anyone who can write to `inbox/` can submit work as the owner.

Managers and employees doing delegated analysis weigh **people, planet and profit** when comparing options. Edit or clear `prompts/manager.md` or `prompts/analysis.md` to change the guidance for one company. It uses the existing decision or reply. See [sustainability in everyday decisions](dev/leadership.md#sustainability-in-everyday-decisions).

Save plain UTF-8 Markdown in the company, activity or employee files. The next model call reads the four relevant instruction files and their named excerpts. No restart or extra model call is needed. The runner records a digest of custom context. Keep secrets out. Each desk receives local copies of its authored files and correspondence. You can edit those copies without changing the verified record. Keep your own backup of local edits, which are outside the encrypted company snapshot. See [storage locations and recovery](docs/launch.md).

## Build and verify

Use Node 24, npm and Python 3.10+ for development. The committed launcher consumes the same production build as the customer ZIP.

```sh
npm ci
npm run check
npm start
```

Open the one-use URL printed by the development runner. It uses a separate development store. For a browser-only preview run `npm run dev`. To test the production UI install Playwright Chromium for this checkout and run `npm run test:browser`. The optional `node scripts/navigation.mjs 300` diagnostic exercises each view for five minutes with 64 occupied seats. It reports observed frame counts and tests recovery after WebGL context loss.

**Live subscription test** · `npm run test:plan` uses the signed-in Codex CLI and a disposable company. It runs one connection check and two real employee turns on synthetic stock data. `npm run test:plan -- claude` selects Claude Code. Both require a verified native login and use provider allowance. Neither runs during the ordinary suite. `npm run test:sources` checks the wizard and runs one local Ollama test.

Other opt-in live checks use disposable companies and installed local models. After building, `npm run test:profiles` creates two employee briefs with `llama3.2:1b`, restarts and verifies a third call uses an edited desk file. `npm run test:live` exercises two inventory handoffs, a forced process kill, saved targets and a question on `llama3.2:1b`. `npm run test:manager` checks delegation and restraint. `npm run test:interview` checks a real manager and employee exchange. Both use `llama3:latest` unless `AO_MANAGER_MODEL` selects another installed model. After building, `npm run test:meetings` checks a one-on-one and a three-person discussion with seven local calls on `llama3.2:1b`. `npm run test:review` gives a manager permission to call a one-on-one after a blocked count and checks four local calls on `llama3:latest`. On a compatible Linux host, `npm run test:tools` checks a real model choosing from two approved tools. `npm run test:folders` checks live folder changes, two model answers after browser close and a sandbox receipt. `npm run test:headless` exercises the native terminal launcher, two AI employees, local Git delivery and a restart. See [packaging](docs/launch.md) for a frozen build. Test that ZIP on Linux with `python3 scripts/package-smoke.py "$archive"` followed by `node scripts/package-writing.mjs "$archive"`.

For AI editing and meetings, select a model you have checked on representative work. In local trials the 1B model sometimes missed changed facts or added claims to minutes. The 8B model caught a changed destination in a controlled comparison. Always check proposals against the underlying brief or transcript.

The interface uses [Goosnav Fieldwork](https://github.com/goosnav/goosnav-labs-design). The [Goosnav 3D kit](https://github.com/goosnav/goosnav-3D-assets/tree/main/environments/agent-office) contains the layouts, rig sources and supporting models. The application loads local GLBs and renders on demand.
