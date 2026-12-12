import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  aggregate,
  computeDelta,
  effectiveMarkets,
  listMarkets,
  listMetrics,
  listTests,
  listVariants,
  metricFormat,
  pairedTotals,
} from './calc.ts'
import { getMetricConfig } from './metrics.ts'
import { parseCsv } from '@/core/data'
import type { DataRow, ValueFormat } from '@/core/types'

function r(
  variant: string,
  market: string,
  metric: string,
  value: number,
  format: ValueFormat = 'integer',
  test = 'T',
): DataRow {
  return {
    dataset_label: 'EXAMPLE',
    test_id: test,
    test_name: 'Test',
    variant,
    market_group: market,
    period_start: '2026-10-01',
    period_end: '2026-10-21',
    metric,
    value,
    value_format: format,
    notes: '',
  }
}

const parsed = parseCsv(readFileSync('public/assessment-sample-ab-test-data.EXAMPLE.csv', 'utf8'))
if (!parsed.ok) throw new Error(parsed.error)
const sample = parsed.rows

function all(test: string): Set<string> {
  return new Set(listMarkets(sample, test))
}

function val(test: string, variant: string, metric: string, markets = all(test)): number {
  const v = aggregate(sample, test, variant, markets, metric)
  if (v === null) throw new Error('unexpected null')
  return v
}

const pct = (v: number, d: number) => (v * 100).toFixed(d)

