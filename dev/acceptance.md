# Acceptance checks for persistent employees

These checks govern the recovery described in the [roadmap](roadmap.md). Record the build, environment, provider, setup, observed result and evidence for each check. The [baseline probes](audit-probes.ts) establish current behavior. Use their corrected expectations when verifying fixes. The [original acceptance matrix](archive/acceptance-1.3.md) remains available for regression coverage.

| Stage | Required evidence |
|---|---|
| Preserve trust and controls | Run against a disposable copy of representative company data. Confirm employee and work IDs, approvals, artifacts and past receipts survive. Exercise stale Stop and exact work transfer. A company announcement neither interrupts active work nor cancels pending work. A restricted event and its descendants keep their authority scope. |
| Resume one native employee | From Talk and an assignment, verify distinct turns in the same provider thread before and after a process restart. Confirm the employee recalls a private instruction without Office resending it. A second employee cannot see that instruction. A native tool reads a throwaway file inside the granted workspace. |
| Verify work and company actions | Submit and reopen a versioned file through the UI. A refusal or missing required artifact leaves the work open or blocked. An approved dismissal affects only its named target and survives replay. A denied or revoked grant cannot use that company action. |
| Keep the company working | Close all windows. Verify independent employees overlap, a scheduled duty wakes once, and awaiting mail and reviews receive service during a sustained backlog. Test stop, restart and an interruption after an external submission using a sandbox service. Each resulting action is confirmed once or visibly unresolved. |
| Supervise through every view | Verify activity, identity, current job and intervention status agree across the 3D office, floor and inspector. A correction is acknowledged by the active provider or visibly queued. Check navigation, meeting seating, downloads and backup recovery against the baseline. |
| Migrate and operate | Reopen the migrated copy with verified old records and separate native bindings. Prove the rollback on isolated data. Run an authorized business trial with two employees and independently check the delivered artifact against its sources. |

Use the full [business trial](session-recovery-plan.md#business-trial-before-calling-this-recovered) for release evidence. The offline reference checker validates archived requirement and gate mappings and runs legacy examples. It does not exercise provider sessions.
