# Codex connection qualification

**Disabled for employee work.** On 27 December 2026, Codex CLI 0.172.0 on Linux x86-64 failed the [M1 dispatch requirements](roadmap.md). The installed CLI reported a ChatGPT sign-in. The runner environment had no `OPENAI_API_KEY`. We kept the login separate and made zero hosted inference calls. A sign-in alone does not qualify a connection.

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

## Why the gate stays closed

1. The installed stable `TurnStartParams` schema from `codex app-server generate-ts` provides an output schema. Neither the schema nor the observed request imposed a generated-token ceiling. Strict configuration rejected `max_output_tokens`, `model_max_output_tokens` and `max_turns`. The documented `tool_output_token_limit` applies to retained tool results. [Configuration reference](https://developers.openai.com/codex/config-reference/)
2. Strict startup rejected overriding the reserved `openai` provider for both request and stream retry limits. Four local requests say nothing about automatic retries or costs on the built-in hosted route.
3. Strict startup rejected `tools.allowlist`. With shell, search, goals, subagents, apps and plugins disabled, the outgoing tool list still included `request_user_input`. The adapter rejects server requests and unexpected tool events. The fixture issued no tool calls. File isolation, denial of writes outside staging, broker interception and employee permissions remain unqualified.
4. The interruption proves local protocol handling only. No hosted billing, usage after interruption, account binding, supported model identity or remote cancellation guarantee was established. [App-server protocol](https://developers.openai.com/codex/app-server/)

Use a qualified local profile for supported work. Before enabling hosted execution, repeat the [adapter checks](integrations.md) against a permitted model and account with enforceable request, token and tool limits. A direct API requires a separate authorized connection. Never reuse a CLI login token or silently switch providers.