describe('aggregate', () => {
  it('sums counters across selected markets', () => {
    const rows = [
      r('Control', 'US', 'sessions', 100),
      r('Control', 'GB', 'sessions', 50),
      r('Control', 'CA', 'sessions', 1000),
    ]
    expect(aggregate(rows, 'T', 'Control', new Set(['US', 'GB']), 'sessions')).toBe(150)
  })

  it('derives rates from sums, not an average of per-market rates', () => {
    const rows = [
      r('Control', 'US', 'sessions', 100),
      r('Control', 'US', 'purchases', 10),
      r('Control', 'GB', 'sessions', 900),
      r('Control', 'GB', 'purchases', 10),
    ]
    // 20/1000 = 2%; an average of 10% and 1.1% would be about 5.6%
    expect(aggregate(rows, 'T', 'Control', new Set(['US', 'GB']), 'conversion_rate')).toBeCloseTo(
      0.02,
      10,
    )
  })

  it('T001 oracles (CR, AOV, RPV, upsell, subscription) all markets', () => {
    expect(pct(val('T001-EXAMPLE', 'Control', 'conversion_rate'), 3)).toBe('3.864')
    expect(val('T001-EXAMPLE', 'Control', 'aov').toFixed(2)).toBe('49.32')
    expect(val('T001-EXAMPLE', 'Control', 'revenue_per_visitor').toFixed(4)).toBe('1.9054')
    expect(pct(val('T001-EXAMPLE', 'Control', 'upsell_take_rate'), 1)).toBe('26.9')
    expect(pct(val('T001-EXAMPLE', 'Control', 'subscription_rate'), 1)).toBe('40.1')
    expect(pct(val('T001-EXAMPLE', 'V2-FAQ', 'conversion_rate'), 3)).toBe('4.337')
    expect(val('T001-EXAMPLE', 'V2-FAQ', 'aov').toFixed(2)).toBe('48.75')
    expect(val('T001-EXAMPLE', 'V2-FAQ', 'revenue_per_visitor').toFixed(4)).toBe('2.1147')
    expect(pct(val('T001-EXAMPLE', 'V2-FAQ', 'upsell_take_rate'), 1)).toBe('28.9')
    expect(pct(val('T001-EXAMPLE', 'V2-FAQ', 'subscription_rate'), 1)).toBe('42.4')
  })

  it('T002 oracles for 3 variants', () => {
    const t = 'T002-EXAMPLE'
    const expected: [string, string, string, string, string, string][] = [
      ['Control', '3.362', '49.49', '1.6640', '23.5', '35.5'],
      ['V1-Headline', '3.860', '50.25', '1.9398', '24.9', '37.0'],
      ['V2-Headline', '2.936', '50.00', '1.4682', '22.9', '34.5'],
    ]
    for (const [v, cr, aov, rpv, up, sub] of expected) {
      expect(pct(val(t, v, 'conversion_rate'), 3)).toBe(cr)
      expect(val(t, v, 'aov').toFixed(2)).toBe(aov)
      expect(val(t, v, 'revenue_per_visitor').toFixed(4)).toBe(rpv)
      expect(pct(val(t, v, 'upsell_take_rate'), 1)).toBe(up)
      expect(pct(val(t, v, 'subscription_rate'), 1)).toBe(sub)
    }
  })

  it('single-market selection recomputes', () => {
    // Hand computed from the CSV: T001 Control US 736 / 18400 purchases per session, revenue 36800
    const us = new Set(['US'])
    expect(val('T001-EXAMPLE', 'Control', 'sessions', us)).toBe(18400)
    expect(pct(val('T001-EXAMPLE', 'Control', 'conversion_rate', us), 3)).toBe('4.000')
    expect(val('T001-EXAMPLE', 'Control', 'aov', us).toFixed(2)).toBe('50.00')
    expect(val('T001-EXAMPLE', 'Control', 'revenue_per_visitor', us).toFixed(4)).toBe('2.0000')
  })

  it('weighted rate weights by purchases and skips a market without a purchases row', () => {
    const rows = [
      r('Control', 'US', 'upsell_take_rate', 0.1, 'rate'),
      r('Control', 'US', 'purchases', 100),
      r('Control', 'GB', 'upsell_take_rate', 0.4, 'rate'),
      r('Control', 'GB', 'purchases', 300),
      r('Control', 'CA', 'upsell_take_rate', 0.9, 'rate'),
    ]
    const both = new Set(['US', 'GB'])
    // (0.1*100 + 0.4*300) / 400 = 0.325 (a plain average would be 0.25)
    expect(aggregate(rows, 'T', 'Control', both, 'upsell_take_rate')).toBeCloseTo(0.325, 10)
    // CA has the rate but no purchases row: excluded
    expect(aggregate(rows, 'T', 'Control', new Set(['US', 'GB', 'CA']), 'upsell_take_rate')).toBeCloseTo(
      0.325,
      10,
    )
    expect(aggregate(rows, 'T', 'Control', new Set(['CA']), 'upsell_take_rate')).toBeNull()
  })

  it('sessions 0 -> CR/RPV null', () => {
    const rows = [
      r('Control', 'US', 'sessions', 0),
      r('Control', 'US', 'purchases', 5),
      r('Control', 'US', 'revenue', 100, 'currency_usd'),
    ]
    const us = new Set(['US'])
    expect(aggregate(rows, 'T', 'Control', us, 'conversion_rate')).toBeNull()
    expect(aggregate(rows, 'T', 'Control', us, 'revenue_per_visitor')).toBeNull()
  })

  it('purchases 0 -> AOV and weighted rates null', () => {
    const rows = [
      r('Control', 'US', 'sessions', 100),
      r('Control', 'US', 'purchases', 0),
      r('Control', 'US', 'revenue', 0, 'currency_usd'),
      r('Control', 'US', 'upsell_take_rate', 0.3, 'rate'),
    ]
    const us = new Set(['US'])
    expect(aggregate(rows, 'T', 'Control', us, 'aov')).toBeNull()
    expect(aggregate(rows, 'T', 'Control', us, 'upsell_take_rate')).toBeNull()
    expect(aggregate(rows, 'T', 'Control', us, 'conversion_rate')).toBe(0)
  })

  it('missing variant row -> null', () => {
    const rows = [r('Control', 'US', 'sessions', 100), r('Control', 'US', 'purchases', 5)]
    const us = new Set(['US'])
    expect(aggregate(rows, 'T', 'V2', us, 'sessions')).toBeNull()
    expect(aggregate(rows, 'T', 'V2', us, 'conversion_rate')).toBeNull()
    expect(aggregate(rows, 'T', 'Control', us, 'revenue')).toBeNull()
  })

  it('does not combine rows of different tests', () => {
    const rows = [r('Control', 'US', 'sessions', 100, 'integer', 'A'), r('Control', 'US', 'sessions', 7, 'integer', 'B')]
    expect(aggregate(rows, 'A', 'Control', new Set(['US']), 'sessions')).toBe(100)
  })

  it('unknown rate metric weighted, unknown integer summed, direction neutral', () => {
    const rows = [
      r('Control', 'US', 'purchases', 100),
      r('Control', 'GB', 'purchases', 300),
      r('Control', 'US', 'bounce_rate', 0.1, 'rate'),
      r('Control', 'GB', 'bounce_rate', 0.4, 'rate'),
      r('Control', 'US', 'refunds', 2),
      r('Control', 'GB', 'refunds', 3),
    ]
    const m = new Set(['US', 'GB'])
    expect(aggregate(rows, 'T', 'Control', m, 'bounce_rate')).toBeCloseTo(0.325, 10)
    expect(aggregate(rows, 'T', 'Control', m, 'refunds')).toBe(5)
    expect(getMetricConfig('bounce_rate', 'rate').direction).toBe('neutral')
    expect(getMetricConfig('refunds', 'integer').direction).toBe('neutral')
  })
})

