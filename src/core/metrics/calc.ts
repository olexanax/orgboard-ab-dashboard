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

/** Known metrics in fixed order, then any other metric in file order; only those present. */
export function listMetrics(rows: DataRow[], test: string): string[] {
  const present = unique(rows.filter((r) => r.test_id === test).map((r) => r.metric))
  const known = KNOWN_METRIC_ORDER.filter((m) => present.includes(m))
  const knownSet = new Set<string>(KNOWN_METRIC_ORDER)
  return [...known, ...present.filter((m) => !knownSet.has(m))]
}

/** value_format of the first row of this metric in the test (falls back to the whole data, then integer). */
export function metricFormat(rows: DataRow[], test: string, metric: string): ValueFormat {
  const row =
    rows.find((r) => r.test_id === test && r.metric === metric) ??
    rows.find((r) => r.metric === metric)
  return row ? row.value_format : 'integer'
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
    const num = sumOf(get(config.numerator))
    const den = sumOf(get(config.denominator))
    if (num === null || den === null || den === 0) return null
    return num / den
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
  return format === 'rate' ? { ...change, pp: (variant - control) * 100 } : change
}
