# Optional company reports

The desktop app reads observations from each company's `library/metrics/` folder. It only reads while the reports panel is open, on refresh and every 15 seconds. An absent or empty feed is fine. Importing a figure changes no balances, permissions, budgets, assignments or prompts.

## Publish a file

Save a UTF-8 CSV such as `company-001/library/metrics/store.csv`. An operator can edit it directly. An export job can write a temporary file and rename it over `store.csv` when complete. Keep credentials in the exporter. Agent Office makes no provider calls for this view and never runs a file it finds here.

```csv
period,metric,value,unit,source
2026-11,Revenue,15231.56,USD,Shopify
2026-11,Returns,24,orders,Shopify
2026-12-01,"Unit sales, West",81,units,Warehouse
```

These figures are examples. The source column is a supplied label. Check the original export before relying on it.

- Keep the five columns in this order. Header case and surrounding spaces are ignored. Use a real month or date in `YYYY-MM` or `YYYY-MM-DD` form.
- Use plain labels of 1–80 characters for the metric, unit and source. Quote labels containing commas. Use an optional minus sign, up to 12 whole digits and up to 6 decimal places, with 15 digits maximum. Put currency or percent signs in the unit column.
- Keep one observation per period, metric, unit and source within each file. Entire invalid files are skipped with a diagnostic. Separate reports stay separate even when they describe the same period. Most recent periods appear first.
- Use simple visible file names up to 80 characters. Links, private files, repositories and nested folders are excluded. Each file can contain up to 366 observations in 32 KiB. Keep up to 32 CSV files, 32 reviewed reports and 1,000 observations in total. Archive older reports elsewhere in the Library.

## Optional employee contribution

The normal reviewed writing workflow can publish to this folder. For example, an owner may put the following assignment in `inbox/E-101+E-102 November.md` with two connected employees.

```text
@save/metrics
Please write this CSV as a one-record report. Keep both lines.

period,metric,value,unit,source
2026-11,Revenue,15231.56,USD,Shopify
```

Give the writer actual source material when using this for company data. The importer accepts plain CSV or a single fenced CSV block. The same writing prompts and review process apply as for any other document. An accepted narrative or a malformed table stays available as a document and contributes no figures.

The app only attributes a file under `metrics/agent-office/` to an employee when the company has the matching owner brief, writer, accepted draft, editor evidence and local delivery binding. Editing the file breaks attribution. To publish a manual correction, save a separate CSV in `metrics/`. The employee and work IDs identify the draft. They do not certify the accuracy of the figures. A ZIP can carry eligible ordinary Library CSV files under the [portable company rules](company-file.md). Local delivery bindings and generated copies stay on the original computer.