describe('listings', () => {
  it('lists tests and markets in file order', () => {
    expect(listTests(sample)).toEqual(['T001-EXAMPLE', 'T002-EXAMPLE'])
    expect(listMarkets(sample, 'T001-EXAMPLE')).toEqual(['US', 'GB', 'CA'])
    expect(listMarkets(sample, 'T002-EXAMPLE')).toEqual(['US', 'AU'])
  })

  it('variants Control first; no Control keeps file order', () => {
    const rows = [r('V2', 'US', 'sessions', 1), r('Control', 'US', 'sessions', 1), r('V1', 'US', 'sessions', 1)]
    expect(listVariants(rows, 'T')).toEqual(['Control', 'V2', 'V1'])
    const noControl = [r('V2', 'US', 'sessions', 1), r('V1', 'US', 'sessions', 1)]
    expect(listVariants(noControl, 'T')).toEqual(['V2', 'V1'])
    expect(listVariants(sample, 'T002-EXAMPLE')).toEqual(['Control', 'V1-Headline', 'V2-Headline'])
  })

  it('metric order known then unknown', () => {
    const rows = [
      r('Control', 'US', 'zeta', 1),
      r('Control', 'US', 'revenue', 1, 'currency_usd'),
      r('Control', 'US', 'alpha', 1),
      r('Control', 'US', 'sessions', 1),
    ]
    expect(listMetrics(rows, 'T')).toEqual([
      'sessions',
      'revenue',
      'revenue_per_visitor',
      'zeta',
      'alpha',
    ])
    expect(listMetrics(sample, 'T001-EXAMPLE')).toEqual([
      'sessions',
      'add_to_cart',
      'checkout_started',
      'purchases',
      'revenue',
      'conversion_rate',
      'aov',
      'revenue_per_visitor',
      'upsell_take_rate',
      'subscription_rate',
      'first_rebill_refund_rate',
    ])
  })
})

describe('computeDelta', () => {
  function change(c: number, v: number, f: ValueFormat, d: Parameters<typeof computeDelta>[3]) {
    const x = computeDelta(c, v, f, d)
    if (x.kind !== 'change') throw new Error('expected change')
    return x
  }

  it('Better/Worse for higher-is-better metrics', () => {
    expect(change(10, 12, 'integer', 'higher')).toMatchObject({ label: 'Better', tone: 'good', up: true })
    expect(change(10, 8, 'integer', 'higher')).toMatchObject({ label: 'Worse', tone: 'bad', up: false })
  })

  it('first_rebill_refund_rate is lower-is-better', () => {
    const cfg = getMetricConfig('first_rebill_refund_rate', 'rate')
    expect(cfg.direction).toBe('lower')
    expect(change(0.05, 0.03, 'rate', cfg.direction)).toMatchObject({ label: 'Better', tone: 'good', up: false })
    expect(change(0.05, 0.07, 'rate', cfg.direction)).toMatchObject({ label: 'Worse', tone: 'bad', up: true })
  })

  it('Better/Worse only for the listed metrics, others neutral Up/Down', () => {
    const better = ['purchases', 'revenue', 'conversion_rate', 'aov', 'revenue_per_visitor', 'upsell_take_rate', 'subscription_rate']
    for (const m of better) expect(getMetricConfig(m, 'integer').direction).toBe('higher')
    for (const m of ['sessions', 'add_to_cart', 'checkout_started', 'mystery']) {
      const d = getMetricConfig(m, 'integer').direction
      expect(d).toBe('neutral')
      expect(change(10, 12, 'integer', d)).toMatchObject({ label: 'Up', tone: 'neutral' })
      expect(change(10, 8, 'integer', d)).toMatchObject({ label: 'Down', tone: 'neutral' })
    }
    expect(getMetricConfig('mystery_rate', 'rate').direction).toBe('neutral')
  })

  it('computes pp from unrounded values and relative percent', () => {
    const d = change(0.27, 0.29, 'rate', 'higher')
    expect(d.pp).toBeCloseTo(2, 10)
    expect(d.relative).toBeCloseTo(7.4074, 3)
    expect(change(9, 10, 'integer', 'higher').pp).toBeUndefined()
  })

  it('delta zero when equal', () => {
    expect(computeDelta(5, 5, 'integer', 'higher')).toEqual({ kind: 'zero' })
  })

  it('delta none when Control 0 or null, or variant null', () => {
    expect(computeDelta(0, 5, 'integer', 'higher')).toEqual({ kind: 'none' })
    expect(computeDelta(null, 5, 'rate', 'higher')).toEqual({ kind: 'none' })
    expect(computeDelta(5, null, 'rate', 'higher')).toEqual({ kind: 'none' })
  })
})

