import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  aggregate,
  computeDelta,
  listMarkets,
  listMetrics,
  listTests,
  listVariants,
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
    expect(listMetrics(rows, 'T')).toEqual(['sessions', 'revenue', 'zeta', 'alpha'])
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
