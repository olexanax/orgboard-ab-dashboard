import { KNOWN_METRIC_ORDER, getMetricConfig } from './metrics.ts'
import type { Direction } from './metrics.ts'
import type { DataRow, ValueFormat } from '@/core/types'

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

export function listTests(rows: DataRow[]): string[] {
  return unique(rows.map((r) => r.test_id))
}

export function listMarkets(rows: DataRow[], test: string): string[] {
  return unique(rows.filter((r) => r.test_id === test).map((r) => r.market_group))
}

/** Control first (if present), then the others in file order. */
export function listVariants(rows: DataRow[], test: string): string[] {
  const variants = unique(rows.filter((r) => r.test_id === test).map((r) => r.variant))
  return variants.includes('Control')
    ? ['Control', ...variants.filter((v) => v !== 'Control')]
    : variants
}

/** Known metrics in fixed order, then any other metric in file order; only those present or derivable. */
export function listMetrics(rows: DataRow[], test: string): string[] {
  const present = unique(rows.filter((r) => r.test_id === test).map((r) => r.metric))
  const derivable = (m: string) => {
    const config = getMetricConfig(m, 'integer')
    return (
      config.aggregation === 'derived' &&
      present.includes(config.numerator) &&
      present.includes(config.denominator)
    )
  }
  const known = KNOWN_METRIC_ORDER.filter((m) => present.includes(m) || derivable(m))
  const knownSet = new Set<string>(KNOWN_METRIC_ORDER)
  return [...known, ...present.filter((m) => !knownSet.has(m))]
}

/** value_format of the first row of this metric in the test (falls back to the whole data, then the known metric's own format, then integer). */
export function metricFormat(rows: DataRow[], test: string, metric: string): ValueFormat {
  const row =
    rows.find((r) => r.test_id === test && r.metric === metric) ??
    rows.find((r) => r.metric === metric)
  if (row) return row.value_format
  return getMetricConfig(metric, 'integer').format
}

export interface EffectiveMarkets {
  used: Set<string>
  excluded: { market: string; missingFor: string[] }[]
}

/** Selected markets in which every variant of the test has at least one row (any metric). */
export function effectiveMarkets(
  rows: DataRow[],
  test: string,
  selected: ReadonlySet<string>,
): EffectiveMarkets {
  const variants = listVariants(rows, test)
  const present = new Map<string, Set<string>>()
  for (const r of rows) {
    if (r.test_id !== test) continue
    const set = present.get(r.variant) ?? new Set<string>()
    set.add(r.market_group)
    present.set(r.variant, set)
  }
  const used = new Set<string>()
  const excluded: EffectiveMarkets['excluded'] = []
  for (const market of selected) {
    const missingFor = variants.filter((v) => !present.get(v)?.has(market))
    if (missingFor.length === 0) used.add(market)
    else excluded.push({ market, missingFor })
  }
  return { used, excluded }
}

function marketValues(
  rows: DataRow[],
  test: string,
  variant: string,
  markets: ReadonlySet<string>,
  metric: string,
): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) {
    if (
      r.test_id === test &&
      r.variant === variant &&
      r.metric === metric &&
      markets.has(r.market_group) &&
      !out.has(r.market_group)
    ) {
      out.set(r.market_group, r.value)
    }
  }
  return out
}

function sumOf(values: Map<string, number>): number | null {
  if (values.size === 0) return null
  let total = 0
  for (const v of values.values()) total += v
  return total
}

/**
 * Numerator and denominator summed only over the markets where both exist for this arm.
 * The shared rule for derived metrics, used by the table and by the verdict.
 */
export function pairedTotals(
  rows: DataRow[],
  test: string,
  variant: string,
  markets: ReadonlySet<string>,
  numerator: string,
  denominator: string,
): { num: number; den: number } | null {
  const numByMarket = marketValues(rows, test, variant, markets, numerator)
  const denByMarket = marketValues(rows, test, variant, markets, denominator)
  const both = (values: Map<string, number>, other: Map<string, number>) =>
    new Map([...values].filter(([market]) => other.has(market)))
  const num = sumOf(both(numByMarket, denByMarket))
  const den = sumOf(both(denByMarket, numByMarket))
  return num === null || den === null ? null : { num, den }
}

export function aggregate(
  rows: DataRow[],
  test: string,
  variant: string,
  markets: ReadonlySet<string>,
  metric: string,
): number | null {
  const first = rows.find((r) => r.test_id === test && r.metric === metric)
  const config = getMetricConfig(metric, first ? first.value_format : 'integer')
  const get = (m: string) => marketValues(rows, test, variant, markets, m)

  if (config.aggregation === 'sum') return sumOf(get(metric))

  if (config.aggregation === 'derived') {
    const hasRows = (m: string) => rows.some((r) => r.test_id === test && r.metric === m)
    if (!hasRows(config.numerator) || !hasRows(config.denominator)) {
      // Inputs absent: show the file's own pre-aggregated value, weighted by its own denominator, else the other counter, else a plain mean.
      const own = get(metric)
      if (own.size === 0) return null
      const weightMetric = [config.denominator, 'purchases', 'sessions'].find(hasRows)
      if (weightMetric === undefined) return sumOf(own)! / own.size
      const weights = get(weightMetric)
      let weighted = 0
      let totalWeight = 0
      for (const [market, rate] of own) {
        const w = weights.get(market)
        if (w === undefined) continue
        weighted += rate * w
        totalWeight += w
      }
      return totalWeight === 0 ? null : weighted / totalWeight
    }
    const totals = pairedTotals(rows, test, variant, markets, config.numerator, config.denominator)
    if (totals === null || totals.den === 0) return null
    return totals.num / totals.den
  }

  const rates = get(metric)
  const weights = get(config.weight)
  let weighted = 0
  let totalWeight = 0
  for (const [market, rate] of rates) {
    const w = weights.get(market)
    if (w === undefined) continue
    weighted += rate * w
    totalWeight += w
  }
  return totalWeight === 0 ? null : weighted / totalWeight
}

export type DeltaLabel = 'Better' | 'Worse' | 'Up' | 'Down'
export type DeltaTone = 'good' | 'bad' | 'neutral'

export type Delta =
  | { kind: 'none' }
  | { kind: 'zero' }
  | {
      kind: 'change'
      /** relative change in percent, e.g. 7.4 */
      relative: number
      /** percentage points (rate only), e.g. 2.0 */
      pp?: number
      up: boolean
      label: DeltaLabel
      tone: DeltaTone
    }

export function computeDelta(
  control: number | null,
  variant: number | null,
  format: ValueFormat,
  direction: Direction,
): Delta {
  if (control === null || variant === null || control === 0) return { kind: 'none' }
  if (variant === control) return { kind: 'zero' }
  const up = variant > control
  const relative = ((variant - control) / control) * 100
  let label: DeltaLabel
  let tone: DeltaTone
  if (direction === 'neutral') {
    label = up ? 'Up' : 'Down'
    tone = 'neutral'
  } else {
    const better = direction === 'higher' ? up : !up
    label = better ? 'Better' : 'Worse'
    tone = better ? 'good' : 'bad'
  }
  const change: Delta = { kind: 'change', relative, up, label, tone }
  const roundsToZero = (n: number) => Number(Math.abs(n).toFixed(1)) === 0
  const pp = (variant - control) * 100
  if (roundsToZero(relative) && (format !== 'rate' || roundsToZero(pp))) return { kind: 'zero' }
  return format === 'rate' ? { ...change, pp } : change
}