describe('effectiveMarkets', () => {
  const both = (v: string, m: string) => [r(v, m, 'sessions', 100)]
  const rows = [...both('Control', 'US'), ...both('Control', 'GB'), ...both('B', 'US')]

  it('keeps selected markets present in every variant and names who is missing', () => {
    expect(effectiveMarkets(rows, 'T', new Set(['US', 'GB']))).toEqual({
      used: new Set(['US']),
      excluded: [{ market: 'GB', missingFor: ['B'] }],
    })
  })

  it('a market present for any metric counts, and deselected markets are ignored', () => {
    const more = [...rows, r('B', 'GB', 'purchases', 3)]
    expect(effectiveMarkets(more, 'T', new Set(['US', 'GB'])).used).toEqual(new Set(['US', 'GB']))
    expect(effectiveMarkets(rows, 'T', new Set(['US']))).toEqual({
      used: new Set(['US']),
      excluded: [],
    })
  })

  it('lists several variants missing in one market, and an empty intersection', () => {
    const three = [
      ...both('Control', 'DE'),
      ...both('V1', 'US'),
      ...both('V2', 'US'),
      ...both('Control', 'US'),
    ]
    expect(effectiveMarkets(three, 'T', new Set(['DE', 'US']))).toEqual({
      used: new Set(['US']),
      excluded: [{ market: 'DE', missingFor: ['V1', 'V2'] }],
    })
    const none = [...both('Control', 'US'), ...both('B', 'GB')]
    const out = effectiveMarkets(none, 'T', new Set(['US', 'GB']))
    expect(out.used.size).toBe(0)
    expect(out.excluded).toHaveLength(2)
  })

  it('the sample data excludes nothing', () => {
    for (const t of listTests(sample)) {
      const all = new Set(listMarkets(sample, t))
      expect(effectiveMarkets(sample, t, all)).toEqual({ used: all, excluded: [] })
    }
  })
})

describe('derived metrics over markets where both parts exist', () => {
  it('conversion uses only markets that have sessions and purchases', () => {
    const rows = [
      r('Control', 'AU', 'sessions', 1000),
      r('Control', 'US', 'sessions', 1000),
      r('Control', 'US', 'purchases', 50),
    ]
    const all = new Set(['AU', 'US'])
    // US only: 50 / 1000, not 50 / 2000
    expect(aggregate(rows, 'T', 'Control', all, 'conversion_rate')).toBeCloseTo(0.05, 12)
  })

  it('aov and revenue per visitor pair their parts the same way', () => {
    const rows = [
      r('Control', 'US', 'revenue', 3000, 'currency_usd'),
      r('Control', 'US', 'purchases', 50),
      r('Control', 'GB', 'revenue', 9000, 'currency_usd'),
      r('Control', 'US', 'sessions', 1000),
      r('Control', 'GB', 'sessions', 500),
    ]
    const all = new Set(['US', 'GB'])
    expect(aggregate(rows, 'T', 'Control', all, 'aov')).toBeCloseTo(60, 12)
    // revenue 12000 over sessions 1500
    expect(aggregate(rows, 'T', 'Control', all, 'revenue_per_visitor')).toBeCloseTo(8, 12)
  })
})

