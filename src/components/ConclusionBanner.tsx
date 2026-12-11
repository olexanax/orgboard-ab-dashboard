import { useId } from 'react'
import { listVariants } from '../lib/calc.ts'
import { conclusionLines } from '../lib/significance.ts'
import type { DataRow } from '../lib/types.ts'
import { conclusionSummary } from '../lib/view.ts'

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
  const bodyId = useId()
  const lines = conclusionLines(rows, test, markets)
  return (
    <section className="conclusion" aria-label="Conclusion">
      <div className="conclusion__header">
        <h2 className="conclusion__title">
          <button type="button" aria-expanded={expanded} aria-controls={bodyId} onClick={onToggle}>
            <span className="conclusion__chevron" aria-hidden="true">
              {expanded ? '\u25BE' : '\u25B8'}
            </span>
            Conclusion
          </button>
        </h2>
        {!expanded && (
          <p className="conclusion__summary">
            {conclusionSummary(listVariants(rows, test), lines)}
          </p>
        )}
      </div>
      <div id={bodyId} hidden={!expanded}>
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
      </div>
    </section>
  )
}
