import { conclusionLines } from '../lib/significance.ts'
import type { DataRow } from '../lib/types.ts'

interface ConclusionBannerProps {
  rows: DataRow[]
  test: string
  markets: ReadonlySet<string>
}

const CAVEATS = [
  'Significance is computed for conversion rate only; revenue per visitor has no per-order variance data.',
  'Several variants are compared with Control without correction for multiple comparisons.',
  'Short test period and small samples: treat results as indicative.',
]

export function ConclusionBanner({ rows, test, markets }: ConclusionBannerProps) {
  const lines = conclusionLines(rows, test, markets)
  return (
    <section className="conclusion" aria-label="Conclusion">
      <h2 className="conclusion__title">Conclusion</h2>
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
    </section>
  )
}
