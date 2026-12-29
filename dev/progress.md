# Agent Office progress

**Current checkpoint · 29 December 2026 UTC**

- The architecture audit is complete against `c82f3f4`. The runner creates fresh Codex and Claude conversations, admits one model generation at a time across companies, and can mark a blocker as completed work. Office activity and transfer controls also have reproducible mismatches. [Findings and evidence](agent-runtime-audit.md)
- On macOS arm64 with Node 24.15.0, the baseline passed 738 application tests with 24 skips, 49 reference tests and four browser journeys. The runner and web build matched the checked-in artifacts. Twelve probes reproduced the documented behavior, including staffing approval and archival. An isolated Codex experiment resumed two distinct threads with a synthetic provider. [Verification record](agent-runtime-audit.md#verification-record)
- The development index and current acceptance checks point to the recovery plan. Baseline 1.3 requirements, gates and the earlier checkpoint log are available in the archive. [Development index](README.md) · [Build history](archive/progress-through-c82f3f4.md)

Runtime migration is pending. Start by protecting existing company state and correcting work targeting, status, stop and authority handling. Then prove one continuing Codex employee through the desktop. [Roadmap](roadmap.md) · [Recovery plan](session-recovery-plan.md)
