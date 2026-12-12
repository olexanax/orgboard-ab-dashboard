import { aggregate, computeDelta, formatDelta, listVariants } from '@/core/metrics'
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
  return p < 0.001 ? '< 0.001' : p.toFixed(3)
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

function relativeOf(delta: Delta): number {
  return delta.kind === 'change' ? delta.relative : 0
}

function variantLine(
  rows: DataRow[],
  test: string,
  variant: string,
  markets: ReadonlySet<string>,
): ConclusionLine {
  const get = (v: string, metric: string) => aggregate(rows, test, v, markets, metric)
  const cSessions = get('Control', 'sessions')
  const cPurchases = get('Control', 'purchases')
  const cRevenue = get('Control', 'revenue')
  const vSessions = get(variant, 'sessions')
  const vPurchases = get(variant, 'purchases')
  const vRevenue = get(variant, 'revenue')
  if (
    cSessions === null ||
    cPurchases === null ||
    cRevenue === null ||
    vSessions === null ||
    vPurchases === null ||
    vRevenue === null ||
    cSessions <= 0 ||
    vSessions <= 0 ||
    cRevenue === 0
  ) {
    return cannotCompute(variant)
  }

  const stat = twoProportionZTest(cPurchases, cSessions, vPurchases, vSessions)
  const rpvDelta = computeDelta(cRevenue / cSessions, vRevenue / vSessions, 'integer', 'neutral')
  const crDelta = computeDelta(cPurchases / cSessions, vPurchases / vSessions, 'integer', 'neutral')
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
