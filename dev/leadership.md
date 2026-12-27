# Employee interviews and leadership judgment

[Specification](README.md) / Internal management · AO-28, AO-36, AO-39

Mina reports that preparing the stock count was frustrating. Her manager wants to know what made the work difficult. The signed count, the order log and the reviewer’s comments are available. The manager can read them, ask Mina about the handoff, commission an analysis or leave a note. The word *frustrated* determines none of those choices.

This chapter defines the release requirements for AI employees. The leadership models below are optional reference guides. Agent Office treats the answers as a model’s account of a particular assignment. They establish neither psychological facts nor validated staff scores. See [current implementation evidence](progress.md), [T36](acceptance.md#manager-discretion-checks-for-t36) and [T51](acceptance.md#task-mood-checks-for-t51).

## When an interview helps

During an authorized [management review](runtime.md#delegated-management), the manager decides what information is missing and writes the question. The owner can designate an AI employee in HR for this role. An interview seeks a participant’s own account. An analysis asks a colleague to investigate an issue. The manager can choose either one or neither.

1. **Choose a participant.** Interview one eligible AI owner, reviewer or collaborator on this work. Exclude the manager, human staff, unrelated employees and other companies. A broad job title or a shared desk gives no access.
2. **Ask in context.** Supply the original question, work ID and permitted evidence. A useful question might be “What helped you check the incoming orders, and what made the handoff harder?” Give the employee room to disagree, explain what changed or say what remains unknown. Never ask for a diagnosis of another employee.
3. **Return one answer.** Use the same two-turn limit as delegated analysis. One manager decision can open at most one employee response. Charge both turns to the existing business budget. The response cannot start another interview, trigger a manager recap or issue instructions. A mood report or a missing answer never justifies a separate model call.
4. **Preserve the record.** Keep the manager, respondent, original assignment, question, source references, verified response, times and usage linked. Recheck access, participant identity and evidence before dispatch and acceptance. Fenced or failed attempts supply no answer. A later reassignment preserves the original respondent. Restore copies open for review with no live request.

## Reading an answer

Lead with the employee’s own words and the question. Offer the following details on inspection. Use **Unknown** for an omitted, unfamiliar or unsupported category. A useful answer can stand even when every category is unknown. Keep this account separate from the [one-word task mood](performance.md#task-mood-and-follow-up), an observed blocker, a verified output and a manager’s decision.

| Question | What the employee can report |
|---|---|
| How did the task go? | Positive, negative, mixed or neutral experience of the work itself. |
| How did collaboration go? | Positive, negative, mixed or neutral experience of working with others on this assignment. |
| What was the disagreement about? | **Task** concerns the outcome or substance. **Process** concerns how work was divided or performed. **Relationship** concerns interactions between colleagues. **None** means the respondent reports no disagreement. |
| How did the employee approach it? | A constructive, destructive or mixed stance. |
| What effect did it have? | A positive, negative, mixed or neutral impact as perceived by the respondent. Check operational results separately. |
| How did the employee express it? | Active, passive or mixed expression. Silence alone provides no evidence. |
| Could the employee do this task? | Able or learning. Check relevant work samples and tool access before drawing conclusions. |
| Was the employee willing to do it? | Willing, unsure or unwilling. This can vary independently of ability. |

When the conflict subject is **None** or **Unknown**, leave stance, impact and expression unknown. Never infer one dimension from another.

For example, Mina says, “I challenged the grouping of two shipments and we caught a duplicate. The reviewer helped me test the correction.” Mina might describe a difficult task, a positive relationship, active and constructive disagreement over the count, and a positive result. The arithmetic still needs an independent check.

## Optional guidance for the manager

The manager can use these questions when planning future work. Keep every suggestion attached to its source and time. Human employees never receive inferred mood, conflict, readiness or team-stage labels. Do not rank people, force a response, change staffing or budgets, grant access or trigger another turn from these observations.

### How much direction and support might help?

The [Center for Leadership Studies](https://situational.com/situational-leadership/) describes [task-specific ability and willingness](https://situational.com/blog/situational-leadership-theory/). Its [participating style](https://situational.com/blog/what-is-a-participating-leadership-style/) illustrates how a leader can help an experienced colleague think through an obstacle. The following suggestions adapt Situational Leadership to this workflow. Omit a suggestion if either answer is unknown. A manager can choose a different approach or no intervention.

| Reported ability and willingness | Possible style | Example |
|---|---|---|
| Learning and unsure or unwilling | Telling · high direction, low support | Specify the next check, its limits and what the output must contain. |
| Learning and willing | Selling · high direction, high support | Explain why distinct order IDs matter and demonstrate one reconciliation. |
| Able and unsure or unwilling | Participating · low direction, high support | Ask which handoff would help and let the employee shape the plan. |
| Able and willing | Delegating · low direction, low support | Agree on the result and leave the method to the employee. |

### How is this group working together?

An employee can offer an impression of the team on this assignment. Tuckman and Jensen’s stages suggest different questions. Groups can revisit a stage. Do not infer a stage from a disagreement or a single successful delivery. [University of Florida IFAS Extension, Stages of Group Development](https://ask.ifas.ufl.edu/publication/WC433) and [print edition](https://ask.ifas.ufl.edu/publication/WC433/pdf).

| Team impression | Question to consider |
|---|---|
| Forming | Does everyone know the objective and their part in it? |
| Storming | Which competing ideas still need a hearing? |
| Norming | What agreement could make the next handoff clearer? |
| Performing | Where can the team proceed independently? |
| Adjourning | What needs closing, transferring or recording for the next group? |

### What would help a change take hold?

For a concrete change, the employee may identify one adoption need, **None** or **Unknown**. [Prosci’s ADKAR model](https://www.prosci.com/methodology/adkar) supplies five useful questions.

| Need | Question to consider |
|---|---|
| Awareness | Is the reason for changing the count procedure clear? |
| Desire | What makes the proposed change worthwhile or difficult to support? |
| Knowledge | Is there a usable example of the new procedure? |
| Ability | Can the employee apply the new method with the available tools? |
| Reinforcement | What later evidence would show whether the method is still helping? |

The same employee can be able to perform today’s count while learning a new reconciliation method. Keep the adoption need tied to that change and the readiness report tied to the original task.
