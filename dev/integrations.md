# Installation, agent harnesses and connectors

[Specification](README.md) / Integrations · AO-01–02, AO-08–12, AO-15–16

Use existing agent runtimes for model communication, coding tools, native authentication, session storage and streaming. Agent Office owns company obligations, authorization, evidence, scheduling and recovery. Do not build a second general-purpose coding agent.

## Install and connect

Target packaged builds for macOS on Apple silicon, Windows 11 x64 and Ubuntu 24.04 x64. This is a proposed support matrix. Publish tested OS, GPU, provider and model combinations with each release. Bring up the company browser and Logic without GPU acceleration, a developer checkout, API keys, a container engine or a hosted account.

1. Use a signed installer or verified package. Check disk, renderer and OS permissions. Create a writable application data directory separate from application files. Register optional background execution with the owner’s permission. A failed upgrade restores the prior working version and company snapshot.
2. Detect installed provider tools and report path, version, health, available models, login status, billing route and supported operations. Never execute provider binaries or hooks from an untrusted company file or working directory. Provide a guided official installation path and **Check again**. Require no manual editing of configuration files for a supported path.
3. Create a named provider profile on this runner for the operator’s account. A company owner explicitly binds a profile to a company and authorizes selected roles. Profiles can reuse one authorized login for many workers. Each company keeps separate sessions, working directories and tool grants. Sharing a provider login never shares a merchant login.
4. Distinguish **Signed out**, **Ready**, **Limited**, **Rate limited**, **Service offline** and **Unsupported version**. Explain what still works. Verify a harmless structured turn, session identity and resume before claiming readiness. Disclose any test charge in advance. An unsupported tool-capable model can still serve explicitly marked text-only duties.
5. On expiry, suspend affected dispatches and show one **Reconnect** action per profile with the affected workers. Keep unaffected providers working. Reauthenticate through the provider, verify the original account, workspace and scope, then continue safe work once. An account change requires explicit rebinding, invalidates pending approvals and cannot inherit prior session access. Rate limits trigger a shared backoff with a visible retry time.

An owner can inspect, restrict, disconnect and revoke connections. Store secrets in the provider’s supported store or the OS credential vault. Trusted adapters receive only the credentials needed for their own service. Never copy refresh tokens into prompts, employee files, process arguments, logs or company exports. Keep shell tools and model-controlled code outside the credential boundary.

## Adapter contract

| Operation | Required behavior |
|---|---|
| Probe and connect | Report versioned capabilities, authenticated account alias, local or hosted route, supported modes, billing, limits and repair steps. |
| Start or resume | Accept scoped charter and work context, workspace ID, restrictions, usage envelope and optional exact native session reference. Persist the binding before accepting effects. |
| Observe | Normalize session started, progress, tool request, permission request, evidence, usage, rate limit, checkpoint, completion, interruption and failure. Redact content before retention. |
| Intervene | Queue a message, interrupt a turn, deny a tool, cancel work and confirm shutdown. Expose unsupported functions. Do not claim an interruption succeeded before acknowledgment or fencing. |
| Close and recover | Preserve the session when supported. Release process and workspace leases, record unresolved actions and return a recoverable checkpoint. |

Use a versioned event envelope with company, employee, work, attempt, native event ID or stream offset, sequence, timestamp, type and typed payload. Deduplicate repeated frames. Malformed or unknown permission requests fail closed. Treat a model’s final text and a successful process exit as proposals for verification.

### Provider mapping

The following are integration starting points checked on 27 December 2026. Pin and test concrete versions at implementation time. The installed runtime and the provider’s current terms determine available modes. The interface examples below still require explicit permission settings.

| Route | Connection | Execution and continuity |
|---|---|---|
| Codex | Start the official `codex app-server` over private stdio. Initialize the protocol, inspect `account/read` and use `account/login/start` with the supported browser or device flow. Await completion. Offer user-owned API credentials for automation. | Use `thread/start`, persist `thread.id`, then `thread/resume` and `turn/start`. Surface approval and interrupt events. For scheduled CLI work support `codex exec --json` and `codex exec --json resume <SESSION_ID>`. Verify restored roots, sandbox, tools and model before continuing. |
| Claude Code | A user may sign into the unmodified CLI in its own native flow where permitted. Detect with `claude auth status` and guide to `claude auth login`. For embedded Agent SDK use the customer’s API key or supported cloud provider. Never offer an imitation Claude.ai login or route a third-party service through subscription tokens. | Prefer the official Agent SDK for programmatic tool permissions, streaming and cancellation. For eligible local CLI execution support `claude -p --output-format stream-json --verbose`. Record `session_id` and use the SDK’s `resume` or CLI `--resume <id>` in the matching workspace. |
| OpenCode with local inference | Select a local engine and installed model. For example, detect Ollama on loopback, list available models, show disk and memory requirements, then test structured output and tool use. A local model requires no cloud login. Downloads require an explicit choice. | Where supported use `opencode run --standalone --format json --model <provider/model>` and resume with `--session <id>`. Isolate configuration, home and session data. Explicitly restrict external directories, tools, plugins and outbound traffic. |

