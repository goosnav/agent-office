# Native sessions and business integrations

[Baseline 1.3 requirements](archive/requirements-1.3.md) / Integrations · AO-01–02, AO-08–12, AO-15–16, AO-22–25, AO-30–32, AO-35–38, AO-41–42

The desktop connections below describe the existing bounded execution paths. Production Codex uses an ephemeral session and Claude Code disables persistence. New native employee work should use an exact provider session ID, the employee’s authorized environment and the provider’s own tool interface. Office supplies company operations such as assigning, submitting and approving work. Qualify tools, plugins, steering and restart for each provider independently. [Current capabilities](agent-runtime-audit.md#provider-access) · [Adapter choices](session-recovery-plan.md#adapter-choices)

The desktop runner supports [text connections](#desktop-text-connections--27-december-2026), [outside email](#desktop-outside-email), [signed local events](#signed-local-events), [limited local tools](#desktop-folder-tools) and [an owner-approved Git review branch](#approve-one-github-review-branch). The installation, broad harness and business connector contracts describe the intended support matrix. Check [release evidence](progress.md) for tested combinations.

An employee has a name, job and history. An AI employee also has an execution profile. A human employee receives work through **My work** and requires no model. In one company the CMO can use an API while a maintainer uses Codex, a reviewer uses Claude Code and an analyst runs OpenCode with a local model. They exchange assignments and verified files without sharing transcripts, secrets or a common provider.

## Install and connect

Target packaged builds for macOS on Apple silicon, Windows 11 x64 and Ubuntu 24.04 x64. This is a proposed support matrix. Publish tested OS, GPU, provider and model combinations with each release. Bring up the company browser and Logic without GPU acceleration, a developer checkout, API keys, a container engine or a hosted account.

1. Use a signed installer or verified package. Check disk, renderer and OS permissions. Create a writable application data directory separate from application files. Register optional background execution with the account owner’s permission. A failed upgrade restores the prior working version and company snapshot.
2. Detect installed provider tools and report path, version, health, available models, login status, billing route and supported operations. Never execute provider binaries or hooks from an untrusted company file or working directory. Provide a guided official installation path and **Check again**. Require no manual editing of configuration files for a supported path.
3. Bind a named connection in the **Server Rack** to this company and permitted roles. Many profiles may reuse one authorized connection. Each company keeps separate sessions, working directories and tool grants. Sharing a provider login never shares a merchant login.
4. Distinguish **Signed out**, **Ready**, **Limited**, **Rate limited**, **Out of credit**, **Billing blocked**, **Service offline** and **Unsupported version**. Show the duties each route can actually perform. Disclose any test charge in advance. A text-only model may serve a writing duty if the assignment requires no other capability.
5. On expiry, suspend affected dispatches and show one **Reconnect** action per connection listing all affected employees. Keep unrelated work running. Reauthenticate through the provider, verify the original account, workspace and scope, then continue safe work once. An account change requires explicit rebinding, invalidates affected pending approvals and cannot inherit prior session access. Temporary throttles trigger a shared backoff with a visible retry time. Distinguish exhausted balances and policy restrictions before scheduling any retry.

## Desktop text connections · 27 December 2026

The [wizard and rack](../docs/launch.md#choose-an-ai-source) share local discovery and one explicit synthetic connection test. Prefer a signed-in ChatGPT Codex CLI, then a verified Claude Code plan, then local rules. Ollama and each separately billed API remain selectable. A CLI signed in using an API key cannot qualify for a subscription connection. No login, model invocation or automatic billing change occurs during discovery.

- **Codex CLI** uses the native status command, account and allowance reads and [native workspace execution](codex.md). Stop when a reported window is full or the account cannot be verified. The OS user's existing login stays in the CLI.
- **Claude Code** uses the installed unmodified CLI and its own sign-in. Require first-party Claude.ai subscription evidence and account identification. Use [sandboxed Bash](codex.md) for eligible Linux personal accounts in the ordinary company profile. The fallback runs one text turn with native tools disabled. Both paths disable session persistence. Put any JSON schema and the task on stdin and validate the result. Do not collect OAuth credentials or broker another person's usage. Follow [Anthropic's conditions](https://code.claude.com/docs/en/legal-and-compliance) including commercial terms where applicable. Managed policy may change native behavior. Check managed installations independently. [Plan usage](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) can include extra charges enabled on the account. Linux detected 2.1.321 signed out. Response parsing and verified plan selection have fixture evidence only.
- **Direct APIs** use HTTPS to the fixed OpenAI Responses and Anthropic Messages endpoints. Discovery filters supported text models. A ten-minute grant ties a successful test to the owner session, credential mode and model. Bind the key only on a committed company command. A pasted credential stays in runner memory and a changed environment key requires reconnection. Persist a keyed binding instead of the credential. Reject redirect, tool, refusal and incomplete responses. Offline protocol and scheduler tests cover this route. Live paid API verification remains open.

The provider receives submitted work and relevant excerpts. Supported CLI plans can inspect the company with a scoped shell. An owner can grant [full computer access](../docs/launch.md#full-computer-access) to a dedicated runner for native work. Unrestricted shell actions bypass the controls on the office’s own approval and integration paths. Other routes use [company tools and reads](assignments.md#reading-company-files). An Ollama employee can use a [separately approved local tool](#desktop-folder-tools) in Talk on a supported machine. The existing scheduler can ask for text and structured decisions, validate them, commit permitted internal handoffs and produce desk files. Each turn starts fresh with bounded company context. This does not qualify native session resume, unrestricted manager tools, creative time, computer use or guaranteed provider charges. Account, model and installation changes require a fresh test. Change the binding version for incompatible adapter revisions. Portable templates and review copies grant no execution rights.

## Connected tools on desktop

The Tools catalog can show installed Claude Code and Codex plugin skills. A reviewed skill can be pinned to a desk or rank. The employee reads the approved instructions through the runner. Scripts, hooks and services included with a plugin gain no permission from that pin.

For a connected Codex plan, **Manage → Shopify · Read only** gives one employee a separate ChatGPT Shopify connection. The runner allows four fixed queries for the store name, a small product sample, aggregate catalog counts and 30-day aggregate sales through yesterday. Access depends on a connected, enabled Shopify app. No customer records, arbitrary GraphQL requests or writes are available. Changing the employee model or rank, removing the connection or importing a ZIP requires a new grant. Keep the intended store and Codex account active.

## Desktop outside email

An owner can configure one company per runner for authenticated SMTP. In a working desktop company, open **My work → Approvals → Approval rules & email setup**. This shows the company ID, the path to `PRL.csv` and the sender if configured. Set the following environment variables for the launcher or runner, then fully quit and restart the runner. Reloading the browser leaves the existing process and its environment in place.

| Variable | Value |
|---|---|
| `AO_SMTP_COMPANY` | The exact working company UUID shown in setup |
| `AO_SMTP_HOST` | The sending server’s hostname or IP address |
| `AO_SMTP_PORT` | `465` for TLS on connection or `587` for mandatory STARTTLS |
| `AO_SMTP_USER` and `AO_SMTP_PASS` | Account login and password supplied to the runner |
| `AO_SMTP_FROM` | One bare sender address authorized for that account |

Keep credentials out of company folders, prompts, model calls, exports and command arguments. The [launcher](../launcher/main.go) passes these six settings to the desktop runner. The [transport](../src/runner/smtp.ts) requires authentication, TLS 1.2 or higher and certificate verification. The displayed sender confirms local configuration only. Opening setup and reviewing a draft make no SMTP connection.

The [approval workflow](actions.md#company-approval-rules) accepts one bare recipient address, a single-line subject up to 180 characters and plain text up to 4,000 characters. It binds the sending service, sender, proposal, reviewers and rule file. Reviewers see the proposed content through their configured models. No attachments, HTML, outside copies or remote content fetching are supported.

After unanimous approval, the runner prepares a single-use authorization for the exact message and account. It expires in five minutes. The underlying review has a separate 24-hour lifetime. The runner consumes the authorization and records the attempt before connecting. On an uncertain result, [inspect the sending account](communications.md#outside-email-today). The [loopback SMTP tests](../tests/smtp.test.ts) cover both ports, rejection and duplicate prevention. They establish no delivery to an outside mailbox.

## Signed local events

A local integration can start one or more direct assignments on the desktop runner. For example, when a parcel ships, one employee can update the project record while another checks for exceptions. The owner chooses the employees and instructions. The sender supplies only the event ID, topic and observations. Each employee still runs under their own model, permissions and approval policy. Treat event text as untrusted data. Keep credentials and sensitive material out of the text and IDs, which enter company history.

**Set up the sender.** Use Node 24 from the extracted package root or checkout. Replace the example company folder and choose a new private key path in a private directory outside every workspace and repository. The [sender](../scripts/office-event.mjs) creates the key once and prints only the public configuration.

```sh
COMPANY=$(cat /path/to/company-001/.company-id)
KEY="$HOME/.dispatch.pem"
node scripts/office-event.mjs init --company "$COMPANY" --source dispatch --topic shipment --key "$KEY"
```

**Review the public JSON.** Keep its company UUID, source and public key. Edit the `duties` array. For each duty choose a distinct `id`, the matching `topic`, a named `owner` such as `E-101`, the reviewed `profile` number from that employee’s current `profile-N.md`, and a `brief` of up to 4,000 characters. Only the brief can select Library references. Allow 1–64 duties. Source, topic and duty names start with a lowercase letter and use lowercase letters, digits and hyphens, up to 48 characters. Optionally set `maxPending` to limit unfinished assignments from this source (1–1,024, default 64).

Save the reviewed configuration as a regular file at `permissions/events/dispatch.json` inside the company. Use the source name as the filename. Remove the file to revoke future requests. Review previously accepted work separately. After changing an employee profile, review its duties before updating the pinned number.

**Send an observation.** Activate the company and connect its employees. Use `--port` if the local runner uses a different port. This queues real work and can consume model usage.

```sh
printf '%s' 'Parcel 42 shipped' | node scripts/office-event.mjs send --company "$COMPANY" --source dispatch --topic shipment --key "$KEY" --id shipment-42
```

Check **Assignments** and each employee’s `desks/E-101/messages/W-1-event.json` using the actual employee and work numbers. One database transaction records the receipt and all matching assignments. Acceptance does not guarantee completion or exactly-once effects in another system.

| HTTP result | Sender action |
| --- | --- |
| 201 | All matching assignments queued. Record the delivery count. |
| 200 | Existing receipt. No new work, including after restart or route changes. |
| 403 | Check the binding, signature, sender clock and local permission file. |
| 409 | Check for a reused ID with different content, a stopped company, all-hands break, unavailable employee or changed profile. No partial delivery. |
| 422 | No duty matches this topic. Review the source configuration. |
| 429 | Let outstanding work drain before retrying. |
| 503 or missing response | Retry later with the same ID, topic and exact text, including line breaks. |

**Wire format.** POST to `http://127.0.0.1:43851/api/events/<company-uuid>/<source>` from a local process. Browser requests, cookies and authorization headers are refused. Send uncompressed UTF-8 JSON of at most 16 KiB with exactly `id`, `topic` and `text`. Use a stable ID per company and source, 1–96 ASCII letters, digits, dots, underscores, colons or hyphens starting with a letter or digit. Text must be nonblank and at most 4,000 characters.

Set `Content-Type: application/json` and `X-Office-Timestamp` to whole Unix seconds within five minutes of the runner clock. Sign the UTF-8 prefix `agent-office-event-v1\n<request-path>\n<timestamp>\n` followed by the original body bytes. Each `\n` represents one LF. Use Ed25519 and put the Base64 signature in `X-Office-Signature`. The permission file uses a Base64 SPKI DER public key. Re-sign retries with a fresh timestamp. Keep this endpoint on loopback.

## Server Rack · Connections

**Current desktop controls.** Configure model connections and the [shared token and hiring limits](actions.md#token-and-hiring-limits) in Server Rack. API planning rates estimate costs for each new turn. A CLI subscription uses its own provider allowance. The following connection management table is the broader design target.

The rack in Office and Floor and the Connections page in Logic open the same searchable list. Separate model accounts, business services and local engines. A row shows alias, provider, environment, masked identifier, scope, health, expiry, last use and affected employees. Restrict credential management to the account owner. Employees discover only capabilities granted to them. Even an AI CEO cannot retrieve the keys.

| Operation | Contract |
|---|---|
| Add and test | Choose native sign-in, paste a key in a protected field or select a local endpoint. Verify the intended provider, endpoint, account, environment and available scopes. Show unknown properties explicitly. Never send a saved key to a newly entered URL. |
| Bind or rename | Assign a stable connection ID. Grant specific roles or employees use for defined purposes. Renaming a label never edits credentials, grants, jobs or model settings. |
| Rotate | Stage and test a new secret against the same service and identity. Atomically activate its version and refresh trusted clients. On failure keep the working version where possible. If the provider invalidates it first, pause affected work. |
| Disable, revoke or remove | Preview dependencies. Block subsequent calls immediately, invalidate cached access and reconcile in-flight effects. Report local disconnection and provider-side revocation separately. Provide provider instructions when remote revocation is unavailable. Preserve the audit ID. |

Use the provider’s supported credential store or OS vault. Persist only opaque references and safe metadata in company records. Keep raw secrets out of model input, process arguments, worker environments, screenshots, logs and exports. Never add a pasted key to application history. Resolve each secret inside the trusted adapter at use time. Record who changed or used a connection, which version and for which work. Rebind imported references before use.

## Execution profiles and staff changes

Version profiles by harness, rack connection ID, model and revision, permitted data classes, reasoning setting, required tools, context and output limits, time, spend and allowed alternatives. Pin the resolved version per attempt. The user can override a default for one employee and work class. Editing a shared profile previews everyone affected. An employee may request a downgrade for its current step within the user’s approved range. It cannot raise model class, reasoning effort or spend.

- **Task difficulty** selects a company preset. For example, Routine uses a short bounded turn and deterministic checks. Critical permits a larger budget and requires an independent reviewer. Resolve the preset to actual settings before dispatch. A worker cannot raise its own limits by reclassifying work.
- **Reasoning** exposes only supported settings for the active model. For compatible direct APIs map to OpenAI Responses `reasoning.effort` or Claude Messages `output_config.effort`. Show **Provider default** where control is unavailable. Reject unsupported combinations and display the actual resolved setting.
- **Promote or demote** previews separate changes to the job, model, evaluation, tool access and cost ceiling. Allow a model-only change. A stronger model receives no extra authority. Checkpoint and fence the previous attempt, reconcile effects, recheck pending duties and apply the new revision at a safe boundary. Tightened rights take effect immediately. Keep identity, assignments, relationships and verified memory. Reverting creates another revision. A role change may preserve verified work while forcing a fresh, more restricted session.
- **Fallback** requires a preapproved ordered list. Check data destination, capabilities, available budget and policy again before trying another route. An exhausted credit pool may trigger a [checkpointed handoff](routing.md). Never switch to bypass a spending policy, denied tool or rejected action. If no route qualifies, park the affected step, notify the responsible role once and release the employee for unrelated work. A new provider gets a fresh scoped context.

## Adapter contract

| Operation | Required behavior |
|---|---|
| Probe and connect | Report versioned capabilities, authenticated account alias, local or hosted route, supported modes, billing, limits and repair steps. |
| Start or resume | Accept scoped charter and work context, workspace ID, restrictions, usage envelope and optional exact native session reference. Persist the binding before accepting effects. |
| Observe | Normalize session started, progress, tool request, permission request, evidence, usage, rate limit, checkpoint, completion, interruption and failure. Redact content before retention. |
| Intervene | Queue a message, interrupt a turn, deny a tool, cancel work and confirm shutdown. Expose unsupported functions. Do not claim an interruption succeeded before acknowledgment or fencing. |
| Close and recover | Preserve the session when supported. Release process and workspace leases, record unresolved actions and return a recoverable checkpoint. |

Use a versioned event envelope with company, employee, work, attempt, native event ID or stream offset, sequence, timestamp, type and typed payload. Deduplicate repeated frames. Malformed or unknown permission requests fail closed. Treat a model’s final text and a successful process exit as proposals for verification.

**Prove each route.** Cache a dated capability report per adapter version, model, endpoint, identity and scope. In a disposable workspace test structured output, one harmless tool with a known result, rejection of a forbidden call, interruption, continuity after restart and usage metering. For file duties verify actual file creation and retrieval. Test native resume only where advertised. Reprobe on version, identity, grant or endpoint changes. Match each duty against proven capabilities at scheduling and dispatch. Failed or unknown checks disable the dependent capability.

**Measure the boundary.** Test the installed combination for automatic retries, child turns, prompt expansion, cached or reasoning counters, usage after cancellation, deadlines and tool interception. Record which limits are enforced before dispatch and which amounts arrive only after it. Disable or bound hidden retries. A route with unbounded costs, unobservable token use or no enforceable turn cap cannot serve [Creative time](office.md) or another duty requiring those guarantees. A route that can bypass the broker cannot perform controlled actions. Offer a qualified alternative or show the missing guarantee.

### Provider mapping

The following are integration starting points checked on 27 December 2026. Pin and test concrete versions at implementation time. The installed runtime and the provider’s current terms determine available modes. The interface examples below still require explicit permission settings.

| Route | Connection | Execution and continuity |
|---|---|---|
| Codex | Start the official `codex app-server` over private stdio. Initialize the protocol, inspect `account/read` and use `account/login/start` with the supported browser or device flow. Await completion. Offer user-owned API credentials for automation. | Use `thread/start`, persist `thread.id`, then `thread/resume` and `turn/start`. Surface approval and interrupt events. For scheduled CLI work support `codex exec --json` and `codex exec --json resume <SESSION_ID>`. Verify restored roots, sandbox, tools and model before continuing. |
| Claude Code | A user may sign into the unmodified CLI in its own native flow where permitted. Detect with `claude auth status` and guide to `claude auth login`. For embedded Agent SDK use the customer’s API key or supported cloud provider. Never offer an imitation Claude.ai login or route a third-party service through subscription tokens. | Prefer the official Agent SDK for programmatic tool permissions, streaming and cancellation. For eligible local CLI execution support `claude -p --output-format stream-json --verbose`. Record `session_id` and use the SDK’s `resume` or CLI `--resume <id>` in the matching workspace. |
| OpenCode with local inference | Select a local engine and installed model. For example, detect Ollama on loopback, list available models, show disk and memory requirements, then test structured output and tool use. A local model requires no cloud login. Downloads require an explicit choice. | Where supported use `opencode run --standalone --format json --model <provider/model>` and resume with `--session <id>`. Isolate configuration, home and session data. Explicitly restrict external directories, tools, plugins and outbound traffic. |
| Direct API | Bind an authorized API connection to an official OpenAI or Anthropic SDK client. No coding CLI is required. | Use Responses or Messages with the bounded tool loop below. Keep a portable checkpoint even if the service supports remote continuation. |

**Local-only mode** pins the engine endpoint and model identity. Block remote inference, remote fallback, telemetry, external embeddings and remote helper models. Test with the network disabled. Distinguish local inference from network access by separately authorized business connectors. Offer a fully offline mode that disables those too. If the machine cannot run the model, use a qualified, preapproved local alternative or wait. Never switch to a paid provider on failure.

**Provider limitations.** Do not infer permission to use a hosted API, background automation or a computer-use model from an interactive subscription. Use only supported, user-authorized modes. Preserve native login options where required. If a provider cannot enforce tool isolation or expose reliable cancellation, restrict it to a contained workspace with no direct live access, or mark that duty unavailable. Show costs as estimates when the provider does not report exact charges. Normalize cumulative session counters into per-turn deltas without counting previous runs twice.

### Company tools exposed to each harness

Route these operations through one authenticated company service. A supported CLI can use a restricted MCP bridge. A direct API adapter can expose equivalent function schemas. Neither receives database access. A text-only integration that cannot invoke these operations cannot run an autonomous manager job.

| Operation | Request | Valid result |
|---|---|---|
| `directory.find` | Service, required output, constraints, deadline | Eligible role and employee IDs, capacity, coverage and Directory revision, or a specific gap |
| `work.request` | Parent ID, output slot, occurrence, recipient role, Directory revision, brief, acceptance and fallback | Existing or newly committed assignment ID, or a typed conflict |
| `work.submit` | Assignment revision, authorized artifact IDs, evidence and answer | Validation status and submission ID. Only the receiver or declared checks can accept. |
| `tools.checkout` | Required operation, schemas, work ID and tool version | Scoped lease and allowed operations, or a missing-capability record |
| `meeting.propose` | Unresolved question, evidence, required roles, budget and deadline | Existing meeting, new agenda, written handoff or named blocker |
| `library.lookup` | Duty, applicable subject, optional edition or section | Authorized guidance with effective revision, provenance or a missing-document result |
| `files.read` and `files.stage` | Artifact ID, revision and permitted range, or staged upload and target | Authorized bytes or an inert draft revision with validation state |
| `message.send` | Internal recipients, thread, work link, response requirement and permitted references | One internal delivery record per recipient. External addresses require Outbox review. |
| `delivery.propose` | Accepted artifact revision, approved destination, audience and intended purpose | A [delivery obligation](communications.md) with a policy verdict, unique ID and receipt state |
| `board.pin` | Approved notice or artifact ID, audience and expiry | A revocable pin. No implied reply, meeting or model call. |
| `action.propose` | Operation, target, exact inputs and evidence | The broker derives the business key, checks policy and returns the action ID. A request cannot supply its own authorization. |

Bind every call to the trusted runner’s company, actor, acting role, work lease and request ID. Reject unknown fields and attempts to supply the caller’s identity or authority. Validate access again when returning each file or result. A queued handoff returns immediately. Persist the continuation condition and wake it on the matching event. Do not keep a model polling for a human response. Directory, work and meeting events use the [same transaction rules](runtime.md) as the desktop.

### Direct API tool loop

1. Acquire the attempt lease. Check the work budget and assemble scoped context and approved tool definitions. Use the provider SDK to stream a turn. Buffer partial arguments until a complete typed request arrives. Never execute streamed fragments.
2. Persist the provider request, response and call IDs with redacted metadata. Validate schema, actor, resource, input versions and current limits. Pass tool requests to the broker. Independent reads may run concurrently. Serialize conflicting writes. A required decision checkpoints work and frees the model slot.
3. Return each result once in provider protocol order. For OpenAI pair `function_call_output` with `call_id`. For Anthropic return matching `tool_result` blocks with `tool_use_id` in the next user message. Return explicit errors for denied operations. Preserve required protocol context inside the adapter. Reuse recorded results after reconnect. A new call ID for the same business effect still encounters the original action record.
4. Deduct usage and checkpoint after each turn. Stop on cancellation, limits, no progress, a missing dependency or a candidate deliverable. Validate the deliverable separately. Limit transport retries, account for uncertain billing and check the saved call state before recovering.

## Resuming the right employee

Key a native binding by company, employee, acting role and assignment revision, workstream, provider, profile identity, runner, workspace and permission context. Keep the native ID and compatible adapter version locally. Serialize writers to a single thread. Never select the last global conversation, even when only one employee seems active.

1. Reconcile attempted external actions first. Acquire the employee lease. Check the current role revision, charter, tool allowlist, model, working directory, account, source revision and access to the exact native thread.
2. If compatible, resume by ID and supply changes since the saved checkpoint. If unavailable, expired, unsafe to reuse or on another machine, create a linked session from [portable memory](runtime.md). Include open commitments and the next safe step. Show **Resumed** or **Rebuilt from checkpoint** and the reason.
3. If a required source is missing, leave the assignment blocked with **Reconnect source**. Never turn a request to recover context into a rerun of a purchase, release or message.
4. For a provider change, show which data would leave the current boundary. Enforce prior authorization or request the missing permission. Transfer verified work and instructions only. Leave the old transcript in its original trust boundary.

## Supply Corner · Shared tools

1. **Register.** Support built-in actions, versioned local code packages and approved Model Context Protocol (MCP) servers. A manifest records a stable tool ID, publisher, version and digest, operation, input and output schemas, side effects, resource and network needs, allowed destinations, timeout, limits, tests and responsible maintainer. Pin dependencies. Detect changed remote tool definitions and stop using unreviewed revisions.
2. **Qualify.** Employees may build and submit tools. Run candidate code in an isolated test environment with synthetic data, no secrets and no live services. Verify expected outputs, malformed inputs, denial, timeouts and cleanup. The creator cannot approve their own release. A qualified reviewer or standing automated policy may publish within its limits. New privileges require separate authorization.
3. **Find and check out.** Search approved operations by requested result, input format and access. Prefer a compatible tested version. If nothing qualifies, route one capability request to the maintainer and continue independent work. Record each checkout with work, version, employee and lease. Issue a temporary scoped capability or read-only package copy. Ordinary tools support concurrent checkout. Enforce license and exclusive-device limits. A checkout animation follows the event and never delays execution.
4. **Execute and return.** Apply the same [action rules](actions.md) to native tools, direct API calls and custom code. Isolate execution with per-work scratch storage, resource limits and explicit network access. Verify outputs, retain evidence and release leases on completion, cancellation or expiry. A revoked version blocks new calls and stops running code where safe. Reconcile uncertain effects before replacement.

**Example trace to verify.** A CMO using a direct API requests `deck.build` with a verified report and approved artwork IDs. The broker binds the request to the work and tool version. Stage its output under a stable operation ID. Commit the artifact and successful operation record together before replying. The isolated builder returns a stored `.pptx` reference, digest and slide count. A separate renderer must open the file and check the expected slides before delivery. Interrupt after file creation, then resume with the same call. The employee must recover the existing artifact. One verified deck reaches the requester, with no external send or per-slide approval.

## Business connectors

These are design targets for additional connectors. Use the [desktop SMTP instructions](#desktop-outside-email) for the current outside mail path.

**Coding.** Configure an approved repository or local folder, allowed paths, test command and delivery rule. Give independent workers separate worktrees or sandboxes. Record base revision, patch, produced files, test command, exit status and output. Require a fresh check against the intended target before merge or deployment. Remote writes, secrets, startup hooks and deployment rights are separate grants. A passing test alone cannot authorize a push.

**Delivery and intake.** Bind approved Drive folders, mail accounts and customer channels in the Server Rack. The [Outbox and Reception contracts](communications.md) define who may receive each version, what proves delivery and how to recover without duplicate sends.

**Shopify.** Configure a named store connection. Show its canonical shop identity, environment, granted scopes and expiry. Use the supported merchant installation and authorization flow for the app’s distribution model. Keep a shared app secret on a trusted backend, never in a distributed desktop binary. For an eligible owner-operated server app use its supported credentials. For scheduled work use the appropriate expiring offline access with serialized renewal. If the integration needs a backend, disclose it during setup. No account-wide password collection.

- First read path uses a pinned Admin GraphQL API version, `read_inventory` and a selected inventory level. Record item, location, named quantity, value and timestamp. Require only additional scopes actually needed for discovery. Missing data never means zero.
- First write path updates only an explicitly selected draft product’s title. Request `write_products` when needed. Verify the shop, product, status and prior title at decision and dispatch. Use `productUpdate`, inspect transport errors, GraphQL errors and `userErrors`, then query the saved value. Do not publish, change price or touch unrelated fields. If a safe conditional update is unavailable, show the remaining race and require supervision or decline.
- First live test runs against a development store. Test mode must never resolve to production. Moving to an authorized real shop requires a new binding and explicit activation.

**Computer use.** Integrate OpenAI’s documented computer-use tools and Anthropic’s computer-use tool through distinct versioned adapters. Use an existing supported driver or reference environment where appropriate. The application supplies the isolated browser, VM or supervised host, enforces consent, checks each proposed operation and returns observations. CLI credentials and API entitlement are separate. The [action rules](actions.md) apply inside each driver as well as at the connector boundary.

### Primary references

- OpenAI [function calls](https://developers.openai.com/api/docs/guides/function-calling) and [reasoning settings](https://developers.openai.com/api/docs/guides/reasoning), Anthropic [tool results](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls) and [effort](https://platform.claude.com/docs/en/build-with-claude/effort)
- [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools) and OWASP [secret lifecycle](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- OpenAI [App Server](https://learn.chatgpt.com/docs/app-server), [non-interactive execution](https://learn.chatgpt.com/docs/non-interactive-mode), [authentication](https://learn.chatgpt.com/docs/auth) and [computer-use integration](https://developers.openai.com/api/docs/guides/tools-computer-use-integration)
- Anthropic [CLI](https://code.claude.com/docs/en/cli-reference), [programmatic use](https://code.claude.com/docs/en/headless), [SDK sessions](https://code.claude.com/docs/en/agent-sdk/sessions), [credential rules](https://code.claude.com/docs/en/legal-and-compliance) and [computer use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
- OpenCode [commands](https://opencode.ai/docs/cli/commands/), [local providers](https://opencode.ai/docs/providers/) and [permissions](https://opencode.ai/docs/permissions/)
- Shopify [access tokens](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens), [organization-owned apps](https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant), [inventory levels](https://shopify.dev/docs/api/admin-graphql/latest/objects/InventoryLevel) and [product updates](https://shopify.dev/docs/api/admin-graphql/latest/mutations/productUpdate)

### Desktop folder tools

[Discovery](company-file.md#live-folders-and-terminal-work) has no dispatch privilege. A cloned directory may carry `office-tool.js` at its root. A single top-level `.js` file also works. Both use the same small interface, a synchronous JavaScript function body taking a string named `input` and returning a nonblank string. For example, save `return input.trim().toUpperCase()` in `tools/upcase.js`. Review the code and copy its SHA-256 plus filename from Supply Corner into the relevant desk's `tools.txt` or use the following from the company directory.

```sh
(cd tools && sha256sum upcase.js) >> desks/E-101/tools.txt
```

Keep personal grants in `desks/E-101/tools.txt`. To share an approved pin with every member of one [rank](people.md#reporting-lines-in-the-desktop-app), including future hires, put the same line in `permissions/executive.txt`, `permissions/manager.txt`, `permissions/specialist.txt` or `permissions/operator.txt`. These files start empty of grants. A manager does not inherit operator access. Personal script pins take precedence for the same name. Remove all applicable grants to revoke access. The runner checks the current rank and grants before each operation. Keep each grant file under 8 KiB. Approval rules in PRL.csv apply separately. Neither company templates nor ZIPs transfer these grants.

The same files accept exact document grants such as `read library/branding/voice.md` and [read-only folder search](assignments.md#search-a-shared-folder) with `browse library/brain`. A folder grant also covers future files and subfolders. The [direct assignment path](assignments.md) offers authorized tools to the employee and provides a result to the next call. A question in Talk uses the local Ollama path below.

For a directory use the digest of `office-tool.js` and the name of its parent. A question can start a line with `@tools/upcase.js hello`. Without an explicit call the employee may select a listed tool and supply one line of input instead of a prose response. Offer up to eight current approved names. Permit a maximum of one computation per question. Recheck identity, permission and exact bytes at dispatch and return. A changed version needs new approval. Removing the corresponding lines revokes it. Keep approvals under 8 KiB. Check `receipts/M-1-tool.json` for the worker, question, tool version, input hash and actual return value. The model's interpretation is separate from that result.

The Ubuntu x64 adapter requires Node 24, glibc, `/usr/bin/bwrap`, enabled user namespaces and `/usr/bin/prlimit`. Missing isolation blocks execution. Give a new process only its runtime and libraries, an empty environment and isolated namespaces. No workspace, host network, imports, package installation, general shell or recursive tool calls. Limit source to 32 KiB, input to 8 KiB, output to 4 KiB, time to two CPU seconds and three elapsed seconds. The question, model context and 4,000-character reply limits also apply. Other platforms still support folder discovery and text references. Generic repositories are browsable material until a compatible entry is present and approved.

### Approve one GitHub review branch

Local Git use is optional. A clone, a prompt or an approved JavaScript tool has no authority to publish. The owner can authorize one new review branch for an accepted `@save/brain` writing delivery. Review the file and disclosure, the target GitHub repository and the current remote `main` commit. Check any workflows that run on branch pushes. Use a dedicated SSH agent with the intended GitHub identity. The Linux adapter uses `/usr/bin/git` and `/usr/bin/ssh`, the SSH agent available when the runner started and an existing trusted GitHub host key in `~/.ssh/known_hosts`. It cannot prompt or enroll keys.

Create a local approval outside the cloned repository. Replace every example value with the exact authorization. Get the company ID from `--list`, the work and draft SHA-256 from the review receipt and the base from the reviewed remote commit. Supply the owner and repository name without a hostname or .git suffix.

```json
{
  "company": "00000000-0000-4000-8000-000000000001",
  "work": "W-1",
  "employee": "E-101",
  "library": "brain",
  "repository": "OWNER/REPOSITORY",
  "base": "40 lowercase hexadecimal digits",
  "sha256": "64 lowercase hexadecimal digits"
}
```

Submit only after reviewing the change. From the application folder run `./"Agent Office" --push-review < approval.json`. It permits the addition of `agent-office/E-101-W-1.md` on `agent-office/<company UUID>/W-1`. The destination is the named GitHub repository. No local Git configuration selects the remote. The adapter works in a temporary bare repository and leaves the checkout, existing remote branches and main unchanged. It checks the base again before sending. A change to main after that check cannot change the approved parent commit.

The runner binds the intent and commit to the company database before dispatch. Inspect `receipts/W-1-git-attempt.json` and `receipts/W-1-git-verified.json`. An attempt alone has an unknown result. Repeat only the identical approval to check the remote if the response was lost. The runner cannot push the same obligation again or redirect it. A prior verified result is historical evidence. If the state remains unknown, reconcile the reference with the Git administrator. Never infer delivery from an employee message. This path has been exercised against disposable local bare repositories. Hosted SSH identity, organizational settings and GitHub delivery still need verification with an authorized test repository.
