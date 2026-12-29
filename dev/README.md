# Agent Office development

Agent Office lets an owner direct and supervise an agent-run business. Each employee should work in a continuing native agent session with its own authorized workspace and tools. Office owns organizational identity, assignments, approvals, evidence and supervision. The 3D office, floor plan and inspector show the same company.

## Start here

| Document | What it answers |
|---|---|
| [Roadmap](roadmap.md) | Which change to ship next and how to validate it |
| [Progress](progress.md) | What has been verified and where implementation stands |
| [Runtime audit](agent-runtime-audit.md) | How the current runner behaves, where it fails and which parts to keep |
| [Persistent employee recovery plan](session-recovery-plan.md) | Target architecture, provider selection, migration and rollback |
| [Active acceptance checks](acceptance.md) | What must work before each stage is accepted |
| [Archive](archive/README.md) | Baseline 1.3 requirements, release gates, review and historical build evidence |

## Current behavior and reference material

- [Runtime](runtime.md), [provider integrations](integrations.md), [Codex evidence](codex.md) and [routing](routing.md) describe the current implementation and earlier design proposals. The recovery plan governs new execution work.
- [Assignments](assignments.md), [communications](communications.md), [meetings](meetings.md) and [reporting](metrics.md) cover workflows to preserve or migrate.
- [People](people.md), [authority](actions.md), [leadership](leadership.md), [performance](performance.md) and [company files](company-file.md) document business rules, oversight and recovery.
- [Office layout](office.md) and [operator experience](experience.md) describe the views and interactions to carry forward. Use the [desktop launch guide](../docs/launch.md) for the current application.
- [Audit probes](audit-probes.ts), [reference checker](check_spec.py) and the [3D meeting capture](figures/office-audit-meeting.png) support verification.
