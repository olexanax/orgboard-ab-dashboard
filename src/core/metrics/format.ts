import type { Delta } from './calc.ts'
import type { ValueFormat } from '@/core/types'

const DASH = '—'

const integerFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const numberFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const currencyFmt = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatValue(value: number | null, format: ValueFormat): string {
  if (value === null || !Number.isFinite(value)) return DASH
  if (format === 'integer') return integerFmt.format(value)
  if (format === 'currency_usd') return currencyFmt.format(value)
  if (format === 'number') return numberFmt.format(value)
  return `${(value * 100).toFixed(2)}%`
}

function signed(n: number, suffix: string): string {
  const text = Math.abs(n).toFixed(1)
  if (Number(text) === 0) return `${text}${suffix}`
  return `${n < 0 ? '-' : '+'}${text}${suffix}`
}

export function formatDelta(delta: Delta, format: ValueFormat): string {
  const isRate = format === 'rate'
  if (delta.kind === 'none') return isRate ? `${DASH} pp (${DASH})` : DASH
  if (delta.kind === 'zero') return isRate ? '0.0 pp (0.0%)' : '0.0%'
  const relative = signed(delta.relative, '%')
  if (isRate && delta.pp !== undefined) return `${signed(delta.pp, ' pp')} (${relative})`
  return relative
}