describe('listMetrics and own rows of derived metrics', () => {
  const k = (v: string, m: string, metric: string, x: number, f: ValueFormat = 'integer') =>
    r(v, m, metric, x, f)

  it('lists conversion_rate, aov and revenue_per_visitor when only their inputs exist', () => {
    const rows = [
      k('Control', 'US', 'sessions', 1000),
      k('Control', 'US', 'purchases', 50),
      k('Control', 'US', 'revenue', 3000, 'currency_usd'),
    ]
    expect(listMetrics(rows, 'T')).toEqual([
      'sessions',
      'purchases',
      'revenue',
      'conversion_rate',
      'aov',
      'revenue_per_visitor',
    ])
    const all = new Set(['US'])
    expect(aggregate(rows, 'T', 'Control', all, 'conversion_rate')).toBeCloseTo(0.05, 12)
    expect(aggregate(rows, 'T', 'Control', all, 'aov')).toBeCloseTo(60, 12)
    expect(aggregate(rows, 'T', 'Control', all, 'revenue_per_visitor')).toBeCloseTo(3, 12)
  })

  it('does not list a derived metric when only one of its inputs exists', () => {
    expect(listMetrics([k('Control', 'US', 'sessions', 5)], 'T')).toEqual(['sessions'])
  })

  const own = [
    k('Control', 'US', 'conversion_rate', 0.04, 'rate'),
    k('Control', 'GB', 'conversion_rate', 0.1, 'rate'),
  ]
  const both = new Set(['US', 'GB'])

  it('only conversion_rate rows, no weights: plain mean', () => {
    expect(aggregate(own, 'T', 'Control', both, 'conversion_rate')).toBeCloseTo(0.07, 12)
  })

  it('weighted by purchases when purchases rows exist (and conversion inputs are absent)', () => {
    const rows = [...own, k('Control', 'US', 'purchases', 30), k('Control', 'GB', 'purchases', 10)]
    // (0.04*30 + 0.10*10) / 40 = 0.055
    expect(aggregate(rows, 'T', 'Control', both, 'conversion_rate')).toBeCloseTo(0.055, 12)
  })

  it('weighted by sessions when there are sessions but no purchases rows', () => {
    const rows = [...own, k('Control', 'US', 'sessions', 900), k('Control', 'GB', 'sessions', 100)]
    // (0.04*900 + 0.10*100) / 1000 = 0.046
    expect(aggregate(rows, 'T', 'Control', both, 'conversion_rate')).toBeCloseTo(0.046, 12)
  })

  it('weights come only from markets in the set; total weight 0 gives null', () => {
    const rows = [...own, k('Control', 'US', 'purchases', 30), k('Control', 'GB', 'purchases', 10)]
    expect(aggregate(rows, 'T', 'Control', new Set(['GB']), 'conversion_rate')).toBeCloseTo(0.1, 12)
    const zero = [...own, k('Control', 'US', 'purchases', 0), k('Control', 'GB', 'purchases', 0)]
    expect(aggregate(zero, 'T', 'Control', both, 'conversion_rate')).toBeNull()
  })

  it('purchases outrank sessions as the weight when both exist (aov own rows, no revenue rows)', () => {
    const rows = [
      k('Control', 'US', 'aov', 40, 'currency_usd'),
      k('Control', 'GB', 'aov', 100, 'currency_usd'),
      k('Control', 'US', 'purchases', 30),
      k('Control', 'GB', 'purchases', 10),
      k('Control', 'US', 'sessions', 100),
      k('Control', 'GB', 'sessions', 900),
    ]
    // by purchases: (40 * 30 + 100 * 10) / 40 = 55; by sessions it would be 94
    expect(aggregate(rows, 'T', 'Control', both, 'aov')).toBeCloseTo(55, 12)
  })

  it('no own rows and no inputs gives null', () => {
    expect(
      aggregate([k('Control', 'US', 'bounce', 0.1, 'rate')], 'T', 'Control', both, 'aov'),
    ).toBeNull()
  })
})

describe('metricFormat', () => {
  it('known derived metrics without rows use their registry format, unknown ones integer', () => {
    const rows = [r('Control', 'US', 'sessions', 1)]
    expect(metricFormat(rows, 'T', 'conversion_rate')).toBe('rate')
    expect(metricFormat(rows, 'T', 'aov')).toBe('currency_usd')
    expect(metricFormat(rows, 'T', 'revenue_per_visitor')).toBe('currency_usd')
    expect(metricFormat(rows, 'T', 'mystery')).toBe('integer')
  })

  it('a metric with rows keeps the format the file gives it', () => {
    const rows = [
      r('Control', 'US', 'mystery', 0.2, 'rate'),
      r('Control', 'US', 'aov', 5, 'integer'),
    ]
    expect(metricFormat(rows, 'T', 'mystery')).toBe('rate')
    expect(metricFormat(rows, 'T', 'aov')).toBe('integer')
  })
})

