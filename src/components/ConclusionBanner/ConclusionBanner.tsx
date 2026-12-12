import * as Collapsible from '@radix-ui/react-collapsible'
import { listVariants } from '@/core/metrics'
import { conclusionLines, verdictPill, type VerdictKind } from '@/core/significance'
import type { DataRow } from '@/core/types'
import { conclusionSummary } from '@/core/view'

interface ConclusionBannerProps {
  rows: DataRow[]
  test: string
  markets: ReadonlySet<string>
  expanded: boolean
  onToggle: () => void
}

function pillTone(kind: VerdictKind): 'good' | 'bad' | 'neutral' {
  if (kind === 'winner') return 'good'
  if (kind === 'worse') return 'bad'
  return 'neutral'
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
          </h2>
        </div>
        <Collapsible.Content>
          <ul className="conclusion__lines">
            {lines.map((line, i) => {
              const pill = verdictPill(line.kind)
              if (pill === null) return <li key={i}>{line.text}</li>
              return (
                <li key={i} className="conclusion__line">
                  <span className={`conclusion__pill conclusion__pill--${pillTone(line.kind)}`}>
                    {pill}
                  </span>{' '}
                  <span className="conclusion__text">{line.text}</span>
                  {line.stats && (
                    <>
                      {' '}
                      <span className="conclusion__stats">{line.stats}</span>
                    </>
                  )}
                </li>
              )
            })}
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
