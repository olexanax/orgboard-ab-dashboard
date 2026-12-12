import type { ValueFormat } from '@/core/types'

export type Direction = 'higher' | 'lower' | 'neutral'

export type MetricConfig =
  | { label: string; format: ValueFormat; direction: Direction; aggregation: 'sum' }
  | {
      label: string
      format: ValueFormat
      direction: Direction
      aggregation: 'derived'
      numerator: string
      denominator: string
    }
  | {
      label: string
      format: ValueFormat
      direction: Direction
      aggregation: 'weighted'
      weight: string
    }

export const KNOWN_METRIC_ORDER = [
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
] as const

export const METRICS: Record<string, MetricConfig> = {
  sessions: { label: 'Sessions', format: 'integer', direction: 'neutral', aggregation: 'sum' },
  add_to_cart: {
    label: 'Add to cart',
    format: 'integer',
    direction: 'neutral',
    aggregation: 'sum',
  },
  checkout_started: {
    label: 'Checkout started',
    format: 'integer',
    direction: 'neutral',
    aggregation: 'sum',
  },
  purchases: { label: 'Purchases', format: 'integer', direction: 'higher', aggregation: 'sum' },
  revenue: { label: 'Revenue', format: 'currency_usd', direction: 'higher', aggregation: 'sum' },
  conversion_rate: {
    label: 'Conversion rate',
    format: 'rate',
    direction: 'higher',
    aggregation: 'derived',
    numerator: 'purchases',
    denominator: 'sessions',
  },
  aov: {
    label: 'AOV',
    format: 'currency_usd',
    direction: 'higher',
    aggregation: 'derived',
    numerator: 'revenue',
    denominator: 'purchases',
  },
  revenue_per_visitor: {
    label: 'Revenue per visitor',
    format: 'currency_usd',
    direction: 'higher',
    aggregation: 'derived',
    numerator: 'revenue',
    denominator: 'sessions',
  },
  upsell_take_rate: {
    label: 'Upsell take rate',
    format: 'rate',
    direction: 'higher',
    aggregation: 'weighted',
    weight: 'purchases',
  },
  subscription_rate: {
    label: 'Subscription rate',
    format: 'rate',
    direction: 'higher',
    aggregation: 'weighted',
    weight: 'purchases',
  },
  first_rebill_refund_rate: {
    label: 'First rebill refund rate',
    format: 'rate',
    direction: 'lower',
    aggregation: 'weighted',
    weight: 'purchases',
  },
}

/** Readable label for an unknown metric: underscore runs become one space, first letter uppercased. */
export function humanizeMetricName(raw: string): string {
  const words = raw.split(/_+/).filter((part) => part !== '')
  if (words.length === 0) return raw
  const text = words.join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Config for a metric; unknown metrics fall back by value_format (rate -> weighted by purchases, else summed). */
export function getMetricConfig(metric: string, valueFormat: ValueFormat): MetricConfig {
  const known = Object.hasOwn(METRICS, metric) ? METRICS[metric] : undefined
  if (known) return known
  if (valueFormat === 'rate') {
    return {
      label: humanizeMetricName(metric),
      format: valueFormat,
      direction: 'neutral',
      aggregation: 'weighted',
      weight: 'purchases',
    }
  }
  return {
    label: humanizeMetricName(metric),
    format: valueFormat,
    direction: 'neutral',
    aggregation: 'sum',
  }
}
