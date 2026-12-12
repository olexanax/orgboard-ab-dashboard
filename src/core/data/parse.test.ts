import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadData } from './load.ts'
import { parseCsv } from './parse.ts'

const HEADER =
  'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format,notes'

function row(metric: string, value: string, format = 'integer'): string {
  return `EXAMPLE,T1,Test,Control,US,2026-10-01,2026-10-21,${metric},${value},${format},`
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseCsv', () => {
  it('skips # comment line containing commas and reads header', () => {
    const text = `# comment, with, commas\n${HEADER}\n${row('sessions', '100')}\n`
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].metric).toBe('sessions')
    expect(result.rows[0].value).toBe(100)
    expect(result.rows[0].value_format).toBe('integer')
  })

  it('parses the real sample file into 132 rows', () => {
    const text = readFileSync(
      'public/assessment-sample-ab-test-data.EXAMPLE.csv',
      'utf-8',
    )
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows).toHaveLength(132)
    expect(result.rows[0].metric).toBe('sessions')
    expect(result.rows[0].value).toBe(18400)
  })

  it('empty string -> empty message', () => {
    expect(parseCsv('')).toEqual({ ok: false, error: 'The data file is empty.' })
  })

  it('header only -> empty message', () => {
    expect(parseCsv(`${HEADER}\n`)).toEqual({
      ok: false,
      error: 'The data file is empty.',
    })
  })

  it('two missing columns listed in one message', () => {
    const text = 'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,notes\nEXAMPLE,T1,Test,Control,US,a,b,sessions,\n'
    expect(parseCsv(text)).toEqual({
      ok: false,
      error: 'Missing required column(s): value, value_format.',
    })
  })

  it('value 12abc -> Line n not a number', () => {
    const text = `# c\n${HEADER}\n${row('sessions', '100')}\n${row('purchases', '12abc')}\n`
    expect(parseCsv(text)).toEqual({
      ok: false,
      error: 'Line 4: value "12abc" for metric "purchases" is not a number.',
    })
  })

  it('first data row of a file with a comment line is line 3', () => {
    const text = `# c\n${HEADER}\n${row('sessions', '12abc')}\n`
    expect(parseCsv(text)).toEqual({
      ok: false,
      error: 'Line 3: value "12abc" for metric "sessions" is not a number.',
    })
  })

  it('BOM before a # comment and header -> bad row reported on physical line 3', () => {
    const text = `\uFEFF# c\n${HEADER}\n${row('sessions', '12abc')}\n`
    expect(parseCsv(text)).toEqual({
      ok: false,
      error: 'Line 3: value "12abc" for metric "sessions" is not a number.',
    })
  })

  it('two leading blank lines before the header -> bad row reported on physical line 4', () => {
    const text = `\n\n${HEADER}\n${row('sessions', '12abc')}\n`
    expect(parseCsv(text)).toEqual({
      ok: false,
      error: 'Line 4: value "12abc" for metric "sessions" is not a number.',
    })
  })

  it('a short # line is a comment, a full-width row starting with # is data', () => {
    const short = `${HEADER}\n# note\n${row('purchases', '3')}\n`
    const r1 = parseCsv(short)
    expect(r1.ok && r1.rows).toHaveLength(1)

    const full = `${HEADER}\n#E,T1,Test,Control,US,2026-10-01,2026-10-21,sessions,5,integer,\n${row('purchases', '3')}\n`
    const r2 = parseCsv(full)
    expect(r2.ok).toBe(true)
    if (!r2.ok) return
    expect(r2.rows).toHaveLength(2)
    expect(r2.rows[0].dataset_label).toBe('#E')
    expect(r2.rows[0].value).toBe(5)

    const bad = `${HEADER}\n# note\n#E,T1,Test,Control,US,2026-10-01,2026-10-21,sessions,x,integer,\n`
    expect(parseCsv(bad)).toEqual({
      ok: false,
      error: 'Line 3: value "x" for metric "sessions" is not a number.',
    })
  })

  it('a file with only blank and comment lines -> empty message', () => {
    expect(parseCsv('# a\n\n# b\n')).toEqual({ ok: false, error: 'The data file is empty.' })
  })

  it('blank value -> not a number', () => {
    const text = `${HEADER}\n${row('sessions', '')}\n`
    expect(parseCsv(text)).toEqual({
      ok: false,
      error: 'Line 2: value "" for metric "sessions" is not a number.',
    })
  })

  it.each(['percent', ' Seconds ', 'CURRENCY_EUR'])(
    'unknown value_format %j is accepted as number',
    (format) => {
      const result = parseCsv(`${HEADER}\n${row('sessions', '5', format)}\n`)
      expect(result.ok && result.rows[0].value_format).toBe('number')
    },
  )

  it.each([
    ['integer', 'integer'],
    [' INTEGER ', 'integer'],
    ['Currency_USD', 'currency_usd'],
    [' Rate', 'rate'],
  ])('known value_format %j stays %s', (format, expected) => {
    const result = parseCsv(`${HEADER}\n${row('sessions', '5', format)}\n`)
    expect(result.ok && result.rows[0].value_format).toBe(expected)
  })

  it('empty value_format -> Line N: value_format is empty., after earlier empty columns', () => {
    expect(parseCsv(`${HEADER}\n# c\n${row('sessions', '5', '  ')}\n`)).toEqual({
      ok: false,
      error: 'Line 3: value_format is empty.',
    })
    const both = `${HEADER}\nEXAMPLE,T1,Test,Control,US,2026-10-01,2026-10-21,,5,,\n`
    expect(parseCsv(both)).toEqual({ ok: false, error: 'Line 2: metric is empty.' })
  })

  it('two different unknown formats on one metric do not conflict, integer vs rate still does', () => {
    const unknown = `${HEADER}\n${row('m', '5', 'seconds')}\n${row('m', '6', 'minutes').replace('US', 'GB')}\n`
    expect(parseCsv(unknown).ok).toBe(true)
    const known = `${HEADER}\n${row('m', '5', 'integer')}\n${row('m', '6', 'rate').replace('US', 'GB')}\n`
    expect(parseCsv(known)).toEqual({
      ok: false,
      error: 'Line 3: metric m has value_format rate here but integer earlier.',
    })
  })
})

