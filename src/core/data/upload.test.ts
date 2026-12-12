import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { MAX_UPLOAD_BYTES, readUpload, rejectionMessage } from './upload.ts'

const HEADER =
  'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format'
const ROW = (variant: string, metric: string, value: string) =>
  `EXAMPLE,T1,Test,${variant},US,2026-10-01,2026-10-21,${metric},${value},integer`
const VALID_CSV = [
  '# comment line',
  HEADER,
  ROW('Control', 'sessions', '100'),
  ROW('V1', 'sessions', '110'),
].join('\n')

function csv(content: string, name = 'data.csv'): File {
  return new File([content], name, { type: 'text/csv' })
}

function withSize(file: File, size: number): File {
  Object.defineProperty(file, 'size', { value: size })
  return file
}

const SIZE_MESSAGE = 'The file is too large (maximum 50 MB).'

describe('readUpload', () => {
  it('returns null for an empty list', async () => {
    expect(await readUpload([])).toBeNull()
  })

  it('rejects data.txt', async () => {
    expect(await readUpload([csv(VALID_CSV, 'data.txt')])).toEqual({
      ok: false,
      error: 'Please choose a .csv file.',
    })
  })

  it('accepts DATA.CSV (case-insensitive extension)', async () => {
    const result = await readUpload([csv(VALID_CSV, 'DATA.CSV')])
    expect(result?.ok).toBe(true)
  })

  it('MAX_UPLOAD_BYTES is 50 MB', () => {
    expect(MAX_UPLOAD_BYTES).toBe(52428800)
  })

  it('exactly 50 MB passes the size check', async () => {
    const file = withSize(csv(VALID_CSV), 52428800)
    const result = await readUpload([file])
    expect(result?.ok).toBe(true)
  })

  it('50 MB + 1 byte is too large', async () => {
    const file = withSize(csv(VALID_CSV), 52428801)
    expect(await readUpload([file])).toEqual({ ok: false, error: SIZE_MESSAGE })
  })

  it('two files -> single-file message and text() not called', async () => {
    const a = csv(VALID_CSV, 'a.csv')
    const b = csv(VALID_CSV, 'b.csv')
    const spyA = vi.spyOn(a, 'text')
    const spyB = vi.spyOn(b, 'text')
    expect(await readUpload([a, b])).toEqual({
      ok: false,
      error: 'Please drop a single CSV file.',
    })
    expect(spyA).not.toHaveBeenCalled()
    expect(spyB).not.toHaveBeenCalled()
  })

  it('check order: extension before size before count', async () => {
    const badName = withSize(csv(VALID_CSV, 'x.txt'), 52428801)
    const bigCsv = withSize(csv(VALID_CSV, 'big.csv'), 52428801)
    expect(await readUpload([badName, bigCsv])).toEqual({
      ok: false,
      error: 'Please choose a .csv file.',
    })
    expect(await readUpload([bigCsv])).toEqual({
      ok: false,
      error: SIZE_MESSAGE,
    })
    expect(await readUpload([bigCsv, csv(VALID_CSV, 'b.csv')])).toEqual({
      ok: false,
      error: SIZE_MESSAGE,
    })
    expect(
      await readUpload([csv(VALID_CSV, 'a.csv'), csv(VALID_CSV, 'b.csv')]),
    ).toEqual({ ok: false, error: 'Please drop a single CSV file.' })
  })

  it('0-byte and whitespace-only files -> The data file is empty.', async () => {
    const expected = { ok: false, error: 'The data file is empty.' }
    expect(await readUpload([csv('')])).toEqual(expected)
    expect(await readUpload([csv('  \n\t\n ')])).toEqual(expected)
  })

  it('missing columns -> core message with exact names', async () => {
    const content = [
      'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric',
      'EXAMPLE,T1,Test,Control,US,2026-10-01,2026-10-21,sessions',
    ].join('\n')
    expect(await readUpload([csv(content)])).toEqual({
      ok: false,
      error: 'Missing required column(s): value, value_format.',
    })
  })

  it('valid file -> rows', async () => {
    const result = await readUpload([csv(VALID_CSV)])
    expect(result).not.toBeNull()
    if (!result || !result.ok) throw new Error('expected ok result')
    expect(result.rows).toHaveLength(2)
    expect(result.rows[1]).toMatchObject({
      test_id: 'T1',
      variant: 'V1',
      market_group: 'US',
      metric: 'sessions',
      value: 110,
      value_format: 'integer',
    })
  })

  it('bundled sample file read as an upload -> 132 rows', async () => {
    const content = readFileSync(
      'public/assessment-sample-ab-test-data.EXAMPLE.csv',
      'utf8',
    )
    const result = await readUpload([
      csv(content, 'assessment-sample-ab-test-data.EXAMPLE.csv'),
    ])
    if (!result || !result.ok) throw new Error('expected ok result')
    expect(result.rows).toHaveLength(132)
  })

  it('an unknown extra metric is parsed and its rows are present', async () => {
    const content = [
      HEADER,
      ROW('Control', 'sessions', '100'),
      ROW('Control', 'bounce_rate', '40'),
      ROW('V1', 'bounce_rate', '35'),
    ].join('\n')
    const result = await readUpload([csv(content)])
    if (!result || !result.ok) throw new Error('expected ok result')
    expect(result.rows.filter((r) => r.metric === 'bounce_rate')).toHaveLength(
      2,
    )
  })

  it('text() rejects -> Could not read the file.', async () => {
    const file = csv(VALID_CSV)
    vi.spyOn(file, 'text').mockRejectedValue(new Error('read failed'))
    expect(await readUpload([file])).toEqual({
      ok: false,
      error: 'Could not read the file.',
    })
  })
})

describe('rejectionMessage', () => {
  it('rejectionMessage names a single file', () => {
    expect(rejectionMessage(['x.txt'], 'Please choose a .csv file.')).toBe(
      'x.txt was not loaded: Please choose a .csv file.',
    )
  })

  it('keeps the multi-file text', () => {
    expect(rejectionMessage(['a.csv', 'b.csv'], 'Please drop a single CSV file.')).toBe(
      'Please drop a single CSV file.',
    )
  })

  it('keeps the reason unchanged when there are no file names', () => {
    expect(rejectionMessage([], 'Could not load the data file (404).')).toBe(
      'Could not load the data file (404).',
    )
  })

  it('returns a file name with markup as plain text', () => {
    expect(rejectionMessage(['<b>x</b>.csv'], 'The data file is empty.')).toBe(
      '<b>x</b>.csv was not loaded: The data file is empty.',
    )
  })
})
