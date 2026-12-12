# orgboard-ab-dashboard

A client-side dashboard for A/B test results. It loads a long-format CSV, shows every variant side by side with the metrics that matter for a checkout test, compares each variant with Control, and states in plain language whether a variant won. There is no backend: the CSV is fetched (or uploaded) in the browser and aggregated there.

It was built as a take-home assessment: show variants side by side with 8 required metrics, let new metrics appear without rebuilding the app, keep the calculations accurate, stay fast, keep the UI clean. The bundled data is invented example data, not real results.

## Features

- Variants side by side, one column per variant, with the change versus Control (relative % and, for rates, percentage points).
- Market filters (one chip per market group) with an "All" toggle. All numbers are recomputed for the selected markets that are present in every variant; a note lists any excluded market.
- Conclusion block: one plain-language verdict per variant with a status pill (Winner, Worse, No clear difference, Cannot compute) and the z and p values.
- Significance test on conversion rate (pooled two-proportion z-test).
- Upload your own CSV (up to 50 MB). The file is validated and errors say what is wrong and on which line.
- New metrics appear without code changes: extra rows with a new metric name become a new table row.
- "Edit layout" dialog: reorder columns and rows with drag and drop (or the keyboard), pin rows. The layout is saved in `localStorage`.
- Light and dark theme, following the system setting by default, with a manual toggle.
- Accessibility: keyboard-operable drag and drop, labelled controls and table (`aria-label`, `aria-pressed`), reduced-motion respected, colour contrast audited.
- A short thank-you page behind the header link "A note from me" (`#/about`).

## Quick start

Prerequisites: Node.js and npm. `package.json` has no `engines` field. The toolchain (Vite 8, Vitest 5, TypeScript 7) needs a current Node release; it was developed and tested on Node 26. Use the latest LTS or newer.

```bash
npm install
npm run dev        # dev server with hot reload
npm run build      # type check (tsc -b) and production build into dist/
npm run preview    # serve the production build locally
npm test           # run the test suite once (vitest run)
npm run lint       # oxlint
```

Stricter checks used during development:

```bash
npx oxlint --deny-warnings
npx tsc -p tsconfig.app.json --noEmit
```

## Deploying

The app is a static site. `npm run build` writes it to `dist/`; any static host works.

The CSV is not bundled into the JavaScript. At runtime the app fetches `${import.meta.env.BASE_URL}assessment-sample-ab-test-data.EXAMPLE.csv` from the `public/` folder (with `cache: 'no-store'`). So you can replace that file with another one that has the same columns, or upload a file in the UI, without rebuilding the code.

Vercel:

1. Import the repository in Vercel.
2. Framework preset: Vite. Build command: `npm run build`. Output directory: `dist`.
3. Deploy. If the link must be public, turn off Deployment Protection (Project Settings, Deployment Protection), otherwise visitors are asked to sign in to Vercel.

## Data format

One row per (test, variant, market, metric). Header columns, all required (the parser reports any that are missing):

| Column | Meaning |
|---|---|
| `dataset_label` | Free text label of the dataset |
| `test_id` | Test identifier (the page shows one test at a time) |
| `test_name` | Human-readable test name |
| `variant` | Variant name. A variant named `control` (any case) is the baseline, shown as `Control` and listed first |
| `market_group` | Market, such as `US` or `GB` |
| `period_start`, `period_end` | Test period, kept as text |
| `metric` | Metric name, such as `sessions` |
| `value` | Plain decimal or exponent number (`-1.5`, `1e3`). Empty or non-numeric values are rejected, as are thousands separators, hex, `Infinity` and `NaN` |
| `value_format` | `integer`, `currency_usd` or `rate` (a fraction, so 0.04 means 4%). Any other text is accepted and the metric is shown as a plain number, summed over markets |

