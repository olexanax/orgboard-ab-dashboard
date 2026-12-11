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

  it('keeps a data row whose dataset_label starts with #', () => {
    const text = `${HEADER}\n#x,T1,Test,Control,US,2026-10-01,2026-10-21,sessions,5,integer,\n${row('purchases', '3')}\n`
    const result = parseCsv(text)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0].dataset_label).toBe('#x')
    expect(result.rows[0].value).toBe(5)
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

  it('unknown value_format -> message with expected list', () => {
    const text = `# c\n${HEADER}\n${row('sessions', '5', 'percent')}\n`
    expect(parseCsv(text)).toEqual({
      ok: false,
      error:
        'Line 3: unknown value_format "percent" (expected integer, currency_usd or rate).',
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