describe('loadData', () => {
  // Fetch is faked because it crosses the network boundary.
  it('loadData 404 -> Could not load the data file (404).', async () => {
    const fake = vi.fn(async () => new Response('nope', { status: 404 }))
    vi.stubGlobal('fetch', fake)
    expect(await loadData()).toEqual({
      ok: false,
      error: 'Could not load the data file (404).',
    })
  })

  it('loadData rejected fetch -> (network error)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    expect(await loadData()).toEqual({
      ok: false,
      error: 'Could not load the data file (network error).',
    })
  })

  it('loadData 200 -> parsed rows, fetched with cache no-store', async () => {
    const fake = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(`${HEADER}\n${row('sessions', '7')}\n`, { status: 200 }),
    )
    vi.stubGlobal('fetch', fake)
    const result = await loadData()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows[0].value).toBe(7)
    expect(fake.mock.calls[0][0]).toMatch(
      /assessment-sample-ab-test-data\.EXAMPLE\.csv$/,
    )
    expect(fake.mock.calls[0][1]).toEqual({ cache: 'no-store' })
  })
})

describe('parseCsv input hygiene', () => {
  const err = (text: string) => {
    const r = parseCsv(text)
    return r.ok ? 'OK' : r.error
  }
  const body = (cells: string[]) => cells.join(',')
  // dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format,notes
  const line = (o: Record<string, string> = {}) =>
    body(
      [
        ['dataset_label', 'E'],
        ['test_id', 'T1'],
        ['test_name', 'Test'],
        ['variant', 'Control'],
        ['market_group', 'US'],
        ['period_start', '2026-10-01'],
        ['period_end', '2026-10-21'],
        ['metric', 'sessions'],
        ['value', '5'],
        ['value_format', 'integer'],
        ['notes', ''],
      ].map(([k, v]) => (k in o ? o[k] : v)),
    )

  it('header names are trimmed and lowercased, cells trimmed, value_format lowercased', () => {
    const header = HEADER.split(',')
      .map((h) => ` ${h[0].toUpperCase()}${h.slice(1)} `)
      .join(',')
    const result = parseCsv(
      `${header}\n  E , T1 , Test , Control , US ,2026-10-01,2026-10-21, sessions , 5 , Integer ,\n`,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows[0]).toMatchObject({
      test_id: 'T1',
      market_group: 'US',
      metric: 'sessions',
      value: 5,
      value_format: 'integer',
    })
  })

  it('the Rate value_format spelling is accepted as rate', () => {
    const r = parseCsv(`${HEADER}\n${line({ value_format: ' Rate ', value: '0.5' })}\n`)
    expect(r.ok && r.rows[0].value_format).toBe('rate')
  })

  it('variant control in any case becomes Control, other variants keep their case', () => {
    const text = [
      HEADER,
      line({ variant: 'control' }),
      line({ variant: 'CONTROL', metric: 'purchases' }),
      line({ variant: 'v1' }),
    ].join('\n')
    const r = parseCsv(text)
    expect(r.ok && r.rows.map((x) => x.variant)).toEqual(['Control', 'Control', 'v1'])
  })

  it.each([
    ['test_id', 'Line 2: test_id is empty.'],
    ['variant', 'Line 2: variant is empty.'],
    ['market_group', 'Line 2: market_group is empty.'],
    ['metric', 'Line 2: metric is empty.'],
  ])('empty %s -> %s', (column, message) => {
    expect(err(`${HEADER}\n${line({ [column]: '  ' })}\n`)).toBe(message)
  })

  it('empty field error uses the physical line number after comments and blanks', () => {
    const text = `# c\n\n${HEADER}\n${line()}\n${line({ variant: '', metric: 'purchases' })}\n`
    expect(err(text)).toBe('Line 5: variant is empty.')
  })

  it.each(['0x10', '1,000', 'Infinity', '-Infinity', 'NaN', '1e999', '1_0', '--1', '1e', ' '])(
    'rejects value %j as not a number',
    (value) => {
      const quoted = value.includes(',') ? `"${value}"` : value
      expect(err(`${HEADER}\n${line({ value: quoted })}\n`)).toBe(
        `Line 2: value "${value.trim()}" for metric "sessions" is not a number.`,
      )
    },
  )

  it.each([
    ['-1.5', -1.5],
    ['1e3', 1000],
    ['1.5E-2', 0.015],
    ['+7', 7],
    ['.5', 0.5],
    ['5.', 5],
    ['0', 0],
  ])('accepts value %s as %d', (value, expected) => {
    const r = parseCsv(`${HEADER}\n${line({ value })}\n`)
    expect(r.ok && r.rows[0].value).toBe(expected)
  })

  it('duplicate (test, variant, market, metric) -> error with line number', () => {
    const text = `${HEADER}\n${line()}\n${line({ metric: 'purchases' })}\n${line({ value: '9' })}\n`
    expect(err(text)).toBe('Line 4: duplicate row for T1 / Control / US / sessions.')
  })

  it('the same metric in another market, variant or test is not a duplicate', () => {
    const text = [
      HEADER,
      line(),
      line({ market_group: 'GB' }),
      line({ variant: 'V1' }),
      line({ test_id: 'T2' }),
    ].join('\n')
    const r = parseCsv(text)
    expect(r.ok && r.rows).toHaveLength(4)
  })

  it('a duplicate differing only by variant case (control vs Control) is a duplicate', () => {
    const text = `${HEADER}\n${line()}\n${line({ variant: 'control' })}\n`
    expect(err(text)).toBe('Line 3: duplicate row for T1 / Control / US / sessions.')
  })

  it('same metric with two value_format values in a test -> error naming both', () => {
    const text = `${HEADER}\n${line({ value_format: 'rate', metric: 'bounce' })}\n${line({ market_group: 'GB', value_format: 'integer', metric: 'bounce' })}\n`
    expect(err(text)).toBe('Line 3: metric bounce has value_format integer here but rate earlier.')
  })

  it('the same metric with different formats in different tests is allowed', () => {
    const text = `${HEADER}\n${line({ metric: 'm' })}\n${line({ test_id: 'T2', metric: 'm', value_format: 'rate' })}\n`
    expect(err(text)).toBe('OK')
  })

  it('a # line in the middle of the file is skipped and later lines keep physical numbers', () => {
    const text = `${HEADER}\n${line()}\n# note, with, commas\n${line({ metric: 'purchases', value: 'abc' })}\n`
    expect(err(text)).toBe('Line 4: value "abc" for metric "purchases" is not a number.')
    const ok = parseCsv(
      `${HEADER}\n${line()}\n  # indented comment\n${line({ metric: 'purchases' })}\n`,
    )
    expect(ok.ok && ok.rows).toHaveLength(2)
  })

  const comma = [HEADER, line(), line({ metric: 'purchases', value: '3' })].join('\n')
  it.each([
    ['semicolon', ';'],
    ['tab', '\t'],
  ])('%s-delimited file parses equal to the comma version', (_name, d) => {
    const converted = comma
      .split('\n')
      .map((l) => l.split(',').join(d))
      .join('\n')
    const expected = parseCsv(comma)
    expect(expected.ok).toBe(true)
    expect(parseCsv(converted)).toEqual(expected)
  })

  it('a single-column header -> delimiter message', () => {
    expect(err('metric\nsessions\n')).toBe(
      'Could not detect the delimiter: use commas, semicolons or tabs.',
    )
  })

  it('BOM and CRLF still parse', () => {
    const r = parseCsv(`\uFEFF${comma.split('\n').join('\r\n')}\r\n`)
    expect(r.ok && r.rows).toHaveLength(2)
  })

  it('the bundled sample still parses to 132 rows', () => {
    const r = parseCsv(readFileSync('public/assessment-sample-ab-test-data.EXAMPLE.csv', 'utf8'))
    expect(r.ok && r.rows).toHaveLength(132)
  })
})
