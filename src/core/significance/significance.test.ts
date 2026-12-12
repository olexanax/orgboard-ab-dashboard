import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { effectiveMarkets, listMarkets } from '@/core/metrics'
import { parseCsv } from '@/core/data'
import {
  conclusionLines,
  formatP,
  formatZ,
  normalCdf,
  twoProportionZTest,
  verdictPill,
  type ConclusionLine,
  type VerdictKind,
} from './significance.ts'
import type { DataRow, ValueFormat } from '@/core/types'

const parsed = parseCsv(readFileSync('public/assessment-sample-ab-test-data.EXAMPLE.csv', 'utf8'))
if (!parsed.ok) throw new Error(parsed.error)
const sample = parsed.rows
const allMarkets = (test: string) => new Set(listMarkets(sample, test))

function row(
  variant: string,
  metric: string,
  value: number,
  format: ValueFormat = 'integer',
  market = 'US',
): DataRow {
  return {
    dataset_label: 'EXAMPLE',
    test_id: 'T',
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

interface Arm {
  s?: number
  p?: number
  r?: number
}

/** Hand-built single-market test; an omitted counter produces no row for it. */
function build(arms: Record<string, Arm>): DataRow[] {
  const rows: DataRow[] = []
  for (const [variant, arm] of Object.entries(arms)) {
    if (arm.s !== undefined) rows.push(row(variant, 'sessions', arm.s))
    if (arm.p !== undefined) rows.push(row(variant, 'purchases', arm.p))
    if (arm.r !== undefined) rows.push(row(variant, 'revenue', arm.r, 'currency_usd'))
  }
  return rows
}

const US = new Set(['US'])
const lines = (rows: DataRow[]) => conclusionLines(rows, 'T', US)
const cannot = (v: string): ConclusionLine => ({
  kind: 'cannot-compute',
  variant: v,
  text: `${v}: cannot compute a result for the selected markets (missing or zero sessions, purchases, or revenue).`,
  stats: null,
})
const message = (text: string): ConclusionLine => ({
  kind: 'message',
  variant: null,
  text,
  stats: null,
})
const mixedLine = (text: string): ConclusionLine => ({
  kind: 'mixed',
  variant: 'V1',
  text,
  stats: null,
})
const notSignificant = (text: string, stats: string): ConclusionLine => ({
  kind: 'not-significant',
  variant: 'V1',
  text,
  stats,
})

describe('normalCdf', () => {
  it('normalCdf known values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6)
    expect(normalCdf(1)).toBeCloseTo(0.8413447461, 6)
    expect(normalCdf(1.96)).toBeCloseTo(0.9750021049, 6)
    expect(normalCdf(-1.96)).toBeCloseTo(0.0249978951, 6)
    expect(normalCdf(3.09)).toBeCloseTo(0.9989992175, 6)
    expect(normalCdf(-3.09)).toBeCloseTo(0.0010007825, 6)
  })
})

describe('twoProportionZTest', () => {
  it('z-test oracles', () => {
    const a = twoProportionZTest(1302, 33700, 1440, 33200)
    expect(a?.z).toBeCloseTo(3.090843, 6)
    expect(a?.p).toBeCloseTo(0.001996, 6)
    const b = twoProportionZTest(585, 17400, 664, 17200)
    expect(b?.z).toBeCloseTo(2.48494, 6)
    expect(b?.p).toBeCloseTo(0.012957, 6)
    const c = twoProportionZTest(585, 17400, 508, 17300)
    expect(c?.z).toBeCloseTo(-2.269828, 6)
    expect(c?.p).toBeCloseTo(0.023218, 6)
  })

  it('z-test null cases', () => {
    expect(twoProportionZTest(10, 0, 10, 100)).toBeNull()
    expect(twoProportionZTest(10, 100, 10, 0)).toBeNull()
    expect(twoProportionZTest(10, -5, 10, 100)).toBeNull()
    expect(twoProportionZTest(0, 100, 0, 100)).toBeNull()
    expect(twoProportionZTest(100, 100, 50, 50)).toBeNull()
  })
})

describe('formatZ and formatP', () => {
  it('formatZ and formatP', () => {
    expect(formatZ(3.0908)).toBe('3.09')
    expect(formatZ(-2.2698)).toBe('-2.27')
    expect(formatZ(0)).toBe('0.00')
    expect(formatZ(-0)).toBe('0.00')
    expect(formatP(0.001996)).toBe('0.002')
    expect(formatP(0.0009996)).toBe('< 0.001')
    expect(formatP(1)).toBe('1.000')
    expect(formatP(0.05)).toBe('0.050')
  })
})

describe('conclusionLines on the sample file', () => {
  it('AC-10 T001 exact line', () => {
    expect(conclusionLines(sample, 'T001-EXAMPLE', allMarkets('T001-EXAMPLE'))).toEqual([
      {
        kind: 'winner',
        variant: 'V2-FAQ',
        text: 'V2-FAQ: +11.0% revenue per visitor; conversion +12.3%. Winner: V2-FAQ.',
        stats: '(z = 3.09, p = 0.002)',
      },
    ])
  })

  it('T002 better then worse', () => {
    const out = conclusionLines(sample, 'T002-EXAMPLE', allMarkets('T002-EXAMPLE'))
    expect(out).toHaveLength(2)
    expect(out[0].kind).toBe('winner')
    expect(out[0].variant).toBe('V1-Headline')
    expect(out[0].text).toBe(
      'V1-Headline: +16.6% revenue per visitor; conversion +14.8%. Winner: V1-Headline.',
    )
    expect(out[0].stats).toMatch(/^\(z = 2\.\d\d, p = 0\.013\)$/)
    const z = Number(/z = (-?\d+\.\d+)/.exec(out[0].stats ?? '')?.[1])
    expect(Math.abs(z - 2.485)).toBeLessThan(0.01)
    expect(out[1]).toEqual({
      kind: 'worse',
      variant: 'V2-Headline',
      text: 'V2-Headline: -11.8% revenue per visitor; conversion -12.7%. Clearly worse than Control; Control is ahead.',
      stats: '(z = -2.27, p = 0.023)',
    })
  })

  it('single market US T001', () => {
    expect(conclusionLines(sample, 'T001-EXAMPLE', new Set(['US']))).toEqual([
      {
        kind: 'winner',
        variant: 'V2-FAQ',
        text: 'V2-FAQ: +10.3% revenue per visitor; conversion +12.5%. Winner: V2-FAQ.',
        stats: '(z = 2.38, p = 0.017)',
      },
    ])
  })
})

describe('conclusionLines cases', () => {
  it('equal arms -> 0.0%, z = 0.00, p = 1.000', () => {
    const same = { s: 1000, p: 50, r: 2500 }
    expect(lines(build({ Control: same, V1: same }))).toEqual([
      notSignificant(
        'V1: 0.0% revenue per visitor; conversion 0.0%. Not yet significant, no winner.',
        '(z = 0.00, p = 1.000)',
      ),
    ])
  })

  it('mixed when significant CR and opposite RPV', () => {
    const rows = build({
      Control: { s: 10000, p: 400, r: 20000 },
      V1: { s: 10000, p: 500, r: 15000 },
    })
    expect(lines(rows)).toEqual([
      mixedLine('V1: -25.0% revenue per visitor but conversion +25.0%. Mixed result, no winner.'),
    ])
  })

  it('mixed wins over not significant when changes have opposite signs', () => {
    const rows = build({
      Control: { s: 1000, p: 100, r: 5000 },
      V1: { s: 1000, p: 110, r: 4500 },
    })
    expect(lines(rows)).toEqual([
      mixedLine('V1: -10.0% revenue per visitor but conversion +10.0%. Mixed result, no winner.'),
    ])
  })

  it('significant with one change exactly 0 gives the Mixed line (planner decision)', () => {
    const rows = build({
      Control: { s: 10000, p: 400, r: 20000 },
      V1: { s: 10000, p: 500, r: 20000 },
    })
    expect(lines(rows)).toEqual([
      mixedLine('V1: 0.0% revenue per visitor but conversion +25.0%. Mixed result, no winner.'),
    ])
  })

  it('p >= 0.05 not significant', () => {
    const rows = build({
      Control: { s: 10000, p: 1000, r: 20000 },
      V1: { s: 10000, p: 1080, r: 21600 },
    })
    expect(lines(rows)).toEqual([
      notSignificant(
        'V1: +8.0% revenue per visitor; conversion +8.0%. Not yet significant, no winner.',
        '(z = 1.85, p = 0.064)',
      ),
    ])
  })

  it('not significant for a small positive lift keeps the sign texts', () => {
    const rows = build({
      Control: { s: 1000, p: 100, r: 5000 },
      V1: { s: 1000, p: 110, r: 5500 },
    })
    expect(lines(rows)).toEqual([
      notSignificant(
        'V1: +10.0% revenue per visitor; conversion +10.0%. Not yet significant, no winner.',
        '(z = 0.73, p = 0.466)',
      ),
    ])
  })

  const cannotCases: Array<[string, Record<string, Arm>]> = [
    ['missing purchases rows', { Control: { s: 100, r: 500 }, V1: { s: 100, r: 600 } }],
    ['variant purchases row missing', { Control: { s: 100, p: 5, r: 500 }, V1: { s: 100, r: 600 } }],
    ['Control purchases row missing', { Control: { s: 100, r: 500 }, V1: { s: 100, p: 6, r: 600 } }],
    ['variant revenue row missing', { Control: { s: 100, p: 5, r: 500 }, V1: { s: 100, p: 6 } }],
    ['missing revenue rows', { Control: { s: 100, p: 5 }, V1: { s: 100, p: 6 } }],
    ['variant sessions 0', { Control: { s: 100, p: 5, r: 500 }, V1: { s: 0, p: 0, r: 0 } }],
    ['Control sessions 0', { Control: { s: 0, p: 0, r: 0 }, V1: { s: 100, p: 5, r: 500 } }],
    ['Control revenue 0', { Control: { s: 100, p: 5, r: 0 }, V1: { s: 100, p: 6, r: 600 } }],
    ['purchases 0 in both arms', { Control: { s: 100, p: 0, r: 500 }, V1: { s: 100, p: 0, r: 600 } }],
    [
      'purchases equal sessions in both arms',
      { Control: { s: 100, p: 100, r: 500 }, V1: { s: 50, p: 50, r: 600 } },
    ],
    [
      'Control conversion 0 with variant purchases > 0 (planner decision)',
      { Control: { s: 100, p: 0, r: 500 }, V1: { s: 100, p: 5, r: 600 } },
    ],
  ]
  const noRows = (v: string, what: string): ConclusionLine => ({
    kind: 'cannot-compute',
    variant: v,
    text: `${v}: no verdict: the file has no ${what} rows for this test.`,
    stats: null,
  })
  for (const [name, arms] of cannotCases) {
    it(`cannot compute: ${name}`, () => {
      const out = lines(build(arms))
      const expected =
        name === 'missing purchases rows'
          ? noRows('V1', 'purchases')
          : name === 'missing revenue rows'
            ? noRows('V1', 'revenue')
            : cannot('V1')
      expect(out).toEqual([expected])
      const text = out.map((l) => l.text).join('\n')
      expect(text).not.toMatch(/NaN|Infinity|undefined/)
    })
  }

  it('ignores the file derived rows', () => {
    const rows = build({
      Control: { s: 10000, p: 400, r: 20000 },
      V1: { s: 10000, p: 500, r: 25000 },
    })
    // The file's own rates say the opposite of the counters.
    rows.push(
      row('Control', 'conversion_rate', 0.9, 'rate'),
      row('V1', 'conversion_rate', 0.1, 'rate'),
      row('Control', 'revenue_per_visitor', 100, 'currency_usd'),
      row('V1', 'revenue_per_visitor', 1, 'currency_usd'),
    )
    expect(lines(rows)).toEqual([
      {
        kind: 'winner',
        variant: 'V1',
        text: 'V1: +25.0% revenue per visitor; conversion +25.0%. Winner: V1.',
        stats: '(z = 3.41, p < 0.001)',
      },
    ])
  })

  it('a tiny negative z prints z = 0.00, never -0.00', () => {
    const rows = build({
      Control: { s: 10000, p: 1000, r: 5000 },
      V1: { s: 10001, p: 1000, r: 5000 },
    })
    const [line] = lines(rows)
    expect(line.stats).toContain('z = 0.00')
    expect(line.stats).not.toContain('-0.00')
    expect(line.text).not.toContain('-0.00')
  })

  it('no Control / only Control messages', () => {
    const noControl = build({ V1: { s: 100, p: 5, r: 500 }, V2: { s: 100, p: 6, r: 600 } })
    expect(lines(noControl)).toEqual([
      message('No Control variant in this test, so no conclusion can be drawn.'),
    ])
    const onlyControl = build({ Control: { s: 100, p: 5, r: 500 } })
    expect(lines(onlyControl)).toEqual([message('No variants to compare with Control.')])
  })

  it('three variants give three lines in order', () => {
    const rows = build({
      V3: { s: 1000, p: 100, r: 5000 },
      Control: { s: 1000, p: 100, r: 5000 },
      V1: { s: 1000, p: 100, r: 5000 },
      V2: { s: 0, p: 0, r: 0 },
    })
    const out = lines(rows)
    expect(out).toHaveLength(3)
    expect(out[0].text.startsWith('V3: ')).toBe(true)
    expect(out[1].text.startsWith('V1: ')).toBe(true)
    expect(out.map((l) => l.variant)).toEqual(['V3', 'V1', 'V2'])
    expect(out[2]).toEqual(cannot('V2'))
  })
})

describe('verdictPill', () => {
  it('verdictPill maps each kind', () => {
    const expected: Array<[VerdictKind, string | null]> = [
      ['winner', 'Winner'],
      ['worse', 'Worse'],
      ['not-significant', 'No clear difference'],
      ['mixed', 'No clear difference'],
      ['cannot-compute', 'Cannot compute'],
      ['message', null],
    ]
    for (const [kind, word] of expected) expect(verdictPill(kind)).toBe(word)
  })
})

describe('conclusionLines kind, variant and stats', () => {
  it('returns kind, text and stats per AC-1 case', () => {
    const winner = lines(
      build({
        Control: { s: 10000, p: 400, r: 20000 },
        V1: { s: 10000, p: 500, r: 25000 },
      }),
    )[0]
    expect([winner.kind, winner.variant, winner.stats]).toEqual([
      'winner',
      'V1',
      '(z = 3.41, p < 0.001)',
    ])
    const worse = lines(
      build({
        Control: { s: 10000, p: 500, r: 25000 },
        V1: { s: 10000, p: 400, r: 20000 },
      }),
    )[0]
    expect(worse.kind).toBe('worse')
    expect(worse.variant).toBe('V1')
    expect(worse.text).toBe(
      'V1: -20.0% revenue per visitor; conversion -20.0%. Clearly worse than Control; Control is ahead.',
    )
    expect(worse.stats).toBe('(z = -3.41, p < 0.001)')
    const notSig = lines(
      build({ Control: { s: 1000, p: 100, r: 5000 }, V1: { s: 1000, p: 110, r: 5500 } }),
    )[0]
    expect([notSig.kind, notSig.stats]).toEqual(['not-significant', '(z = 0.73, p = 0.466)'])
    const mixed = lines(
      build({ Control: { s: 1000, p: 100, r: 5000 }, V1: { s: 1000, p: 110, r: 4500 } }),
    )[0]
    expect([mixed.kind, mixed.stats]).toEqual(['mixed', null])
    const cc = lines(build({ Control: { s: 100, r: 500 }, V1: { s: 100, r: 600 } }))[0]
    expect([cc.kind, cc.variant, cc.stats]).toEqual(['cannot-compute', 'V1', null])
    const none = lines(build({ V1: { s: 100, p: 5, r: 500 } }))[0]
    expect([none.kind, none.variant, none.stats]).toEqual(['message', null, null])
    const only = lines(build({ Control: { s: 100, p: 5, r: 500 } }))[0]
    expect([only.kind, only.variant, only.stats]).toEqual(['message', null, null])
  })

  it('keeps the z and p numbers out of the verdict text', () => {
    const out = conclusionLines(sample, 'T002-EXAMPLE', allMarkets('T002-EXAMPLE'))
    for (const line of out) {
      expect(line.text).not.toMatch(/z =|p =|p </)
      expect(line.text).not.toContain('statistically significant')
    }
  })
})

describe('formatP near the 0.05 threshold', () => {
  it('prints 4 decimals when 3 decimals would show 0.050, except for exactly 0.05', () => {
    expect(formatP(0.0497)).toBe('0.0497')
    expect(formatP(0.0503)).toBe('0.0503')
    expect(formatP(0.05)).toBe('0.050')
    expect(formatP(0.0494)).toBe('0.049')
    expect(formatP(0.0507)).toBe('0.051')
    expect(formatP(0.0009996)).toBe('< 0.001')
  })
})

describe('conclusionLines near the threshold and with partial data', () => {
  it('Control 35/1000 vs B 53/1000 is a Winner shown with p = 0.0497, never 0.050', () => {
    // pooled 88/2000 = 0.044, se = sqrt(0.044 * 0.956 * 0.002) = 0.0091723, z = 0.018 / se = 1.9625
    // two-sided p = 0.04971 (< 0.05)
    const rows = build({
      Control: { s: 1000, p: 35, r: 3500 },
      V1: { s: 1000, p: 53, r: 5300 },
    })
    expect(lines(rows)).toEqual([
      {
        kind: 'winner',
        variant: 'V1',
        text: 'V1: +51.4% revenue per visitor; conversion +51.4%. Winner: V1.',
        stats: '(z = 1.96, p = 0.0497)',
      },
    ])
  })

  it('p just above 0.05 stays not significant (Control 35 vs B 52: p = 0.0624)', () => {
    const rows = build({
      Control: { s: 1000, p: 35, r: 3500 },
      V1: { s: 1000, p: 52, r: 5200 },
    })
    const out = lines(rows)
    expect(out[0].kind).toBe('not-significant')
    expect(out[0].stats).toBe('(z = 1.86, p = 0.062)')
  })

  it('markets where B has no rows: US-only comparison is 5.0% vs 5.2%, not a Winner', () => {
    const rows = [
      row('Control', 'sessions', 1000, 'integer', 'US'),
      row('Control', 'purchases', 50, 'integer', 'US'),
      row('Control', 'revenue', 2500, 'currency_usd', 'US'),
      row('Control', 'sessions', 1000, 'integer', 'GB'),
      row('Control', 'purchases', 10, 'integer', 'GB'),
      row('Control', 'revenue', 500, 'currency_usd', 'GB'),
      row('B', 'sessions', 1000, 'integer', 'US'),
      row('B', 'purchases', 52, 'integer', 'US'),
      row('B', 'revenue', 2600, 'currency_usd', 'US'),
    ]
    // z = 0.0020 / sqrt(0.051 * 0.949 * 0.002) = 0.2033, p = 0.839
    const { used } = effectiveMarkets(rows, 'T', new Set(['US', 'GB']))
    expect([...used]).toEqual(['US'])
    expect(conclusionLines(rows, 'T', used)).toEqual([
      {
        kind: 'not-significant',
        variant: 'B',
        text: 'B: +4.0% revenue per visitor; conversion +4.0%. Not yet significant, no winner.',
        stats: '(z = 0.20, p = 0.839)',
      },
    ])
  })
})

describe('no verdict when the file lacks input metrics', () => {
  const sig = (metric: string, v: string) => row(v, metric, 0.1, 'rate')
  const noVerdict = (list: string): ConclusionLine => ({
    kind: 'cannot-compute',
    variant: 'V1',
    text: `V1: no verdict: the file has no ${list} rows for this test.`,
    stats: null,
  })

  it('only signup_rate and avg_session_seconds names sessions, purchases, revenue', () => {
    const rows = ['Control', 'V1'].flatMap((v) => [
      sig('signup_rate', v),
      row(v, 'avg_session_seconds', 90),
    ])
    expect(lines(rows)).toEqual([noVerdict('sessions, purchases, revenue')])
  })

  it('only sessions and revenue names purchases', () => {
    const rows = ['Control', 'V1'].flatMap((v) => [
      row(v, 'sessions', 1000),
      row(v, 'revenue', 500, 'currency_usd'),
    ])
    expect(lines(rows)).toEqual([noVerdict('purchases')])
  })

  it('only purchases names sessions, revenue', () => {
    const rows = ['Control', 'V1'].map((v) => row(v, 'purchases', 5))
    expect(lines(rows)).toEqual([noVerdict('sessions, revenue')])
  })
})

describe('formatP never crosses 0.05 by rounding', () => {
  it.each([
    [0.04996, '0.04996'],
    [0.04995, '0.04995'],
    [0.049951, '0.04995'],
    [0.049999999, '0.049999'],
  ])('p = %s below 0.05 shows %s', (p, shown) => {
    expect(formatP(p)).toBe(shown)
    expect(parseFloat(formatP(p))).toBeLessThan(0.05)
  })

  it.each([
    [0.05001, '0.0500'],
    [0.0503, '0.0503'],
    [0.0504999, '0.0505'],
  ])('p = %s above 0.05 shows %s, never below 0.05', (p, shown) => {
    expect(formatP(p)).toBe(shown)
    expect(parseFloat(formatP(p))).toBeGreaterThanOrEqual(0.05)
  })

  it('exactly 0.05 -> 0.050', () => {
    expect(formatP(0.05)).toBe('0.050')
  })
})

describe('conclusionLines paired totals and zero changes', () => {
  it('uses paired totals per arm: Control GB has sessions only, so Control is US only', () => {
    const rows = [
      row('Control', 'sessions', 1000, 'integer', 'US'),
      row('Control', 'purchases', 50, 'integer', 'US'),
      row('Control', 'revenue', 2500, 'currency_usd', 'US'),
      row('Control', 'sessions', 1000, 'integer', 'GB'),
      row('B', 'sessions', 1000, 'integer', 'US'),
      row('B', 'purchases', 52, 'integer', 'US'),
      row('B', 'revenue', 2600, 'currency_usd', 'US'),
      row('B', 'sessions', 1000, 'integer', 'GB'),
      row('B', 'purchases', 40, 'integer', 'GB'),
      row('B', 'revenue', 2000, 'currency_usd', 'GB'),
    ]
    const { used } = effectiveMarkets(rows, 'T', new Set(['US', 'GB']))
    expect(used.size).toBe(2)
    // Control: 50 / 1000 = 5.0%, $2.50. B: 92 / 2000 = 4.6%, 4600 / 2000 = $2.30 (-8.0% both).
    // pooled 142 / 3000, z = -0.004 / sqrt(0.047333 * 0.952667 * 0.0015) = -0.486, p = 0.627
    expect(conclusionLines(rows, 'T', used)).toEqual([
      {
        kind: 'not-significant',
        variant: 'B',
        text: 'B: -8.0% revenue per visitor; conversion -8.0%. Not yet significant, no winner.',
        stats: '(z = -0.49, p = 0.627)',
      },
    ])
  })

  it('a change displayed as 0.0% is not an opposite sign (not mixed)', () => {
    // revenue per visitor 2.5 -> 2.501 is +0.04% (shown 0.0%); conversion 50 -> 49 per 1000 is -2.0%
    // z = -0.001 / sqrt(0.0495 * 0.9505 * 0.002) = -0.103, p = 0.918
    const rows = build({
      Control: { s: 1000, p: 50, r: 2500 },
      V1: { s: 1000, p: 49, r: 2501 },
    })
    expect(lines(rows)).toEqual([
      notSignificant(
        'V1: 0.0% revenue per visitor; conversion -2.0%. Not yet significant, no winner.',
        '(z = -0.10, p = 0.918)',
      ),
    ])
  })
})
