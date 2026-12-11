import { useLayoutEffect, useRef, useState } from 'react'
import { listMarkets, listMetrics, listTests, listVariants } from '../lib/calc.ts'
import type { DataRow } from '../lib/types.ts'
import {
  loadColumns,
  clearView,
  displayedRows,
  isDefaultView,
  loadExpanded,
  loadRowPrefs,
  moveColumn,
  moveRow,
  resolveColumns,
  saveColumns,
  saveExpanded,
  saveRowPrefs,
  togglePin,
} from '../lib/view.ts'
import { MarketChips, TestTabs } from './Filters.tsx'
import { ConclusionBanner } from './ConclusionBanner.tsx'
import { MetricTable } from './MetricTable.tsx'

interface DashboardProps {
  rows: DataRow[]
  isSample?: boolean
}

export function Dashboard({ rows, isSample = true }: DashboardProps) {
  const tests = listTests(rows)
  const [selectedTest, setSelectedTest] = useState<string | null>(null)
  const [deselected, setDeselected] = useState<ReadonlySet<string>>(new Set())
  const [expanded, setExpanded] = useState(loadExpanded)
  const [rowPrefs, setRowPrefs] = useState(loadRowPrefs)
  const [columnsByTest, setColumnsByTest] = useState<ReadonlyMap<string, readonly string[] | null>>(
    () =>
      new Map<string, readonly string[] | null>(
        tests[0] === undefined ? [] : [[tests[0], loadColumns(tests[0])]],
      ),
  )
  const sectionRef = useRef<HTMLElement>(null)
  const focusAfterReset = useRef(false)

  useLayoutEffect(() => {
    if (!focusAfterReset.current) return
    focusAfterReset.current = false
    const section = sectionRef.current
    if (section === null) return
    const target =
      section.querySelector<HTMLButtonElement>('.conclusion__title button') ??
      section.querySelector<HTMLButtonElement>('button:not(:disabled)')
    target?.focus()
  })

  const test = selectedTest !== null && tests.includes(selectedTest) ? selectedTest : tests[0]
  if (test === undefined) return null

  const markets = listMarkets(rows, test)
  const selected = new Set(markets.filter((m) => !deselected.has(m)))
  const columns = resolveColumns(columnsByTest.get(test) ?? null, listVariants(rows, test))
  const metricKeys = listMetrics(rows, test)
  const display = displayedRows(rowPrefs, metricKeys)
  const isExample = isSample && rows.some((r) => r.dataset_label.startsWith('EXAMPLE'))

  function selectTest(next: string) {
    if (!columnsByTest.has(next)) {
      const saved = loadColumns(next)
      setColumnsByTest((prev) => new Map(prev).set(next, saved))
    }
    setSelectedTest(next)
    setDeselected(new Set())
  }

  function toggleExpanded() {
    const next = !expanded
    setExpanded(next)
    saveExpanded(next)
  }

  function moveVariant(variant: string, dir: 'left' | 'right') {
    const next = moveColumn(columns, variant, dir)
    setColumnsByTest((prev) => new Map(prev).set(test, next))
    saveColumns(test, next)
  }

  function pinRow(metric: string) {
    const next = togglePin(rowPrefs, metric)
    setRowPrefs(next)
    saveRowPrefs(next)
  }

  function moveMetric(metric: string, dir: 'up' | 'down') {
    const next = moveRow(rowPrefs, metricKeys, metric, dir)
    setRowPrefs(next)
    saveRowPrefs(next)
  }

  function resetView() {
    setExpanded(true)
    setRowPrefs({ rows: [], pinned: [] })
    setColumnsByTest((prev) => new Map(prev).set(test, null))
    clearView(test)
    focusAfterReset.current = true
  }

  function toggleAll() {
    setDeselected(selected.size === markets.length ? new Set(markets) : new Set())
  }

  function toggleMarket(market: string) {
    setDeselected((prev) => {
      const next = new Set(prev)
      if (next.has(market)) next.delete(market)
      else next.add(market)
      return next
    })
  }

  return (
    <section className="dashboard" ref={sectionRef}>
      {isExample && (
        <a
          className="badge badge--link"
          href="https://drive.google.com/file/d/1UdHrMXWLSRPs6YE9f7pdg8ISymGvMR9u/view"
          target="_blank"
          rel="noopener noreferrer"
        >
          EXAMPLE DATA
        </a>
      )}
      <TestTabs tests={tests} selected={test} onSelect={selectTest} />
      <MarketChips
        markets={markets}
        selected={selected}
        onToggle={toggleMarket}
        onToggleAll={toggleAll}
      />
      <div className="view-toolbar">
        <button
          type="button"
          disabled={isDefaultView({
            expanded,
            pinned: display.pinned,
            unpinned: display.unpinned,
            defaultOrder: metricKeys,
            columns,
            defaultColumns: listVariants(rows, test),
          })}
          onClick={resetView}
        >
          Reset view
        </button>
      </div>
      {selected.size === 0 ? (
        <p className="empty-selection">Select at least one market.</p>
      ) : (
        <>
          <ConclusionBanner
            rows={rows}
            test={test}
            markets={selected}
            expanded={expanded}
            onToggle={toggleExpanded}
          />
          <MetricTable
            rows={rows}
            test={test}
            markets={selected}
            columns={columns}
            onMoveColumn={moveVariant}
            pinned={display.pinned}
            unpinned={display.unpinned}
            onTogglePin={pinRow}
            onMoveRow={moveMetric}
          />
        </>
      )}
      <p className="note">
        Upsell, subscription and first-rebill refund rates are weighted by purchases. This is an
        assumption, because the data file does not state a denominator.
      </p>
    </section>
  )
}
