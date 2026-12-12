import { describe, expect, it } from 'vitest'
import { computeDelta } from './calc.ts'
import { formatDelta, formatValue } from './format.ts'
import { getMetricConfig } from './metrics.ts'
import type { Direction } from './metrics.ts'
import type { ValueFormat } from '@/core/types'

function text(c: number | null, v: number | null, f: ValueFormat, d: Direction = 'higher') {
  return formatDelta(computeDelta(c, v, f, d), f)
}

describe('formatValue', () => {
  it('value formats and —', () => {
    expect(formatValue(18400, 'integer')).toBe('18,400')
    expect(formatValue(1234567, 'integer')).toBe('1,234,567')
    expect(formatValue(49.318, 'currency_usd')).toBe('$49.32')
    expect(formatValue(0.0386, 'rate')).toBe('3.86%')
    expect(formatValue(null, 'integer')).toBe('—')
    expect(formatValue(null, 'currency_usd')).toBe('—')
    expect(formatValue(null, 'rate')).toBe('—')
  })
})

describe('formatDelta', () => {
  it('+2.0 pp (+7.4%) for 0.27->0.29', () => {
    expect(text(0.27, 0.29, 'rate')).toBe('+2.0 pp (+7.4%)')
    expect(text(0.29, 0.27, 'rate')).toBe('-2.0 pp (-6.9%)')
  })

  it('tiny rate change prints 0.0 pp and 0.0% without a sign', () => {
    expect(text(0.27, 0.27001, 'rate')).toBe('0.0 pp (0.0%)')
    expect(text(0.27, 0.26999, 'rate')).toBe('0.0 pp (0.0%)')
  })

  it('relative change that rounds to zero has no sign, either direction (-0.04% / +0.04%)', () => {
    // 10000 -> 9996 is -0.04%; 10000 -> 10004 is +0.04%; both round to 0.0 at one decimal
    expect(text(10000, 9996, 'integer')).toBe('0.0%')
    expect(text(10000, 10004, 'integer')).toBe('0.0%')
    // 0.27 -> 0.270004 is +0.0015 pp and +0.0015%
    expect(text(0.27, 0.270004, 'rate')).toBe('0.0 pp (0.0%)')
    // just above the rounding edge keeps its sign: -0.06% rounds to -0.1%
    expect(text(10000, 9994, 'integer')).toBe('-0.1%')
    expect(text(10000, 10006, 'integer')).toBe('+0.1%')
  })

  it('pp value that rounds to zero but relative does not keeps the relative sign', () => {
    // 0.001 -> 0.0011 is +0.01 pp (rounds to 0.0) and +10% relative
    expect(text(0.001, 0.0011, 'rate')).toBe('0.0 pp (+10.0%)')
    expect(text(0.001, 0.0009, 'rate')).toBe('0.0 pp (-10.0%)')
  })

  it('exact zero texts', () => {
    expect(text(0.27, 0.27, 'rate')).toBe('0.0 pp (0.0%)')
    expect(text(10, 10, 'integer')).toBe('0.0%')
  })

  it('none texts', () => {
    expect(text(0, 0.3, 'rate')).toBe('— pp (—)')
    expect(text(null, 0.3, 'rate')).toBe('— pp (—)')
    expect(text(0.3, null, 'rate')).toBe('— pp (—)')
    expect(text(0, 5, 'integer')).toBe('—')
    expect(text(5, null, 'currency_usd')).toBe('—')
  })

  it('non-rate +11.1%', () => {
    expect(text(90, 100, 'integer')).toBe('+11.1%')
    expect(text(100, 90, 'currency_usd')).toBe('-10.0%')
  })

  it('output never contains NaN/Infinity/undefined', () => {
    const inputs: (number | null)[] = [null, 0, 0.27, 5, 1e-12]
    const formats: ValueFormat[] = ['integer', 'currency_usd', 'rate']
    const out: string[] = []
    for (const f of formats) {
      for (const c of inputs) {
        out.push(formatValue(c, f))
        for (const v of inputs) out.push(text(c, v, f))
      }
    }
    out.push(formatValue(NaN, 'rate'), formatValue(Infinity, 'integer'))
    for (const s of out) expect(s).not.toMatch(/NaN|Infinity|undefined/)
  })
})

describe('number format', () => {
  it('formatValue groups thousands, keeps up to 2 decimals, dash for null', () => {
    expect(formatValue(1234.567, 'number')).toBe('1,234.57')
    expect(formatValue(5, 'number')).toBe('5')
    expect(formatValue(-1234.5, 'number')).toBe('-1,234.5')
    expect(formatValue(0.5, 'number')).toBe('0.5')
    expect(formatValue(null, 'number')).toBe('—')
  })

  it('an unknown metric with format number is summed, neutral and humanised', () => {
    expect(getMetricConfig('avg_session_seconds', 'number')).toEqual({
      label: 'Avg session seconds',
      format: 'number',
      direction: 'neutral',
      aggregation: 'sum',
    })
  })

  it('formatDelta shows the relative change and no pp', () => {
    expect(text(1000, 1100, 'number', 'neutral')).toBe('+10.0%')
    expect(text(1000, 900, 'number', 'neutral')).toBe('-10.0%')
  })
})
