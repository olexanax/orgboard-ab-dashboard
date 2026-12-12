# Architecture

A client-side dashboard that loads an A/B test CSV, aggregates it per variant and market, and shows
metric deltas with a significance conclusion. No backend.

## Folder map

```
src/
  main.tsx              entry: global styles + <App />
  app/                  App shell (data loading, upload, layout of the page); hash route `#/about` (useSyncExternalStore on hashchange) swaps the dashboard for AboutPage
  styles/               global CSS tokens (light + dark themes)
  components/           one folder per UI component; tests sit next to the component where one exists (currently only Dashboard)
    Dashboard/ MetricTable/ ConclusionBanner/ Filters/
    UploadControl/ EditLayoutDialog/ ThemeToggle/ Tip/
    AboutPage/          the "A note from me" page, shown instead of the dashboard
  core/                 business logic, pure TypeScript, no React
    types.ts            shared data types (DataRow, ParseResult, ValueFormat)
    data/               CSV parsing, fetching the bundled CSV, upload validation
    metrics/            metric registry, aggregation, deltas, number formatting
    significance/       two-proportion z-test and the conclusion text
    view/               user view preferences (column/row order, pins, expanded state)
  utils/                generic helpers, not tied to A/B logic
    theme/              light/dark/system theme handling
  test/                 shared test setup and the toolchain smoke test
```

Every folder has an `index.ts` that re-exports its public API. Import through it
(`import { parseCsv } from '@/core/data'`), never from another folder's internal file. Inside a
folder use relative imports (`./parse.ts`). `@` is an alias for `src` (see `vite.config.ts` and
`tsconfig.app.json`).

Exception: shared data types are imported from `@/core/types` (a single file, not a folder barrel). The types module is imported directly to avoid import cycles inside `core`.

## Dependency direction

```
app -> components -> core / utils
```

`core` and `utils` never import from `components` or `app`. `core/significance` depends on
`core/metrics`; in production code `core/data`, `core/metrics` and `core/view` depend only on `core/types` (`calc.test.ts` also imports `@/core/data` in tests).

## Where state lives

- React state lives in `app/App.tsx` (loaded rows) and `components/Dashboard` (filters, selection).
- Persisted preferences use `localStorage`:
  - `core/view`: `ab-dashboard:v1:conclusion` (conclusion bar expanded) and
    `ab-dashboard:v1:rows` (row order and pins), plus `ab-dashboard:v1:columns:<test_id>` (column order per test).
  - `utils/theme`: `ab-dashboard:v1:theme` (saved theme choice).
- Stored values are validated on read; bad or missing data falls back to defaults.

## Adding a metric without a rebuild of the logic

Metrics are described in the `METRICS` registry in `core/metrics/metrics.ts` (label, format, direction, aggregation). A metric that appears in the CSV but is not in the registry is still shown: `getMetricConfig`
falls back to a neutral row (no good/bad colouring), summed or weighted by purchases depending on the CSV value format. To give a new
metric a label or direction, add one registry entry; no other code changes.

## Effective markets

`effectiveMarkets` (`core/metrics/calc.ts`) keeps the selected markets present in every variant; the table and the verdict use only those, and derived metrics (table and verdict alike) sum numerator and denominator through the shared `pairedTotals` helper so they cannot diverge.

## Tests

Tests live next to the code they test (`parse.ts` and `parse.test.ts` in the same folder).
Shared setup is `src/test/setup.ts`, wired through `test.setupFiles` in `vite.config.ts`. Run with
`npm test`; other checks: `npm run build`, `npx oxlint --deny-warnings`.
