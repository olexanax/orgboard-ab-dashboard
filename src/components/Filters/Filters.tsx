import { Tip } from '@/components/Tip'

interface TestTabsProps {
  tests: string[]
  selected: string
  onSelect: (test: string) => void
}

export function TestTabs({ tests, selected, onSelect }: TestTabsProps) {
  return (
    <div className="tabs" role="tablist" aria-label="Tests">
      {tests.map((test) => (
        <button
          key={test}
          type="button"
          role="tab"
          className="tabs__tab"
          aria-selected={test === selected}
          onClick={() => onSelect(test)}
        >
          {test}
        </button>
      ))}
    </div>
  )
}

interface MarketChipsProps {
  markets: string[]
  selected: ReadonlySet<string>
  onToggle: (market: string) => void
  onToggleAll: () => void
}

export function MarketChips({ markets, selected, onToggle, onToggleAll }: MarketChipsProps) {
  const allSelected = markets.length > 0 && markets.every((m) => selected.has(m))
  return (
    <div className="chips" role="group" aria-label="Markets">
      <Tip text="Select or clear all markets.">
        <button
          type="button"
          className="chips__chip chips__chip--all"
          aria-pressed={allSelected}
          onClick={onToggleAll}
        >
          All
        </button>
      </Tip>
      <span className="chips__divider" aria-hidden="true" />
      {markets.map((market) => (
        <button
          key={market}
          type="button"
          className="chips__chip"
          aria-pressed={selected.has(market)}
          onClick={() => onToggle(market)}
        >
          {market}
        </button>
      ))}
    </div>
  )
}
