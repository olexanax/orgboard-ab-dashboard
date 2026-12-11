import * as Collapsible from '@radix-ui/react-collapsible'
import { listVariants } from '../lib/calc.ts'
import { conclusionLines } from '../lib/significance.ts'
import type { DataRow } from '../lib/types.ts'
import { conclusionSummary } from '../lib/view.ts'
import { Tip } from './Tip.tsx'

interface ConclusionBannerProps {
  rows: DataRow[]
  test: string
  markets: ReadonlySet<string>
  expanded: boolean
  onToggle: () => void
}

const CAVEATS = [
  'Significance is computed for conversion rate only; revenue per visitor has no per-order variance data.',
  'Several variants are compared with Control without correction for multiple comparisons.',
  'Short test period and small samples: treat results as indicative.',
]

export function ConclusionBanner({
  rows,
  test,
  markets,
  expanded,
  onToggle,
}: ConclusionBannerProps) {
  const lines = conclusionLines(rows, test, markets)
  return (
    <Collapsible.Root asChild open={expanded} onOpenChange={() => onToggle()}>
      <section className="conclusion" aria-label="Conclusion">
        <div className="conclusion__header">
          <h2 className="conclusion__title">
            <Tip text="Collapse or expand the conclusion.">
              <Collapsible.Trigger asChild>
                <button type="button" className="conclusion__bar" aria-label="Conclusion">
                  Conclusion
                  {!expanded && (
                    <span className="conclusion__summary">
                      {conclusionSummary(listVariants(rows, test), lines)}
                    </span>
                  )}
                  <span className="conclusion__toggle" aria-hidden="true">
                    {expanded ? 'Hide' : 'Show'}
                    <span className="conclusion__chevron">{expanded ? '\u25B4' : '\u25BE'}</span>
                  </span>
                </button>
              </Collapsible.Trigger>
            </Tip>
          </h2>
        </div>
        <Collapsible.Content>
          <ul className="conclusion__lines">
            {lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          <ul className="conclusion__caveats">
            {CAVEATS.map((caveat) => (
              <li key={caveat}>{caveat}</li>
            ))}
          </ul>
        </Collapsible.Content>
      </section>
    </Collapsible.Root>
  )
}