An optional `notes` column is read if present. The delimiter (comma, semicolon or tab) is detected automatically from the header line. A UTF-8 byte-order mark and blank lines are skipped, and so are `#` comment lines anywhere in the file (a `#` line that has as many delimiters as the header is kept as a data row). Headers and cells are trimmed, headers and `value_format` are case-insensitive. Errors name the physical line, for example `Line 5: value "abc" for metric "revenue" is not a number.` Other errors: an empty `test_id`, `variant`, `market_group`, `metric` or `value_format`; a duplicate row for the same test, variant, market and metric; one metric with two `value_format` values within a test; `Could not detect the delimiter: use commas, semicolons or tabs.`

### Adding metrics

Add rows with a new `metric` name and the same columns. The metric shows up as a new table row, in file order after the known metrics. Rules, exactly as implemented in `src/core/metrics/metrics.ts`:

- The 11 known metrics (`sessions`, `add_to_cart`, `checkout_started`, `purchases`, `revenue`, `conversion_rate`, `aov`, `revenue_per_visitor`, `upsell_take_rate`, `subscription_rate`, `first_rebill_refund_rate`) have a fixed label, direction (higher is better, lower is better, or neutral) and aggregation.
- An unknown metric gets a label made from its name (`repeat_purchase_rate` becomes "Repeat purchase rate"), a neutral delta (Up/Down, no good or bad colouring) and an aggregation chosen by `value_format`: `rate` is averaged weighted by purchases, `integer`, `currency_usd` and any other format (shown as a plain number) are summed over the selected markets.
- To give a new metric a nicer label, direction or derived formula, add one entry to the `METRICS` registry. That is a code change, so for custom metrics without it the defaults above apply.
- Limitation: a new rate is always weighted by purchases, even when sessions would be the right weight. The weighting cannot be set from the CSV.

### Sample files

The default data is `public/assessment-sample-ab-test-data.EXAMPLE.csv` (two tests, four variant names, markets AU, CA, GB and US). Files in `samples/` are for manual upload checks:

| File | Demonstrates |
|---|---|
| `upload-1-new-metric.csv` | Example data plus two new metrics (`repeat_purchase_rate`, `support_tickets`), leading `#` comment |
| `upload-2-custom-test.csv` | A different test (Control, V1-Bundle, V2-Banner; markets US, DE) with only the three base counters |
| `upload-3-missing-column.csv` | The `metric` column is missing, so the upload is refused and the column is named |
| `upload-4-wrong-extension.txt` | Valid content with a `.txt` name, refused: "Please choose a .csv file." |
| `upload-5-empty.csv` | An empty file, refused: "The data file is empty." |

Other upload checks: more than one file is refused, and files over 50 MB are refused ("The file is too large (maximum 50 MB)."). A rejected upload does not replace the data on screen.

## How the numbers are computed

Everything is calculated from the raw rows of the selected test and markets (`src/core/metrics/calc.ts`).

- Counters (`sessions`, `add_to_cart`, `checkout_started`, `purchases`, `revenue`) are summed over the compared markets (the selected ones present in every variant).
- Conversion rate = purchases / sessions, AOV = revenue / purchases, revenue per visitor = revenue / sessions. They are recomputed from the sums, with numerator and denominator summed only over the markets where both exist for that variant (averaging per-market ratios would be wrong). The file's own `conversion_rate`, `aov` and `revenue_per_visitor` rows are ignored only when their inputs exist. If the inputs are absent, the file's own rows are used, weighted by the metric's own denominator (sessions, or purchases for AOV) when the test has it, else by the other counter, else a plain mean over the markets. Derived metrics are also listed when only their inputs exist. If the denominator is 0 or missing, the value is shown as unavailable.
- Upsell take rate, subscription rate and first rebill refund rate are averaged over markets weighted by purchases. This is an assumption: the file does not say what population each rate refers to, and purchases is the closest fit. Markets without a purchases value are skipped.
- Delta versus Control: relative change = (variant - control) / control, in percent. For rates the change in percentage points is shown too. No delta is shown when Control is 0 or missing. Labels are Better/Worse for metrics with a direction (refund rate: lower is better) and Up/Down for neutral ones.

### Significance

The test is on conversion rate: a pooled two-proportion z-test of purchases out of sessions, variant against Control, two-sided p computed from the normal distribution (erfc approximation, error below 1.2e-7). A result is significant when p < 0.05. The verdict combines it with the direction of revenue per visitor and conversion:

