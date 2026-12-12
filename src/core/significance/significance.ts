import { computeDelta, formatDelta, listVariants, pairedTotals } from '@/core/metrics'
import type { Delta } from '@/core/metrics'
import type { DataRow } from '@/core/types'

/**
 * Complementary error function: Numerical Recipes (2nd ed., section 6.2) `erfcc`,
 * Chebyshev fit with fractional error below 1.2e-7 everywhere.
 */
function erfc(x: number): number {
  const z = Math.abs(x)
  const t = 1 / (1 + 0.5 * z)
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    )
  return x >= 0 ? ans : 2 - ans
}

/** Standard normal cumulative distribution function. */
export function normalCdf(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2)
}

/** Two-sided two-proportion z-test with pooled variance; z = (variant - control) / SE. */
export function twoProportionZTest(
  controlSuccesses: number,
  controlTrials: number,
  variantSuccesses: number,
  variantTrials: number,
): { z: number; p: number } | null {
  if (controlTrials <= 0 || variantTrials <= 0) return null
  const pooled = (controlSuccesses + variantSuccesses) / (controlTrials + variantTrials)
  if (pooled <= 0 || pooled >= 1) return null
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / controlTrials + 1 / variantTrials))
  const z = (variantSuccesses / variantTrials - controlSuccesses / controlTrials) / se
  const p = Math.min(1, erfc(Math.abs(z) / Math.SQRT2))
  return { z, p }
}

export function formatZ(z: number): string {
  const text = z.toFixed(2)
  return text === '-0.00' ? '0.00' : text
}

export function formatP(p: number): string {
  if (p < 0.001) return '< 0.001'
  // Rounding must not put the shown value on the wrong side of the 0.05 threshold.
  for (let digits = 3; digits <= 6; digits++) {
    const text = p.toFixed(digits)
    if (p < 0.05 ? Number(text) < 0.05 : Number(text) >= 0.05 && (text !== '0.050' || p === 0.05)) {
      return text
    }
  }
  return p < 0.05 ? (Math.floor(p * 1e6) / 1e6).toFixed(6) : p.toFixed(6)
}

/** The p part of the sentence: `p < 0.001` for tiny values, otherwise `p = 0.002`. */
function formatPClause(p: number): string {
  return p < 0.001 ? 'p < 0.001' : `p = ${formatP(p)}`
}

export type VerdictKind =
  'winner' | 'worse' | 'not-significant' | 'mixed' | 'cannot-compute' | 'message'

export interface ConclusionLine {
  kind: VerdictKind
  variant: string | null
  text: string
  stats: string | null
}

/** The status pill word for a line kind; messages have no pill. */
export function verdictPill(kind: VerdictKind): string | null {
  switch (kind) {
    case 'winner':
      return 'Winner'
    case 'worse':
      return 'Worse'
    case 'not-significant':
    case 'mixed':
      return 'No clear difference'
    case 'cannot-compute':
      return 'Cannot compute'
    default:
      return null
  }
}

function cannotCompute(variant: string): ConclusionLine {
  return {
    kind: 'cannot-compute',
    variant,
    text: `${variant}: cannot compute a result for the selected markets (missing or zero sessions, purchases, or revenue).`,
    stats: null,
  }
}

function missingInputs(rows: DataRow[], test: string): string[] {
  return ['sessions', 'purchases', 'revenue'].filter(
    (m) => !rows.some((r) => r.test_id === test && r.metric === m),
  )
}

function relativeOf(delta: Delta): number {
  return delta.kind === 'change' ? delta.relative : 0
}

function variantLine(
  rows: DataRow[],
  test: string,
  variant: string,
  markets: ReadonlySet<string>,
): ConclusionLine {
  const absent = missingInputs(rows, test)
  if (absent.length > 0) {
    return {
      kind: 'cannot-compute',
      variant,
      text: `${variant}: no verdict: the file has no ${absent.join(', ')} rows for this test.`,
      stats: null,
    }
  }
  const arm = (v: string) => ({
    conversion: pairedTotals(rows, test, v, markets, 'purchases', 'sessions'),
    revenue: pairedTotals(rows, test, v, markets, 'revenue', 'sessions'),
  })
  const control = arm('Control')
  const other = arm(variant)
  if (
    control.conversion === null ||
    control.revenue === null ||
    other.conversion === null ||
    other.revenue === null ||
    control.conversion.den <= 0 ||
    other.conversion.den <= 0 ||
    control.revenue.den <= 0 ||
    other.revenue.den <= 0 ||
    control.revenue.num === 0
  ) {
    return cannotCompute(variant)
  }

  const stat = twoProportionZTest(
    control.conversion.num,
    control.conversion.den,
    other.conversion.num,
    other.conversion.den,
  )
  const rpvDelta = computeDelta(
    control.revenue.num / control.revenue.den,
    other.revenue.num / other.revenue.den,
    'integer',
    'neutral',
  )
  const crDelta = computeDelta(
    control.conversion.num / control.conversion.den,
    other.conversion.num / other.conversion.den,
    'integer',
    'neutral',
  )
  // Control conversion 0 gives no relative change (would be Infinity): treated as cannot compute.
  if (stat === null || rpvDelta.kind === 'none' || crDelta.kind === 'none') {
    return cannotCompute(variant)
  }

  const rpv = formatDelta(rpvDelta, 'integer')
  const cr = formatDelta(crDelta, 'integer')
  const rpvChange = relativeOf(rpvDelta)
  const crChange = relativeOf(crDelta)
  const mixed: ConclusionLine = {
    kind: 'mixed',
    variant,
    text: `${variant}: ${rpv} revenue per visitor but conversion ${cr}. Mixed result, no winner.`,
    stats: null,
  }

  if ((rpvChange > 0 && crChange < 0) || (rpvChange < 0 && crChange > 0)) return mixed

  const stats = `(z = ${formatZ(stat.z)}, ${formatPClause(stat.p)})`
  const lead = `${variant}: ${rpv} revenue per visitor; conversion ${cr}.`
  if (stat.p >= 0.05) {
    return {
      kind: 'not-significant',
      variant,
      text: `${lead} Not yet significant, no winner.`,
      stats,
    }
  }
  if (rpvChange > 0 && crChange > 0) {
    return { kind: 'winner', variant, text: `${lead} Winner: ${variant}.`, stats }
  }
  if (rpvChange < 0 && crChange < 0) {
    return {
      kind: 'worse',
      variant,
      text: `${lead} Clearly worse than Control; Control is ahead.`,
      stats,
    }
  }
  // Significant with one change exactly 0: no AC-9 case matches, so claim no winner.
  return mixed
}

/** One banner line per non-Control variant of the test, or a single message. */
export function conclusionLines(
  rows: DataRow[],
  test: string,
  markets: ReadonlySet<string>,
): ConclusionLine[] {
  const variants = listVariants(rows, test)
  if (!variants.includes('Control')) {
    return [
      {
        kind: 'message',
        variant: null,
        text: 'No Control variant in this test, so no conclusion can be drawn.',
        stats: null,
      },
    ]
  }
  const others = variants.filter((v) => v !== 'Control')
  if (others.length === 0) {
    return [
      { kind: 'message', variant: null, text: 'No variants to compare with Control.', stats: null },
    ]
  }
  return others.map((v) => variantLine(rows, test, v, markets))
}
