# Choose a team

In Agent Office choose **File → New company…** and select the company by name. If you edited a template, choose **Load…** beside the list and open its `.office-template.json` file.

Choose **GOOSNAV LLC** to run the two brands, client work and operations under one CEO. It has one managing director and five functional directors. The other three templates create independent companies with their own specialists, budgets and files. Creating all four would give you four separate businesses. They share no staff or work queues.

| Company | AI staff | Employee desks | Working documents | First decision |
| --- | ---: | ---: | ---: | --- |
| [GOOSNAV LLC](goosnav-llc.office-template.json) | 24 | 32 | 12 | Eli and Arthur decide what to postpone when the founder has four hours and three teams need help. |
| [Goosnav Comics](goosnav-comics.office-template.json) | 12 | 16 | 8 | Peter and Leon investigate a detail missing from a print proof without altering the original art. |
| [Goosnav Labs](goosnav-labs.office-template.json) | 13 | 16 | 8 | Victor and Grant scope a repair desk trial that must preserve two jobs on the same camera. |
| [Marketing firm](marketing-firm.office-template.json) | 14 | 16 | 9 | Theo and Simon check whether the headline that brought in more forms also produced more qualified enquiries. |

For a smaller team, download [Independent Venture](independent-venture.office-template.json) and choose **File → New company… → Load…**. Ben leads three specialists in research, delivery and sales strategy. Open **Library → templates → START.md** to explore a recurring customer problem with records you can share. You choose the model and whether Ben reviews the team’s work. Loading the file grants no access and contacts nobody.

## Choose ranks and reporting lines

Choose **Rank** beside **Role template** during setup or hiring. Changing a title or role template leaves the selected rank in place. After setup use **Management → Organization** to change ranks and supervisors.

In a company template, each employee can have a `rank` and a `reportsTo` desk code. Omit `reportsTo` for a direct report to the CEO. An `executive` can supervise any rank. A `manager` can supervise managers, specialists and operators. Use `specialist` for independent work and `operator` for recurring procedures such as routing customer requests. Both work as individual contributors. Older files without ranks start supervisors as managers and everyone else as specialists.

In GOOSNAV LLC, Daniel is an executive and the five department directors are managers. In each independent company the two directors report to you as managers. Saving a template preserves ranks and reporting lines. Staffing authority and approvals stay with the original company.

## Try one assignment

1. Enter your name. Review the office size, employee charters, reporting lines and team objectives. The included names are fictional. If you rename someone, use their role to match them to the printed instructions.
2. Choose a working AI source. The team has complete starting profiles. Uncheck **Develop profiles with AI** to skip one startup call per employee. Leave team reviews off for a writer and reviewer only. To involve a manager, enable the leads during setup or choose **Management → Scope → Team** later and review a single lead's objective.
3. On desktop, open **Library**, use the browse arrow beside **templates** and open **START.md**. Open the named employee, choose **Assign** and follow the sheet. Keep the `@library/templates/…` reference in the brief. The named file supplies the facts for this assignment.
4. Compare the written decision and independent review with the checks in **START.md**. These examples use fictional information. Selecting a template gives nobody permission to hire, spend, publish or send external messages.

## Move to real work

**GOOSNAV LLC.** Copy `priorities.md` for the coming week. Enter actual commitments, available hours and the customer decision that needs attention. Give Daniel one decision to settle. Use `buyer-walkthrough.md` and `client-scope.md` for a buyer problem, or `comics-edition.md` for a release. Have Arthur check the economics and Caleb check capacity when those constraints affect the choice. Record the owner, evidence and next decision in `handoff.md`.

**Goosnav Comics.** Start an `archive-slip.md` for one original. Keep the master separate from the layout. Use `press-proof.md` for an edition or `object-sample.md` for merchandise. Check the run cost, reader copy, available stock and packing method before asking the artist for a release decision.

**Goosnav Labs.** Record the current workflow in `repair-intake.md`. Choose a bench trial or physical sample. Agree on the failure case, a field check and a way to revert before starting. Keep a demonstration grounded in observed results. Check the support cost and release evidence before any rollout.

**Marketing firm.** Start with one account code, `account-controls.md` and `account-plan.md`. Capture a customer decision and what sales will accept. Work through positioning, claims, creative and channels. Follow one lead into the sales handoff and compare acquisition cost with contribution. Keep sensitive clients in separate companies when they need separate access.

**Independent Venture.** Pick a decision that competes for the team's time. Give Ben the options, constraints and what happened last time. Put redacted evidence in a [shared Library folder](../dev/assignments.md#check-a-source-together) so Eli can check sources. Ask who the evidence leaves out, what buyers already do and what would change the decision. Keep the original forecast. Use `viability.md` at the next review to compare promises, receipts and costs and decide who should act.

## Keep your changes

Each desktop company gets its own `library/templates/` inside its numbered folder. Edit those Markdown files in your usual editor. Restarting leaves your changes and deletions alone. **Save as template** includes the original handbook, suggested objectives and current reporting lines. To reuse revised sheets in another new company, edit the exported JSON's `handbook` before loading it. Review the file before sharing. **Save company** makes an encrypted backup for moving the existing business.
