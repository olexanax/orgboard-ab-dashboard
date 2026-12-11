import { useState } from 'react'
import { listMarkets, listTests } from '../lib/calc.ts'
import type { DataRow } from '../lib/types.ts'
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

  const test = selectedTest !== null && tests.includes(selectedTest) ? selectedTest : tests[0]
  if (test === undefined) return null

  const markets = listMarkets(rows, test)
  const selected = new Set(markets.filter((m) => !deselected.has(m)))
  const isExample = isSample && rows.some((r) => r.dataset_label.startsWith('EXAMPLE'))

  function selectTest(next: string) {
    setSelectedTest(next)
    setDeselected(new Set())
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
      {selected.size === 0 ? (
        <p className="empty-selection">Select at least one market.</p>
      ) : (
        <>
          <ConclusionBanner rows={rows} test={test} markets={selected} />
          <MetricTable rows={rows} test={test} markets={selected} />
        </>
      )}
      <p className="note">
        Upsell, subscription and first-rebill refund rates are weighted by purchases. This is an
        assumption, because the data file does not state a denominator.
      </p>
    </section>
  )
}
