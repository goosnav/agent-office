// Seed separately so upgrades also reach companies with a customized README.
export const folderGuide = `# Use the company from a terminal

Each desk belongs to a stable employee ID. In desks/E-101/ read the
highest numbered profile file for current roles, personality and charter.
Manage saves new revisions without replacing earlier copies. Edit job.md
for instructions, context.md for background and role.md for an AI brief
if present. Put important points first. Talk uses up to 800 UTF-8 bytes
from the four instruction files together. Files over 128 KiB are skipped.
In Talk you can ask about @self/profile.md for the current profile,
@self/job.md for instructions, @self/context.md for background or
@self/role.md for an existing role brief. The employee gets short
passages from their own desk. A reference inside a passage stays text.

All desks share this company folder. In ordinary Talk and Assign, employees
of every rank can search, list and read supported visible UTF-8 files up to
128 KiB, including other desks' files and messages, source code and the
Library. Paths and excerpts can go to the employee's model provider and
remain in history. Keep secrets outside this folder. Use separate companies
for records that must stay apart. The reader skips hidden files and links.

Supported CLI employees can inspect real files in this company with a
native shell during ordinary work. Codex can also create and edit drafts
under its own desks/E-101/files/ directory. Use your actual employee ID.
The office record keeps registered deliveries separately. Keep any material
you cannot share with the provider outside this company.

Keep the runner on. To work without a browser, enable background work
for this company and start Agent Office with --headless.
Use --list for company IDs and revisions or --help for other owner commands.

## Independent work

Server Rack → Independent work lets each active, connected employee choose
a task at startup and review goals hourly when idle. Customize a desk's
recurring goal in desks/E-101/initiative.md. For example, put these lines
under the hint, using an interval from 15 to 10,080 minutes.

    every 120 minutes
    Check the dispatch backlog for unassigned orders.

Write off alone to skip recurring reviews at that desk. Turning off the
company setting stops startup and idle reviews. A message, meeting, notice
or new .md or .txt file in desks/E-101/inbox/ can still trigger a check
and a task. Keep these notes under 3,800 UTF-8 bytes. Each decision and
follow-up uses model allowance. Stop pauses the company.

## Review budgets

Ask an employee about their token usage or spending in Talk. Management
and approval requests include live usage. Review the shared token limits,
manager hiring allowance and API estimates in Server Rack. By default
only billed APIs draw from the token allowance. Local and CLI plan usage
is tracked. Existing explicit all-model limits remain in force. Managers share
one cumulative hire by default. Firing does not refund the slot. To allow
hiring on a billed API, enter company planning rates for both input and
output. Provider invoices and CLI plan allowances are separate.

## Rank and permissions

In Logic → Employees drag a person onto a new supervisor or select a name
to edit Rank, Reports to and Model. Operators queue only their own work.
Specialists can also hand tasks to peers and review results under a Company
objective. Managers and executives can delegate down their reporting line.

Check Allow staffing proposals in Manage. Ask an authorized lead in Talk
or Assign to propose a hire or dismissal. Open My work → Approvals for the
decision. Managers can staff operators and specialists, with hiring up to
seven direct AI reports. Executives can also staff managers, with hiring
up to twelve. Dismissals require eligible direct reports with no pending
duties. Only the owner can dismiss an executive.

Use permissions/operator.txt, specialist.txt, manager.txt or executive.txt
to share a tool pin, skill or reference grant with that rank. The same
line formats as desks/E-101/tools.txt apply. A rank file includes future
hires and has no effect on other ranks. Keep it empty for individual access
only. Permission files are local and excluded from portable company ZIPs.

## Receive a signed event

Use scripts/office-event.mjs with Node 24 to create a source and send
from a local integration. Run it with --help for both commands. Save the
reviewed public settings as permissions/events/<source>.json. Use the
highest numbered profile file for each duty's employee. Keep the private
key outside the company. Removing the JSON stops future deliveries.
Each matching desk gets a messages/W-<number>-event.json record.
Repeated delivery with the same source, event ID and content is safe.

## Choose required approvers

Edit PRL.csv in a spreadsheet and save as UTF-8 comma-separated values.
Initial rules require the human owner for email, payment, task, hire and dismissal.
Each rule names everyone required. Nothing in this file approves an action.

    Action,Target,UpToUSD,Approvers
    email,*,,owner
    email,example.com,,owner E-101
    email,orders@example.com,,deny
    payment,*,,owner
    payment,"Supply, Inc.",50.00,owner E-102
    payment,"Supply, Inc.",,deny
    task,*,,owner
    hire,assistant,,owner
    hire,*,,owner
    dismiss,E-101,,owner
    dismiss,*,,owner

Use an exact role slug such as assistant for a hire and an employee ID
for dismissal. List approver IDs from the Directory separated by spaces. Replace example
IDs with your own. Use deny alone to block a request. Use plain text only.
Exact targets take priority over an email domain and then the * fallback.
Domains match only that domain. Payment ceilings include the stated amount.
The smallest sufficient ceiling wins for the selected payee. Leave UpToUSD
blank for an uncapped rule. Exceeding every ceiling blocks that payment.
An invalid row or missing match stops routing. Keep PRL.csv under 128 KiB
and use at most 512 rules. When moving computers, review these settings
again. A company imported from ZIP starts with fresh owner-only defaults.

## Find business documents

Use library/templates, library/branding, library/policies and library/reference
for shared business material. You can add other folders and checkouts.
Click a folder name in Library to open your desktop file manager, or use
the adjacent Browse arrow to stay in Agent Office. In My work, a response
can include a text, CSV or Markdown file up to 128 KiB. The recipient's
files/ directory gets an M-numbered copy. The original stays in the message.

For business data, put ordinary CSV files in library/metrics/. Use the
header period,metric,value,unit,source and one observation per row such as
2026-11,Revenue,15231.56,USD,Shopify. A scheduled export can replace the
same file. To have employees prepare a report from known facts, start a
writing brief with @save/metrics alone on its first line. Request only CSV
in that format. The accepted draft appears under metrics/agent-office/.

## Furnish the office

Ask an AI employee in Talk to choose furnishings with "@decor Choose a layout
with plants". To set it yourself, post "@decor plants=lush cubicles=mixed
prints=on" on the Corkboard. Post "@decor default" to reset furnishings.

Try "@art desk Draw a sunrise" or "@art wall Design an aviation poster".
Use "@art desk auto Choose freely" to let this employee also change their
drawing in later replies. A successful one-time desk request ends that option.
Use "@art desk remove" or "@art wall remove" with the original employee.

Add JPEG or non-interlaced PNG files to library/art/ and ask "@art desk
photos Pick a favorite". Each image can be up to 2 MiB, 2048 pixels per
side and 3 megapixels. For online choices, put one caption and direct
image URL per line in library/art/sources.txt, separated by |. Use simple
Wikimedia Commons or images.unsplash.com HTTPS image links. Only an
explicit request like "@art wall web Choose a landscape" can fetch a
listed picture. The model sees titles only. Each pin saves a small copy.

## Add reference material

Clone a repository into library/brain, add a folder of notes to library/,
or put a file directly in desks/E-101/files/. Use ordinary, non-secret UTF-8
text. Ordinary reference files containing paths or URLs are notes. The
runner does not open those links. Hidden files, links and common secret files are excluded.

Ask an employee to find the shipping policy and cite its path. In Talk
or Assign they can use these read-only commands without a file grant.
Search results can be partial. Give an exact path when available.

    @tools/mail list
    @tools/mail find subject
    @tools/mail M-2
    @tools/files list library
    @tools/files find dispatch hours
    @tools/files "library/brain/West Coast/hours.md"#2

In a question, a writing brief or one of the four instruction files, refer
to @library/brain/README.md or @desk/notes.txt. A citation starting with
@desk/ is already inside that employee's files/ folder. Quote paths with spaces
like @"library/Stock rules.md". Use @guide/example/README.md for a file
inside tools/. Three files share 1,800 UTF-8 bytes of excerpts. For writing,
the owner shares the writer's named excerpts with the editor in the brief.
Use an excerpt that can be shared with everyone working on the assignment.

## Give work

Save a complete UTF-8 file in inbox/ using one of these example filenames.

- E-101 Question.txt asks that employee a question of up to 1,200 characters.
  Try "What is the delivery day in @library/brain/README.md?"
- E-101 Launch.task.md assigns an open-ended task to E-101. The employee chooses how to do it. Read the result in desks/E-101/files/.
- E-101+E-102 Notice.md sends E-101 a writing brief with E-102 as editor.
  Allow 4,000 characters including source excerpts. To save the accepted
  draft in the existing library/brain folder, put @save/brain alone on
  the first line. A new file appears under brain/agent-office/ after review.
  A local save leaves the Git index, history and remote untouched.

Use a connected employee. CLI plans and API profiles send the request and
relevant instructions and excerpts to the provider. A reply can start a
task. A manager can split a direct assignment across several direct reports.
Each follow-up gets a work ID in Progress. Save elsewhere then
move the complete file into inbox/. Two matching scans submit one request.
A change of name or trimmed text submits new work. Archive processed files
outside inbox/ before reaching 256 items. Keep the whole company folder
private, especially inbox/, which acts as the owner.

Open receipts/ for work IDs, failures, tool results and review outcomes.
Look in desks/E-101/messages/ for answers and files/ for drafts. Edits
to those copies leave the official evidence unchanged. Back up your local
edits and repositories separately from the app's company backup.

## Assignment files

Employees can save named text files during a direct assignment. Each save
or append creates a separate F-numbered copy in the employee's files/
folder. Source code and data get a .txt suffix here. Editing your local
copy leaves the recorded revision unchanged. Save your own changes under
a different name and reference that copy for new work.

For completed tasks, Progress and My work offer Download files (.zip).
It contains the final author's latest version of each named file under its
original name. Review code, spreadsheets and links before opening them.
The runner never starts a program or publishes a file just because it was saved.

## Use local tools

See library/reference/Agent Office.md or ask for @tools/help with a topic
such as files, hiring, code or plugins. Each lookup uses a model turn.
Talk allows six reads per reply. Assignments start with six tool results.
On Ollama and CLI plans, a distinct @tools/plan checkpoint after new
evidence can add six results at a time, up to 30 total.

In Supply Corner → Plugins, review an installed Codex or Claude skill and
its license. Select Copy grant and paste the whole line in the employee's
tools.txt or a rank file. To revoke, remove the line. Review changes
before copying a fresh grant. Requested instructions enter the model prompt
and history. This reader cannot run scripts, hooks or connected apps.

For ChatGPT's connected Shopify store, save a connected Codex CLI model
on an employee. Reopen Manage and check Shopify · Read only for this desk.
The employee can request store name, catalog counts, products, inventory
and aggregate sales. Unchecking stops active work. A rank or model change
removes access. This permission stays out of templates and ZIP imports.

In Assign, an employee can find coworkers with @tools/directory designer
or @tools/directory E-102. Ask for the next page with @tools/directory #2
designer on one line. A lookup shows the current roster and reporting
lines.

An employee can also ask a colleague for input during a task. For example,
@tools/ask E-102 When can the crew unload on Friday?
Use a quoted title to ask by role instead of choosing a specific colleague.
@tools/ask "Designer" Which size should the cover be?
The first AI job after excluding CEO is primary. Later jobs provide backup.
If you add Designer to your own roles, those questions go to My work.
Respond or skip there. Neither action grants approval.
The recipient sees the question and their own desk context. They can use
@tools/reference to check Library grants shared by both desks.
For example, put browse library/brain in both tools.txt files. Only the
overlap is available in a consultation. The question and each lookup
count toward the same tool limit. The colleague cannot use scripts or ask
another person.
The assignment stays with its original employee. Both desks get copies
under messages/ when the recipient takes the question and when they answer.
Keep credentials and anything employees should never share out of prompts.

For a specific @tools/reference grant in Assign, put one line
like read library/branding/voice.md in desks/E-101/tools.txt. The employee
may request that exact file with @tools/reference library/branding/voice.md.
If the result says partial, append #2 for the next page, then #3 and so on.
For a space in the path, use @tools/reference "library/Event plan.md"#2.
Each page is checked separately. Grant only documents that may be sent to
the assigned model. Each tool result can start another metered turn.

To share a Library subfolder through @tools/reference, review its contents
and add this line to the same tools.txt file.

    browse library/brain

This includes future files and nested folders, including Git working trees.
During Assign the employee can try these commands, one per turn.

    @tools/reference find dispatch hours
    @tools/reference list library/brain
    @tools/reference find "library/brain/West Coast" dispatch
    @tools/reference "library/brain/West Coast/hours.md"#2

A partial search can miss records. Try a smaller folder. Removing the grant
restricts @tools/reference. Ordinary @tools/files access and recorded
excerpts remain. A folder grant cannot run code or publish changes.

Custom JavaScript requires the sandbox described below.

Add tools/upcase.js or clone a repository with office-tool.js at its root.
For example, the entire file could be this JavaScript function body.

    return input.trim().toUpperCase()

Review the code, then add its exact lowercase SHA-256, one space and its
filename or folder name on one line in desks/E-101/tools.txt. For example,
after checking the code, run this from the company folder on Ubuntu.

    (cd tools && sha256sum upcase.js) >> desks/E-101/tools.txt

With local Ollama, use @tools/upcase.js hello on its own line in a question.
In Assign any connected model can request a listed script and receive its
result. The sandbox accepts a single string and returns one string.
No packages, host files or network. Linux x64 with
Bubblewrap, user namespaces and prlimit is required. A clone or code edit
never approves itself. Delete the approval line to revoke access.
`
