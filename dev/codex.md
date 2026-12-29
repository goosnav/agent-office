# Codex CLI connection evidence

## Owner-selected full computer access · 28 December 2026

The [local grant](../src/runner/nativeAccess.ts) lives in the runner’s state directory. The desktop process reads it at startup and checks for removal before dispatch. A browser command, saved profile, backup or role cannot set it. The store checks the local creation record and budget rules. The grant covers original working companies, including new companies made from templates. Keep the host isolated from untrusted templates and data. See [setup and revocation](../docs/launch.md#full-computer-access).

In this mode the runner starts [Codex](https://developers.openai.com/codex/cli/reference/) with `--dangerously-bypass-approvals-and-sandbox` or [Claude Code](https://code.claude.com/docs/en/permissions) with `--permission-mode bypassPermissions`. The OS account and mandatory provider policies still apply. No owner grant is inferred from a provider response. Claude’s reported mode and tool set must match. The setting changes shell and file access, retains the configured account and leaves unrelated hooks, automatic plugin loading and unverified provider events disabled. A failed receipt can follow an actual file change. Neither validation nor the company approval ledger can prevent or roll back independent shell activity.

**Linux verification.** `AO_CODEX_FIXTURE=1 AO_CLAUDE_FIXTURE=1 node --import tsx --test tests/native-{access,codex,claude}.test.ts` checks local opt-in, revocation, import isolation and both installed CLIs. Full-mode tests use an offline outer namespace, synthetic provider streams and throwaway files outside the numbered company. They exercise real filesystem operations without using subscription credit. The paid-plan trial below tested the ordinary Codex company profile.

## Direct work in a company folder · 28 December 2026

For ordinary desktop chat, owner email, independent assessments and non-connector tasks, the runner gives Codex the actual numbered company as its working directory on Linux and macOS. This includes work delegated to a colleague. It resolves the company identity from the store and checks the employee’s files directory before invoking the CLI. No special user syntax or per-file grant is necessary. Native reads can inspect source trees, desk copies and mail. Keep all provider-private information outside the company directory. A company is the sharing boundary.

Without a machine grant, the [permission profile](https://developers.openai.com/codex/permissions/) gives the shell read access to the company and write access to that employee’s files directory. It excludes common credential paths, hidden entries and permission records. It blocks shell networking. Approval prompts are disabled. The profile leaves the rest of the computer outside that grant. These filters cannot detect sensitive contents in ordinary files. A command can change a working copy before interruption. Review drafts before retrying. Only the runner can register a delivery or approve an external action. Native commands never change the recorded original.

This is one ephemeral CLI invocation with multiple model exchanges as needed. The runner accepts paired shell or file events and a verified final answer. It records cumulative input and output once, the native step count and an optional room cue from a successful command. It does not put shell commands or results in the office transcript. The cue helps animate visits, and is not proof of the contents of a file. Limits are 90 seconds, 1 MiB of CLI output, 128 completed tool steps, 262,144 input tokens and 16,384 output tokens in the aggregate receipt. Token checks are after generation. Single-request limits still govern connection tests, structured reviews, consultation responses, meetings and explicit budgets covering plans. The latter keep the office file reader. Windows also uses that reader.

**Live check.** On Linux with Codex 0.172.0 and GPT-6.1 Terra, `AO_TRIAL_NATIVE=1 npm run test:company-read` sent a new executive an internal email about a randomly named file under Library/References. Only the file contained the random intake reference and the business description. A follow-up question included neither the path nor the reference. The executive answered correctly and wrote the reference at his desk in two native steps. We reopened the company, checked the file and validated one receipt for 17,025 input and 257 output tokens. A separate connection test used 3,217 input and 15 output tokens. No API fallback or external delivery was involved.

**Isolation check.** `AO_CODEX_FIXTURE=1 node --import tsx --test tests/native-codex.test.ts` runs the installed CLI against a synthetic loopback response stream with no login. It exercises the real filesystem and shell, including denial of a neighboring company through a symlink, private and hidden files and a second employee’s write access. macOS still needs an on-device check.

## Subscription text turns · 27 December 2026

The desktop wizard and Server Rack support the installed Codex CLI with [ChatGPT sign-in](https://developers.openai.com/codex/auth/). A native connection has a separate identifier from OpenAI API billing. No browser credential, provider access token or company file goes into the account check. The runner uses the official client’s account and allowance methods over private stdio. It checks the installation, version and an opaque binding to the reported account and workspace before sending the task. It declines an API login, unknown quota, exhausted window, changed binding or spend stop. An account switch between that check and generation cannot be ruled out. Keep the intended account signed in during work.

On Ubuntu x64 with Node 24.21.0, Codex CLI 0.172.0 and no API key supplied, `npm run test:plan` launched the built desktop service on a temporary company root and drove Chromium through the actual wizard. Discovery selected Codex. The explicit connection test returned the requested JSON and reported 3,344 input and 15 output tokens. The account reported a 10,080-minute window with allowance remaining.

The independent inventory run used random synthetic data and a duplicated purchase order. The analyst reported 22 on hand and 6 incoming against 31 required. The reviewer independently returned the same three-unit shortage. We read the CSV and review back from separate employee folders. The CLI reported 3,556 input and 62 output tokens for the analyst and 3,588 input and 71 output tokens for the reviewer. No procurement action was requested or submitted.

[The text adapter](../src/runner/plan.ts) starts one ephemeral `codex exec --json` process per generation with an empty scratch directory, a limited environment, read-only sandbox, user config and project instructions excluded and tool features disabled. The task goes over stdin. It accepts one text result with measured usage and checks the required schema and business rules. An unexpected event or tool cannot authorize an effect. A separate process test verifies cancellation, installation and login changes, exhausted allowance and scratch cleanup. It uses a disposable executable and no real account.

One launcher invocation is the enforceable unit. CLI overhead counts in full. Plan usage is tracked by default. When the owner includes plans in company token limits, a [direct assignment](assignments.md) reserves 10,240 tokens per call, including each continuation. Other covered plan turns reserve 8,704. Accept up to 8,192 input tokens plus up to 2,048 output for direct assignments, 200 for stock or 512 for other work. Approved office tools run separately in the runner. Limit process output to 128 KiB, connection tests to 60 seconds and employee turns to 90 seconds or the earlier work deadline. Reject oversize completions and keep reported usage. Missing receipts stay visible and hold capacity where limits apply. The output check occurs after generation. Neither CLI internals nor account-level credits can be capped this way. [Plan billing](https://developers.openai.com/codex/pricing/) remains with the subscriber.

## Separate experiment with persistent sessions and tools

The broader [M1 dispatch requirements](archive/roadmap-1.3.md#m1--an-employee-finishes-a-job) remain open. The earlier app-server experiment below used a private synthetic endpoint and zero hosted calls. Its results apply only to that adapter.

## Reproduce the check

Use Node 24.21.0 and Codex CLI 0.172.0 in the same executable directory on Linux. From the repository root with developer dependencies installed, run

```sh
AO_CODEX_FIXTURE=1 node_modules/.bin/tsx --test tests/codex.test.ts
```

The flag selects two extra tests. It cannot enable employee dispatch. The [adapter](../src/runner/codex.ts) accepts only a listening in-process IPv4 loopback server and an abort signal. The [test fixture](../tests/codex.test.ts) supplies synthetic Responses events. The real CLI runs under a fresh home with private stdio, a minimal environment, shell and plugin features disabled, no account and one read-only directory per role. The adapter checks the returned model, provider, version, working directory, sandbox and approval mode before each turn. It deletes the temporary home and bindings on exit.

Each run allows four fixture responses at most, an eight-second deadline and 512 KiB of stdio output per process. The fixture refuses requests larger than 64 KiB. The test provider sets request and stream retries to zero. These bounds keep the local experiment finite. They cannot place a hard spending limit on a hosted account.

## Results

The three tests passed, including the expected failures of unsupported settings. The model name `office-synthetic` denotes a local fixture. All inventory results and usage counters below came from the fixture. The CLI supplied the actual thread IDs, turn IDs, lifecycle events and cancellation.

| Check | Observation |
| --- | --- |
| Private connection | The app server accepted initialization. `account/read` returned no account and required no OpenAI authentication. The test server saw no authorization or cookie headers. |
| Continuity | The adapter saved a distinct native thread UUID per role before starting work. Two fresh app-server processes resumed the exact saved threads. All four turn IDs differed. |
| Structured evidence | A count of 23 against 31 with 3 incoming yielded 5 for both roles. With 8 incoming the resumed preparer yielded 0. Code checked each parsed result against the source numbers. |
| Metering | Each completed turn reported 101 input tokens including 9 cached, and 36 output tokens including 7 reasoning. The adapter used the last response counters for this one-request fixture. |
| Cancellation | The fixture held the fourth response open. The app server acknowledged `turn/interrupt`, reported an interrupted turn and closed the HTTP connection. No usage arrived for that call. Its usage remains unknown. |

## Why the persistent tool route stays closed

1. The installed stable `TurnStartParams` schema from `codex app-server generate-ts` provides an output schema. Neither the schema nor the observed request imposed a generated-token ceiling. Strict configuration rejected `max_output_tokens`, `model_max_output_tokens` and `max_turns`. The documented `tool_output_token_limit` applies to retained tool results. [Configuration reference](https://developers.openai.com/codex/config-reference/)
2. Strict startup rejected overriding the reserved `openai` provider for both request and stream retry limits. Four local requests say nothing about automatic retries or costs on the built-in hosted route.
3. Strict startup rejected `tools.allowlist`. With shell, search, goals, subagents, apps and plugins disabled, the outgoing tool list still included `request_user_input`. The adapter rejects server requests and unexpected tool events. The fixture issued no tool calls. File isolation, denial of writes outside staging, broker interception and employee permissions remain unqualified.
4. The interruption proves local protocol handling only. No hosted billing, usage after interruption, account binding, supported model identity or remote cancellation guarantee was established. [App-server protocol](https://developers.openai.com/codex/app-server/)

For local code tools use an approved local profile. Before enabling persistent hosted tool execution, repeat the [adapter checks](integrations.md) against a permitted model and account with enforceable request, token and tool limits. A direct API requires a separate authorized connection. Never reuse a CLI login token or silently switch providers.

## Continuity and live regression tests · 28 December 2026

The executable adapter asks for the final message separately using `--output-last-message`. A status note, reasoning item or checklist update can precede the final text. Only a verified answer can propose an office action. The adapter retains valid usage on rejected output and distinguishes missing counts, interrupted output, mismatched final text and unsupported events. Provider diagnostics are never copied verbatim to a company.

The [assignment checkpoint](assignments.md#independent-work-and-continuity) is provider independent. Codex can [resume a native session](https://developers.openai.com/codex/noninteractive/) but a native session retains its own history and settings. The runner keeps the work record in the company and uses a fresh isolated process per generation. It does not activate a native goal, open the user's latest thread or persist an employee as a background Codex process.

These checks used a signed-in Codex plan with GPT-6.1 Terra on Linux. All used disposable companies and reopened the store between turns.

- `npm run test:briefing` started two workers from a purpose and charters. Both chose, created and completed work without an owner assignment.
- `npm run test:initiative` exercised a chat assignment, a peer handoff and a separate company-wide email decision. `npm run test:personnel` exercised actual staffing proposals with owner approval in the disposable company.
- `npm run test:company-read` read a new reference from a working tree. The file changed before the manager's assignment. He identified 18 duplicate cases out of 60 and assigned separate work to two reports. Both completed. Set `AO_TRIAL_SHOPIFY=1` only for the opt-in live store-name check on the intended Goosnav account. That run included ten employee turns with 37,282 input and 604 output tokens plus a 3,219 input and 15 output connection probe. The other Shopify queries have protocol tests only.
- `npm run test:continuation` checked seven random lot codes in order. A first trial blocked on malformed multi-line output. After adding format recovery, the rerun finished in 14 employee generations (54,754 input, 389 output) plus a 3,219 input and 15 output connection probe. These counts describe individual trials. Generated tool choices, timing and usage vary.

## Claude Code file access · 28 December 2026

Without a machine grant, eligible Talk and Assign requests use [Claude Code](../src/runner/claudePlan.ts) with sandboxed Bash on Linux. This path is limited to personal plans on the tested CLI version 2.1.321 with system Bash, bubblewrap and socat. Other installations, managed policies, oversized or unsupported directory trees and all-model token limits keep the [office file reader](../src/runner/companyFiles.ts). We have no equivalent native isolation test for macOS.

The [workspace policy](../src/runner/claudeWorkspace.ts) grants read access to the selected company folder and system runtime. Commands start in a disposable directory with a separate home. Hidden and private names, links, special files and the permissions directory are masked when the turn starts. Keep secrets outside company folders. Native commands can read ordinary files without the office reader’s content checks. Changing the folder during a turn can invalidate the initial list of exclusions. Changes to company records and deliverables still go through office commands.

The CLI uses `dontAsk` with no permission prompts and a maximum of eight model turns. Bash must stay sandboxed. Its network allowlist is empty. We leave built-in Read, Glob and Grep disabled because [Bash sandboxing](https://code.claude.com/docs/en/sandboxing#tools-and-programs-that-run-outside-the-sandbox) does not cover them. [Managed settings](https://code.claude.com/docs/en/managed-settings) can override command line settings, so the runner checks for local policy and excludes [organization-managed plans](https://code.claude.com/docs/en/server-managed-settings).

Run `AO_CLAUDE_FIXTURE=1 node --import tsx --test tests/native-claude.test.ts` on Linux. The [fixture](../tests/native-claude.test.ts) runs the installed CLI and a synthetic model endpoint inside an offline namespace. It checks a successful Library read and blocked access to a sibling company, credentials, protected records, writes and a loopback server, including when the synthetic tool request asks to leave the sandbox. It also checks shell startup files, user hooks and managed configuration. No account, real company, network service or paid model is used.