describe('pairedTotals', () => {
  const rows = [
    r('Control', 'US', 'sessions', 1000),
    r('Control', 'US', 'purchases', 50),
    r('Control', 'GB', 'sessions', 1000),
    r('B', 'US', 'sessions', 1000),
    r('B', 'US', 'purchases', 52),
    r('B', 'GB', 'sessions', 1000),
    r('B', 'GB', 'purchases', 40),
  ]
  const both = new Set(['US', 'GB'])

  it('sums both parts only over the arm markets where both exist', () => {
    expect(pairedTotals(rows, 'T', 'Control', both, 'purchases', 'sessions')).toEqual({
      num: 50,
      den: 1000,
    })
    expect(pairedTotals(rows, 'T', 'B', both, 'purchases', 'sessions')).toEqual({
      num: 92,
      den: 2000,
    })
    expect(pairedTotals(rows, 'T', 'B', new Set(['GB']), 'purchases', 'sessions')).toEqual({
      num: 40,
      den: 1000,
    })
  })

  it('returns null when no market has both parts', () => {
    expect(pairedTotals(rows, 'T', 'Control', new Set(['GB']), 'purchases', 'sessions')).toBeNull()
    expect(pairedTotals(rows, 'T', 'Control', both, 'revenue', 'sessions')).toBeNull()
  })
})

describe('weights of pre-aggregated derived metrics', () => {
  const k = (m: string, metric: string, x: number, f: ValueFormat = 'integer') =>
    r('Control', m, metric, x, f)
  const both = new Set(['US', 'GB'])

  it('revenue_per_visitor is weighted by sessions even when purchases exist', () => {
    const rows = [
      k('US', 'revenue_per_visitor', 1, 'currency_usd'),
      k('GB', 'revenue_per_visitor', 2, 'currency_usd'),
      k('US', 'sessions', 1000),
      k('GB', 'sessions', 100),
      k('US', 'purchases', 10),
      k('GB', 'purchases', 10),
    ]
    // (1 * 1000 + 2 * 100) / 1100 = 1.0909; by purchases it would be 1.5
    expect(aggregate(rows, 'T', 'Control', both, 'revenue_per_visitor')).toBeCloseTo(1.2 / 1.1, 12)
  })

  it('revenue_per_visitor falls back to purchases, then a plain mean', () => {
    const own = [
      k('US', 'revenue_per_visitor', 1, 'currency_usd'),
      k('GB', 'revenue_per_visitor', 2, 'currency_usd'),
    ]
    const withPurchases = [...own, k('US', 'purchases', 30), k('GB', 'purchases', 10)]
    // (1 * 30 + 2 * 10) / 40 = 1.25
    expect(aggregate(withPurchases, 'T', 'Control', both, 'revenue_per_visitor')).toBeCloseTo(
      1.25,
      12,
    )
    expect(aggregate(own, 'T', 'Control', both, 'revenue_per_visitor')).toBeCloseTo(1.5, 12)
  })

  it('aov falls back to sessions when there are no purchases rows', () => {
    const rows = [
      k('US', 'aov', 40, 'currency_usd'),
      k('GB', 'aov', 100, 'currency_usd'),
      k('US', 'sessions', 900),
      k('GB', 'sessions', 100),
    ]
    // (40 * 900 + 100 * 100) / 1000 = 46
    expect(aggregate(rows, 'T', 'Control', both, 'aov')).toBeCloseTo(46, 12)
  })
})

describe('computeDelta rounding to zero', () => {
  it('a change that displays as 0.0% is kind zero, a real +0.1% is a change', () => {
    expect(computeDelta(10000, 10004, 'integer', 'higher')).toEqual({ kind: 'zero' })
    expect(computeDelta(10000, 9996, 'integer', 'higher')).toEqual({ kind: 'zero' })
    expect(computeDelta(0.27, 0.27001, 'rate', 'higher')).toEqual({ kind: 'zero' })
    expect(computeDelta(10000, 10010, 'integer', 'higher')).toMatchObject({
      kind: 'change',
      label: 'Better',
      up: true,
    })
    // 0.001 -> 0.0011: pp rounds to 0.0 but the relative +10% does not
    expect(computeDelta(0.001, 0.0011, 'rate', 'higher').kind).toBe('change')
  })
})
