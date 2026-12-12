import { describe, expect, it } from 'vitest'
import { getMetricConfig, humanizeMetricName, KNOWN_METRIC_ORDER, METRICS } from './metrics'

describe('humanizeMetricName', () => {
  it.each([
    ['repeat_purchase_rate', 'Repeat purchase rate'],
    ['bounce_rate', 'Bounce rate'],
    ['day_7_retention', 'Day 7 retention'],
    ['NPS__score', 'NPS score'],
    ['_x_', 'X'],
    ['x', 'X'],
    ['Revenue2', 'Revenue2'],
  ])('turns %s into %s', (raw, label) => {
    expect(humanizeMetricName(raw)).toBe(label)
  })

  it('returns the raw text when only underscores or nothing is left', () => {
    expect(humanizeMetricName('___')).toBe('___')
    expect(humanizeMetricName('')).toBe('')
  })
})

describe('getMetricConfig', () => {
  const expectedLabels: Record<string, string> = {
    sessions: 'Sessions',
    add_to_cart: 'Add to cart',
    checkout_started: 'Checkout started',
    purchases: 'Purchases',
    revenue: 'Revenue',
    conversion_rate: 'Conversion rate',
    aov: 'AOV',
    revenue_per_visitor: 'Revenue per visitor',
    upsell_take_rate: 'Upsell take rate',
    subscription_rate: 'Subscription rate',
    first_rebill_refund_rate: 'First rebill refund rate',
  }

  it('keeps the exact label of all 11 known metrics', () => {
    expect(KNOWN_METRIC_ORDER).toHaveLength(11)
    for (const [metric, label] of Object.entries(expectedLabels)) {
      expect(getMetricConfig(metric, 'integer').label).toBe(label)
      expect(METRICS[metric].label).toBe(label)
    }
    expect(Object.keys(METRICS).sort()).toEqual(Object.keys(expectedLabels).sort())
  })

  it('labels an unknown rate metric with the humanised name', () => {
    const config = getMetricConfig('bounce_rate', 'rate')
    expect(config).toMatchObject({
      label: 'Bounce rate',
      format: 'rate',
      direction: 'neutral',
      aggregation: 'weighted',
      weight: 'purchases',
    })
  })

  it('labels an unknown non-rate metric with the humanised name', () => {
    const config = getMetricConfig('day_7_retention', 'integer')
    expect(config).toMatchObject({
      label: 'Day 7 retention',
      format: 'integer',
      direction: 'neutral',
      aggregation: 'sum',
    })
  })

  it('does not register unknown metrics under the raw or the humanised name', () => {
    getMetricConfig('bounce_rate', 'rate')
    expect(Object.hasOwn(METRICS, 'bounce_rate')).toBe(false)
    expect(Object.hasOwn(METRICS, 'Bounce rate')).toBe(false)
  })

  it.each([
    ['constructor', 'Constructor'],
    ['__proto__', 'Proto'],
    ['toString', 'ToString'],
  ])('treats prototype-like name %s as unknown, labelled %s', (name, label) => {
    for (const format of ['rate', 'integer'] as const) {
      const config = getMetricConfig(name, format)
      expect(config.label).toBe(label)
      expect(config.direction).toBe('neutral')
      expect(Object.values(METRICS)).not.toContain(config)
    }
  })
})
