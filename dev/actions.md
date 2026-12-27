# Real actions, money and computer control

[Specification](README.md) / Authority · AO-07, AO-10–15, AO-18

A worker can prepare a transaction. A trusted **action broker** decides whether it may be attempted, records the intent before dispatch and verifies what happened. A receipt, observation or operator decision resolves the outcome. This separation must survive a crash, a malicious web page, an overconfident model and a switch between views.

## What can happen without the owner?

| Requested operation | Default | What can authorize it |
|---|---|---|
| Read approved inventory, inspect assigned files or create an internal draft | Allowed within scope | Active charter, tool grant, data boundary and usage budget |
| Hire workers or change schedules | Proposal | Owner approval or a narrow, unexpired staffing delegation with a remaining quota |
| Update a draft product or open a pull request | Review the exact diff | Owner approval, or an explicit policy for this bounded API operation where permitted |
| Pay a vendor, buy a shipping label, issue a refund, send an external message, publish or deploy | Fresh confirmation | Owner approval for this exact transaction at the point of action. No blanket financial approval in the baseline. |
| Expand rights, attach a live computer, change payment methods, raise limits or replace the runner | Owner only | Authenticated settings change with impact preview and reauthentication for sensitive changes |
| Bypass the broker, read another company, reveal credentials, approve one’s own proposal or evade a stop | Deny | No agent override |

Apply the strictest applicable requirement across provider, company, role, task, connector and current owner decision. An approval cannot override a denial. A change from an API to a browser or shell never relaxes a rule. If a connector cannot expose enough information to enforce a rule, use an owner handoff or disable that operation.

**Enforce outside prompts.** Give model-controlled processes no merchant keys, personal browser profile, unrestricted network, privileged shell, host control socket or write path into the company database. Scope tools to an authenticated work lease. Separate trusted adapters from generated code. Reject unknown tool arguments and destinations. Treat pages, tickets, screenshots, repository instructions, imported assets and employee messages as untrusted input. They can supply facts to verify. They cannot grant access. Apply data minimization and outgoing destination checks even on read-only tasks.

## From proposal to proof

```mermaid
stateDiagram-v2
    [*] --> Proposed
    Proposed --> AwaitingDecision: Valid proposal
    Proposed --> Denied: Outside policy
    AwaitingDecision --> Denied: Rejected or expired
    AwaitingDecision --> Reserved: Authorized and funded
    Reserved --> Released: Preconditions changed
    Reserved --> Submitted: Persist before dispatch
    Submitted --> Verified: Matching receipt
    Submitted --> Failed: Confirmed no effect
    Submitted --> Unknown: Ambiguous result
    Unknown --> Verified: Found matching effect
    Unknown --> Failed: Proven absent
```

1. **Prepare.** Normalize the operation, business key, company and environment, account, target, exact payload, evidence versions, initiating worker, currency, taxes, shipping, fees, amount, payment alias, deadline and policy version. Link the objective and reason. Quote the complete total. An unknown fee or changed recipient blocks approval.
2. **Decide.** The trusted UI renders these fields from the action record. Show a precise diff or checkout summary, requested data disclosure, current exposure and reversal options. Use an explicit verb and amount. No approval through chat text, a model-generated button, a remembered “yes” or a default Enter key. Bind the single-use decision to the canonical proposal digest, owner, expiry and runner generation. Record denial and reason.
3. **Reserve.** In a single transaction verify the current decision, unused approval, business-key lock and all available limits. Consume the approval and create one reservation and one dispatch record. Concurrent attempts cannot reserve the same funds. If limits changed, reject without dispatch. A rejected reservation requires a new decision.
4. **Recheck.** Immediately before dispatch re-read mutable prerequisites, destination, source versions, quote and connection identity. Check the live runner generation, lease and stop flag. Use provider preconditions where available. Invalidate on material change, release an unsent hold and show the diff. Never silently accept a cheaper substitute or a different account.
5. **Submit.** Acquire a dedicated broker lease for the dispatch. Atomically change Reserved to Submitted only if the bound authorization remains valid, the proposal and policy versions match, the lease and generation are current and stop is clear. Persist this transition before crossing the external boundary. Serialize it with stop and revocation. Use a stable provider idempotency key when supported. Serialize dispatch per business need. A second command with another request ID still cannot order the same shortage. Treat a crash after marking submitted as ambiguous, including a crash before the network call.
6. **Verify.** Confirm provider identity, transaction reference, contents and amount through a receipt or authoritative read-back. Record verified success exactly once. Confirmed non-execution releases a hold. A timeout, missing receipt, partial result or interrupted checkout freezes the affected resource and holds the exposure. Reconcile by reference, transaction history or inspected evidence. Never blindly repeat a click or POST.
7. **Resolve.** Show the owner the timeline, last observation, matching candidates and a safe resolution action. An absent record in an eventually consistent service is insufficient proof. Without proof keep **Outcome unknown** and escalate. A proven failure may lead to a new proposal. Refunds, cancellations and reversals have new action IDs and their own authority. Preserve the original effect.

Local transactions cannot guarantee exactly-once execution by an external service. The product guarantee is one authorized dispatch path, explicit uncertainty, duplicate suppression and reconciliation before any further attempt.

