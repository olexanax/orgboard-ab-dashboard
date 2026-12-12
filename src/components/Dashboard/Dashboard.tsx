import { useState } from 'react'
import {
  effectiveMarkets,
  getMetricConfig,
  listMarkets,
  listMetrics,
  listTests,
  listVariants,
  metricFormat,
} from '@/core/metrics'
import type { DataRow } from '@/core/types'
import {
  loadColumns,
  clearView,
  displayedRows,
  isDefaultView,
  loadExpanded,
  loadRowPrefs,
  moveColumnTo,
  moveRowTo,
  resolveColumns,
  saveColumns,
  saveExpanded,
  saveRowPrefs,
  togglePin,
} from '@/core/view'
import { MarketChips, TestTabs } from '@/components/Filters'
import { ConclusionBanner } from '@/components/ConclusionBanner'
import { EditLayoutDialog } from '@/components/EditLayoutDialog'
import { MetricTable } from '@/components/MetricTable'

interface DashboardProps {
  rows: DataRow[]
}

export function Dashboard({ rows }: DashboardProps) {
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
  const [layoutOpen, setLayoutOpen] = useState(false)

  const test = selectedTest !== null && tests.includes(selectedTest) ? selectedTest : tests[0]
  if (test === undefined) return null

  const markets = listMarkets(rows, test)
  const selected = new Set(markets.filter((m) => !deselected.has(m)))
  const { used, excluded } = effectiveMarkets(rows, test, selected)
  const columns = resolveColumns(columnsByTest.get(test) ?? null, listVariants(rows, test))
  const metricKeys = listMetrics(rows, test)
  const display = displayedRows(rowPrefs, metricKeys)
  const labels = new Map(
    metricKeys.map((m) => [m, getMetricConfig(m, metricFormat(rows, test, m)).label]),
  )
  const defaultColumns = listVariants(rows, test)
  const resetDisabled = isDefaultView({
    pinned: display.pinned,
    unpinned: display.unpinned,
    defaultOrder: metricKeys,
    columns,
    defaultColumns,
  })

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

  function pinRow(metric: string) {
    const next = togglePin(rowPrefs, metric)
    setRowPrefs(next)
    saveRowPrefs(next)
  }

  function reorderVariant(variant: string, target: string) {
    const next = moveColumnTo(columns, variant, target)
    setColumnsByTest((prev) => new Map(prev).set(test, next))
    saveColumns(test, next)
  }

  function reorderMetric(metric: string, target: string) {
    const next = moveRowTo(rowPrefs, metricKeys, metric, target)
    if (next === rowPrefs) return
    setRowPrefs(next)
    saveRowPrefs(next)
  }

  function resetView() {
    setRowPrefs({ rows: [], pinned: [] })
    setColumnsByTest((prev) => new Map(prev).set(test, null))
    clearView(test)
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
    <section className="dashboard">
      <TestTabs tests={tests} selected={test} onSelect={selectTest} />
      <div className="filters-row">
        <MarketChips
          markets={markets}
          selected={selected}
          onToggle={toggleMarket}
          onToggleAll={toggleAll}
        />
        <div className="view-toolbar">
          <EditLayoutDialog
            open={layoutOpen}
            onOpenChange={setLayoutOpen}
            columns={columns}
            pinned={display.pinned}
            unpinned={display.unpinned}
            labels={labels}
            resetDisabled={resetDisabled}
            onReset={resetView}
            onTogglePin={pinRow}
            onReorderColumn={reorderVariant}
            onReorderRow={reorderMetric}
          />
        </div>
      </div>
      {excluded.length > 0 && used.size > 0 && (
        <p className="market-note">
          Compared on markets present in every variant: {[...used].join(', ')}. Excluded:{' '}
          {excluded.map((e) => `${e.market} (missing for ${e.missingFor.join(', ')})`).join(', ')}.
        </p>
      )}
      {selected.size === 0 ? (
        <p className="empty-selection">Select at least one market.</p>
      ) : used.size === 0 ? (
        <p className="empty-selection">
          No market is present in every variant, so there is nothing to compare.
        </p>
      ) : (
        <>
          <ConclusionBanner
            rows={rows}
            test={test}
            markets={used}
            expanded={expanded}
            onToggle={toggleExpanded}
          />
          <MetricTable
            rows={rows}
            test={test}
            markets={used}
            columns={columns}
            pinned={display.pinned}
            unpinned={display.unpinned}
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