- Winner: significant, and both revenue per visitor and conversion are up.
- Worse: significant, and both are down.
- No clear difference: p >= 0.05, or the two metrics move in opposite directions (the text says "Mixed result, no winner").
- Cannot compute: missing or zero sessions, a zero Control revenue or conversion, no data for a variant in the compared markets, or, when the file has no `sessions`, `purchases` or `revenue` rows for the test, `<Variant>: no verdict: the file has no <missing metrics> rows for this test.`

The verdict uses the same paired-market totals as the table, so the two cannot disagree.

Limits: only conversion is tested, revenue per visitor is not (it would need per-visitor variance, which the data does not contain). There is no multiple-comparison correction when several variants are compared, and no sample-size or run-length check. Treat the verdict as indicative, not as a decision rule.

## Project structure

```
src/
  app/          app shell: data loading, upload, page layout, #/about route
  components/   Dashboard, MetricTable, ConclusionBanner, Filters, UploadControl,
                EditLayoutDialog, ThemeToggle, Tip, AboutPage
  core/         pure TypeScript logic, no React
    data/         CSV parsing, loading the bundled CSV, upload validation
    metrics/      registry, aggregation, deltas, number formatting
    significance/ z-test and conclusion text
    view/         saved layout (column and row order, pins, expanded state)
  utils/theme/  light/dark/system theme
  styles/       global CSS tokens for both themes
  test/         shared test setup
public/         example CSV and favicon
samples/        CSV files for manual upload checks
docs/           ARCHITECTURE.md
```

Dependency direction is `app -> components -> core / utils`. Details, state and persistence are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Saved preferences use `localStorage` keys `ab-dashboard:v1:theme`, `ab-dashboard:v1:conclusion`, `ab-dashboard:v1:rows` and `ab-dashboard:v1:columns:<test_id>`; stored values are validated on read and fall back to defaults.

Stack: React 19, TypeScript, Vite, Papa Parse (CSV), dnd-kit (drag and drop), Radix UI (dialog, tooltip, collapsible), Vitest with Testing Library and jsdom, oxlint.

## Testing and quality

`npm test` runs 413 tests in 12 files (Vitest, Testing Library, jsdom). They cover CSV parsing and its errors, upload validation, the metric registry, aggregation and deltas, number formatting, the z-test and the verdict wording, saved-layout logic, theme handling, and the UI (dashboard, filters, table, conclusion block, upload, layout dialog, about page). Checks run before delivery: `npm run build` (includes the type check), `npx oxlint --deny-warnings`, and the test suite.

## How this was built

The app was built with Claude Code using a spec-driven workflow. Each feature went through scout (read the codebase), spec (acceptance criteria), plan (small tasks), then build, test, review and verify steps run by separate agents, so the code was not approved by the agent that wrote it. The tests were checked by mutation: breaking the behaviour on purpose must make the matching test fail. Accessibility and colour contrast were audited, and an independent code review pass was done after the build. The workflow files and per-feature artefacts (spec, plan, reports, review, verify) are working material and are not included in this repository.

## Known limitations

- Effective markets: only markets present in every variant of the test are compared (a note lists the excluded ones); if no selected market is present in every variant, the page says there is nothing to compare.
- A `#` line inside a quoted multi-line field (for example in `notes`) is treated as a comment, and a quoted newline shifts the reported line numbers after it.
- Large files are parsed synchronously on the main thread. A file near the 50 MB limit can freeze the page for a moment (no web worker, no streaming).
- The bundled CSV name is fixed in code. Uploaded data lives in memory only and is lost on reload.
- The page is designed for desktop. Mobile layout is not a goal.
- In the light theme, some decorative borders have lower contrast than the 3:1 guideline for UI components. Text and status colours were checked.
- Significance covers conversion only (see above), and unknown rate metrics are always weighted by purchases.

Roadmap: a Web Worker for parsing large files, a weight setting for new rate metrics, a test for revenue per visitor, and a multiple-comparison correction.

## Author

Oleksandr Sylko
