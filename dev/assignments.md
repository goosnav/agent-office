# Assigning work to an employee

A task starts with a request and a named person. A connected employee can work alone, choose how to answer and decide whether to request available tools. The harness owns identity, permissions, scheduling, context size, accounting, persistence and delivery. Instructions about how a particular business should operate belong in the company and desk files.

## Try it on desktop

1. Choose a live company. Open **Manage** for a person and check that a working Codex CLI, Claude Code, Ollama or API profile is selected. Local rules do no AI work.
2. Put a few facts in `library/branding/voice.md`. Choose **Assign**, enter “Suggest three headlines for our new exhibition. Use @library/branding/voice.md and explain your strongest choice.” Click **Assign now**. A selected group on the 2D plan receives one independent request per employee.
3. Open **Progress** for the person to inspect the returned text, model and usage. Find the same result in **My work** and in `desks/E-101/files/F-…-result.md`, substituting the employee number. The result can be a proposal, a question or an explanation of a limitation. Check its substance before relying on it.
4. For a separate editorial pass on a writing brief, choose **Request a review** when assigning. For structured stock calculations use **Tools → Inventory**. Only a deliberately published inventory workflow schedules inventory checks.

For unattended work choose **Play** on Home, keep the local runner on and save a UTF-8 request as `inbox/E-101 Opening copy.task.md`. The runner waits for two consistent reads and writes an intake receipt under `receipts/`. A repeated filename and body identify the same submission. Use a different filename for a new run. A plain `.md` addressed to one desk is a message. Treat write access to the inbox as owner access. The hosted browser edition has no desktop runner, local model or workspace access.

## Audit findings and design decisions

| Area | What went wrong | Current boundary |
| --- | --- | --- |
| Assignment | The everyday form opened a stock CSV, target and checking pair. The only alternative expected a writing brief and editor. | A direct request uses the task command. The user must explicitly choose a specialist workflow. No default CSV, pair, target, filename to prescribe or stock calculation enters the task prompt. |
| Shared code | File, validation and digest helpers lived in inventory. Ollama implicitly selected the inventory schema. | Shared helpers live in [records](../src/core/records.ts). The [Ollama adapter](../src/runner/ollama.ts) defaults to plain text. Inventory data and output rules live in the [inventory prompt](../src/runner/stockPrompt.ts) and the inventory workflow. |
| Employee context | A preset deliverable obscured who was doing the work. Long desk content could also crowd out a message. | [Task context](../src/runner/task.ts) preserves the complete request and budgets excerpts of relevant context. A short local conversation uses a smaller window. The scheduler yields to live messages and meetings at turn boundaries. |
| Follow-up | An answer to a manager could be filed with no chance to act on it. | An authorized manager can reconsider a direct task once after an answer. Permissions, evidence and budget are checked again. Managers choose how to respond. Additional interviews and delegation cannot recurse from that follow-up. |
| Reporting | A receipt could be mistaken for a correct or independently checked answer. | A completed task records a response. The provider receipt establishes usage. An external action needs a separate supported operation, its authorization and an outcome record. A model saying it sent something proves nothing. |

Existing inventory jobs and workflows retain their stored format. They have no job kind in older files. Direct tasks have kind `task`. The legacy reviewer field holds the human requester for these tasks. No reviewer turn is scheduled. General work uses the same durable employee, lease, ledger, file, recovery and ZIP paths as other work. See [task handling](../src/core/task.ts) and [scheduler](../src/runner/scheduler.ts).

## Company files and tools

Use `prompts/company.md` and `prompts/task.md` for common instructions. Use `desks/E-101/job.md`, `context.md` and `role.md` for this desk. Change these in an editor. The next call reads them again. The runner supplies identity, supervisor, role and other relevant staff subject to space. Private desk files stay separate. Keep secrets out of all content sent to a provider.

- Include up to three explicit references, such as `@desk/notes.md`, `@guide/manual.md` or `@"library/branding/House style.md"`. Together their source excerpts use up to 1,800 UTF-8 bytes. Partial reads are marked. A missing source stops the call before generation. Correct it and retry.
- For on-demand access, add a line such as `read library/branding/voice.md` to the employee’s `tools.txt`. The model sees paths and can request one with `@tools/reference library/branding/voice.md`. Grants are exact and checked again at use. Only the first twelve unique read entries are offered, subject to prompt space.
- [Reviewed code tools](integrations.md#desktop-folder-tools) use a SHA-256 pin per desk or an explicit shared pin for one rank. A clone can appear in the catalog without being executable. Up to eight scripts are offered. A model may return a single command such as `@tools/estimate.js 25`. The runner checks grants and source again and supplies the result to another metered turn. Local scripts require Node 24 on Linux x64 with Bubblewrap, user namespaces and prlimit. Approved document reads work without this sandbox.
- Each direct task allows up to three successful tool observations. Previous results are retained in task history. Only observations for the same assignee, profile revision and model are reused as context. The latest matching excerpt and cited sources must fit before another generation can start. A changed employee cannot inherit those observations. Desk authorization does not grant a shell, network access, mailbox access or permission to overwrite the company’s files.
- Any supported provider can request these mediated tools during **Assign**. Direct tool commands in **Talk** are local Ollama only. For shared delivery of independently reviewed writing, see [Library and Git review](integrations.md#approve-one-github-review-branch). General results are saved as text. They cannot execute arbitrary software, send a message or make a payment by claiming to do so.

## Limits and failure semantics

An assignment accepts up to 4,000 characters. The runner checks bytes against the available prompt window, so a long multilingual request can require a shorter brief. Each generation reserves 10,240 tokens and checks a maximum of 8,192 input tokens, 2,048 output tokens, 16,000 response characters and 90 seconds. The CLI can only report usage after generation. Reservation and cost estimates cannot guarantee a provider bill. A new continuation needs a fresh reservation.

Failures before generation use zero tokens. A failed call with a provider receipt counts actual usage. A missing receipt holds its reservation. Pausing interrupts the current lease and prevents late results from being applied. An in-progress model call can delay a message or meeting. Profiles wait during the initial startup grace period and after chat. There is no guaranteed first-reply latency. Check **Usage and reports** for the ledger and [company metrics](metrics.md) for separately maintained figures.

## Reproduce the checks

- `npm run check` exercises task independence, missing inputs, tool grants, revocation, changed profiles, budget rules, late output, restore, management follow-up, deletion, existing specialist workflows and the specification examples.
- After building, `npm run test:browser` exercises the desktop and browser surfaces. Its controlled responses test presentation and state transitions. They cannot demonstrate model capability.
- `npm run test:task-ui` and `npm run test:first-reply` use a real local Ollama employee with `llama3.2:1b`. The former deliberately fails a missing reference, restores the source, retries and compares fresh facts in the downloaded and desktop results.
- `npm run test:task` uses a signed-in Codex plan on a compatible Linux tool host. It spends allowance on one connection test and up to four employee calls. A new company reopens without a browser, a producer looks up a random guest code with an approved tool, and a cold restart checks the saved response against the venue, person and code. It fails if the tool is skipped. No invitation is sent.
