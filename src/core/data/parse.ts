import Papa from 'papaparse'
import type { DataRow, ParseResult, ValueFormat } from '@/core/types'

const REQUIRED_COLUMNS = [
  'dataset_label',
  'test_id',
  'test_name',
  'variant',
  'market_group',
  'period_start',
  'period_end',
  'metric',
  'value',
  'value_format',
]

const FORMATS: readonly string[] = ['integer', 'currency_usd', 'rate']

function stripLeadingNoise(input: string): { text: string; removed: number } {
  let text = input.startsWith('\uFEFF') ? input.slice(1) : input
  let removed = 0
  for (;;) {
    const match = /^([^\r\n]*)(\r\n|\n|\r|$)/.exec(text)
    if (!match || text === '') break
    const line = match[1]
    if (line.trim() !== '' && !line.startsWith('#')) break
    text = text.slice(match[0].length)
    removed++
  }
  return { text, removed }
}

export function parseCsv(input: string): ParseResult {
  const { text, removed } = stripLeadingNoise(input)
  const result = Papa.parse<Record<string, string | undefined>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    delimiter: ',',
    transformHeader: (h) => h.trim(),
  })

  const fields = result.meta.fields ?? []
  if (fields.length === 0 || result.data.length === 0) {
    return { ok: false, error: 'The data file is empty.' }
  }

  const missing = REQUIRED_COLUMNS.filter((c) => !fields.includes(c))
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing required column(s): ${missing.join(', ')}.`,
    }
  }

  const firstDataLine = removed + 2

  const rows: DataRow[] = []
  for (let i = 0; i < result.data.length; i++) {
    const raw = result.data[i]
    const line = firstDataLine + i
    const format = raw.value_format ?? ''
    if (!FORMATS.includes(format)) {
      return {
        ok: false,
        error: `Line ${line}: unknown value_format "${format}" (expected integer, currency_usd or rate).`,
      }
    }
    const value = raw.value ?? ''
    if (value.trim() === '' || !Number.isFinite(Number(value))) {
      return {
        ok: false,
        error: `Line ${line}: value "${value}" for metric "${raw.metric ?? ''}" is not a number.`,
      }
    }
    rows.push({
      dataset_label: raw.dataset_label ?? '',
      test_id: raw.test_id ?? '',
      test_name: raw.test_name ?? '',
      variant: raw.variant ?? '',
      market_group: raw.market_group ?? '',
      period_start: raw.period_start ?? '',
      period_end: raw.period_end ?? '',
      metric: raw.metric ?? '',
      value: Number(value),
      value_format: format as ValueFormat,
      notes: raw.notes ?? '',
    })
  }
  return { ok: true, rows }
}