**Local-only mode** pins the engine endpoint and model identity. Block remote inference, fallback, telemetry, external embeddings and remote helper models. Test with the network disabled. Distinguish local inference from network access by separately authorized business connectors. Offer a fully offline mode that disables those too. If the machine cannot run the model, offer a smaller installed model or stay paused. Never switch to a paid provider on failure.

**Provider limitations.** Do not infer permission to use a hosted API, background automation or a computer-use model from an interactive subscription. Use only supported, user-authorized modes. Preserve native login options where required. If a provider cannot enforce tool isolation or expose reliable cancellation, restrict it to a contained workspace with no direct live access, or mark that duty unavailable. Show costs as estimates when the provider does not report exact charges. Normalize cumulative session counters into per-turn deltas without counting previous runs twice.

## Resuming the right employee

Key a native binding by company, employee, workstream, provider, profile identity, runner, workspace and permission context. Keep the native ID and compatible adapter version locally. Serialize writers to a single thread. Never select the last global conversation, even when only one employee seems active.

1. Reconcile attempted external actions first. Acquire the employee lease. Check the current charter, tool allowlist, model, working directory, account, source revision and access to the exact native thread.
2. If compatible, resume by ID and supply changes since the saved checkpoint. If unavailable, expired, unsafe to reuse or on another machine, create a linked session from [portable memory](runtime.md). Include open commitments and the next safe step. Show **Resumed** or **Rebuilt from checkpoint** and the reason.
3. If a required source is missing, leave the assignment blocked with **Reconnect source**. Never turn a request to recover context into a rerun of a purchase, release or message.
4. If the owner changes providers, show which data would leave the current boundary. Require permission for the new route. Transfer verified work and instructions only. Leave the old transcript in its original trust boundary.

## Business connectors

**Coding.** Let the owner attach a repository or local folder, choose allowed paths and define a test command and delivery rule. Give independent workers separate worktrees or sandboxes. Record base revision, patch, produced files, test command, exit status and output. Require a fresh check against the intended target before merge or deployment. Remote writes, secrets, startup hooks and deployment rights are separate grants. A passing test alone cannot authorize a push.

**Shopify.** Configure a named store connection. Show its canonical shop identity, environment, granted scopes and expiry. Use the supported merchant installation and authorization flow for the app’s distribution model. Keep a shared app secret on a trusted backend, never in a distributed desktop binary. For an eligible owner-operated server app use its supported credentials. For scheduled work use the appropriate expiring offline access with serialized renewal. If the integration needs a backend, disclose it during setup. No account-wide password collection.

- First read path uses a pinned Admin GraphQL API version, `read_inventory` and a selected inventory level. Record item, location, named quantity, value and timestamp. Require only additional scopes actually needed for discovery. Missing data never means zero.
- First write path updates only an explicitly selected draft product’s title. Request `write_products` when needed. Verify the shop, product, status and prior title at decision and dispatch. Use `productUpdate`, inspect transport errors, GraphQL errors and `userErrors`, then query the saved value. Do not publish, change price or touch unrelated fields. If a safe conditional update is unavailable, show the remaining race and require supervision or decline.
- First live test runs against a development store. Test mode must never resolve to production. Moving to an authorized real shop requires a new binding and explicit activation.

**Computer use.** Integrate OpenAI’s documented computer-use tools and Anthropic’s computer-use tool through distinct versioned adapters. Use an existing supported driver or reference environment where appropriate. The application supplies the isolated browser, VM or supervised host, enforces consent, checks each proposed operation and returns observations. CLI credentials and API entitlement are separate. The [action rules](actions.md) apply inside each driver as well as at the connector boundary.

### Primary references

- OpenAI [App Server](https://learn.chatgpt.com/docs/app-server), [non-interactive execution](https://learn.chatgpt.com/docs/non-interactive-mode), [authentication](https://learn.chatgpt.com/docs/auth) and [computer-use integration](https://developers.openai.com/api/docs/guides/tools-computer-use-integration)
- Anthropic [CLI](https://code.claude.com/docs/en/cli-reference), [programmatic use](https://code.claude.com/docs/en/headless), [SDK sessions](https://code.claude.com/docs/en/agent-sdk/sessions), [credential rules](https://code.claude.com/docs/en/legal-and-compliance) and [computer use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
- OpenCode [commands](https://opencode.ai/docs/cli/commands/), [local providers](https://opencode.ai/docs/providers/) and [permissions](https://opencode.ai/docs/permissions/)
- Shopify [access tokens](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens), [organization-owned apps](https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant), [inventory levels](https://shopify.dev/docs/api/admin-graphql/latest/objects/InventoryLevel) and [product updates](https://shopify.dev/docs/api/admin-graphql/latest/mutations/productUpdate)