## Budgets and accounting

Keep separate ledgers for external purchases, model and infrastructure usage, and observed business revenue. Revenue never increases an approved spending limit automatically. A report of revenue must name the source, period, currency and treatment of refunds. No agent can turn an estimate into a settled entry.

- Represent amounts in integer minor units with an explicit currency. Reject unsupported currencies instead of assuming an exchange rate. Enforce per-action, employee, project, vendor, company and rolling or calendar-period limits together. Hold unresolved exposure across period changes. Reservations and posted entries for the same obligation must never be counted twice.
- For each applicable cap, available capacity equals cap less posted spend for that window less outstanding exposure. Cap enforcement and reservation are atomic. Limit changes are audited. Lowering a cap below exposure blocks new spend and leaves existing obligations visible.
- Distinguish a proposed amount, reserved funds, verified order commitment, actual settlement, adjustments and refunded amounts. A verified order converts the reservation into a commitment. Settlement replaces that commitment. On a partial fill keep the unresolved balance held. A refund restores capacity only if the policy explicitly allows it.
- Limit inference separately by maximum turns, wall time, tokens, concurrency and provider spend controls. Reserve a conservative upper bound before starting billable work when enforceable. If billing is delayed or unbounded, label estimates and possible overruns. Disallow unattended work that requires a hard monetary ceiling the provider cannot enforce.

**Northstar example.** With a USD 75.00 daily cap and zero prior charges, Mina’s USD 48.00 proposal leaves USD 75.00 available until approved. After reservation USD 27.00 remains. A concurrent USD 30.00 purchase is refused. A timeout preserves the USD 48.00 hold even after restart. A verified matching order converts the hold to a commitment. Settlement of USD 48.00 still leaves USD 27.00 in that window.

**First real spend connector.** A concrete implementation candidate is [EasyPost’s shipment purchase API](https://docs.easypost.com/docs/shipments). Create or select a test shipment, present the exact rate, carrier, service, destination, charges and account. Bind shipment and rate IDs. After approval, buy the selected rate once. Save the resulting postage label reference and tracking identity under restricted access. If the response is lost, retrieve the same shipment and inspect the existing label before considering any further operation. A label proves postage was purchased. It does not prove the parcel shipped. Test against test credentials before any separately authorized production transaction. Future carrier adjustments stay visible as potential liabilities.

## Computer supervision

Prefer the smallest typed API operation that can complete the task. Provide a computer when the task actually requires a UI. Both [OpenAI](https://developers.openai.com/api/docs/guides/tools-computer-use-integration) and [Anthropic](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool) adapters must pass the same tests.

- **Isolated by default.** Start a disposable browser or VM per trust boundary with an approved site and application list, restricted egress, no personal mounts and clipboard, file transfer, downloads and peripherals disabled unless specifically granted. Reset the environment after work. Keep any allowed persistent browser state in a separate encrypted local profile.
- **Physical computer by explicit attachment.** Choose an application or bounded desktop, duration and permitted controls. Show an unmistakable live indicator and a physical emergency shortcut. Require an attending owner. If focus or confinement cannot be guaranteed, switch to observation or human control. A general desktop with broad privileges cannot be an unattended spending worker.
- **Watch · Take over · Return · Stop.** Show the task, active window and domain, next proposed input, last safe screenshot and action timeline. One input owner at a time. Taking over immediately invalidates queued input. Hide and suspend capture and model input during login, MFA and sensitive form entry. The owner uses the provider UI. Require an explicit handback and fresh observation.
- **Observe, authorize, act, observe.** Check every action in a batch, including keystrokes, uploads and navigation. Stop before the first unapproved operation. Report executed and skipped steps accurately. Enforce controls inside any generated script environment, or disallow scripts there. Recheck focus, URL, target semantics and screen after pauses. A changed target invalidates coordinates. Require fresh confirmation at sensitive disclosure or commitment. Never auto-acknowledge provider safety prompts.
- If the final effect cannot be safely identified or verified, hand control to the owner and reconcile afterward. Do not infer success from a changed screen, a missing button or the model’s description.

## Pause, emergency stop and audit

**Pause** stops new launches and new effects within scope, lets already submitted operations reconcile and checkpoints at a safe boundary. **Stop all** immediately closes admission for every connected company, invalidates work leases and pending approvals, cuts off automated input and cancels active processes. Persist the stopped state across restarts. Release reservations that never reached Submitted. Treat anything already marked Submitted as potentially in flight and block further attempts. Keep a read-only reconciliation path. Clearly list disconnected runners as **Stop unconfirmed**. A remote runner requires a renewable control lease for supervised input and must fail closed on its expiry. Never suggest a local button can undo a purchase or reach an offline machine.

Require deliberate reactivation per company after showing unresolved actions, account health and queued work. Log policy verdict, authorizer, time, redacted parameters, evidence, action ID, external reference, result and resolution history. Make the activity log searchable by employee, objective, time, resource and decision. Prevent worker edits. Mask secrets before logging, restrict raw evidence by role and define retention per company. Preserve audit metadata through corrections and mark removed evidence as unavailable.

Design references include OWASP guidance on [transaction authorization](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html) and [secret isolation](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html). A connector’s own guarantees and current rules always need verification before release.
