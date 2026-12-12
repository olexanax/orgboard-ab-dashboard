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

const PLAIN_NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

const NON_EMPTY_COLUMNS = ['test_id', 'variant', 'market_group', 'metric'] as const

interface PhysicalLine {
  line: number
  text: string
}

const DELIMITERS = [',', ';', '\t']

function countOf(text: string, char: string): number {
  return text.split(char).length - 1
}

/**
 * Physical lines without the BOM and blank lines; each keeps its line number. A line whose first
 * non-space character is `#` is a comment unless it has as many delimiters as the header (a data row).
 */
function contentLines(input: string): { lines: PhysicalLine[]; delimiter: string; width: number } {
  const text = input.startsWith('\uFEFF') ? input.slice(1) : input
  const all = text.split(/\r\n|\n|\r/).map((raw, index) => ({ line: index + 1, text: raw }))
  const header = all.find((l) => l.text.trim() !== '' && !l.text.trim().startsWith('#'))
  if (!header) return { lines: [], delimiter: ',', width: 0 }
  const delimiter = DELIMITERS.reduce((best, d) =>
    countOf(header.text, d) > countOf(header.text, best) ? d : best,
  )
  const width = countOf(header.text, delimiter)
  const lines = all.filter((l) => {
    const trimmed = l.text.trim()
    if (trimmed === '') return false
    return !trimmed.startsWith('#') || (width > 0 && countOf(l.text, delimiter) >= width)
  })
  return { lines, delimiter, width }
}

export function parseCsv(input: string): ParseResult {
  const { lines, delimiter, width } = contentLines(input)
  if (lines.length === 0) return { ok: false, error: 'The data file is empty.' }
  if (width === 0) {
    return { ok: false, error: 'Could not detect the delimiter: use commas, semicolons or tabs.' }
  }

  const result = Papa.parse<string[]>(lines.map((l) => l.text).join('\n'), {
    header: false,
    skipEmptyLines: false,
    delimiter,
  })
  const table = result.data
  const fields = (table[0] ?? []).map((h) => h.trim().toLowerCase())
  if (table.length < 2) return { ok: false, error: 'The data file is empty.' }

  const missing = REQUIRED_COLUMNS.filter((c) => !fields.includes(c))
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing required column(s): ${missing.join(', ')}.`,
    }
  }

  const rows: DataRow[] = []
  const seen = new Set<string>()
  const formats = new Map<string, string>()
  for (let i = 1; i < table.length; i++) {
    const cells = table[i]
    if (cells.every((c) => c.trim() === '')) continue
    const line = lines[i].line
    const raw: Record<string, string> = {}
    fields.forEach((name, col) => {
      raw[name] = (cells[col] ?? '').trim()
    })
    for (const column of NON_EMPTY_COLUMNS) {
      if (raw[column] === '') return { ok: false, error: `Line ${line}: ${column} is empty.` }
    }
    if (raw.variant.toLowerCase() === 'control') raw.variant = 'Control'
    const rawFormat = cells[fields.indexOf('value_format')] ?? ''
    const format = raw.value_format.toLowerCase()
    if (!FORMATS.includes(format)) {
      return {
        ok: false,
        error: `Line ${line}: unknown value_format "${rawFormat}" (expected integer, currency_usd or rate).`,
      }
    }
    const value = raw.value
    if (!PLAIN_NUMBER.test(value) || !Number.isFinite(Number(value))) {
      return {
        ok: false,
        error: `Line ${line}: value "${value}" for metric "${raw.metric}" is not a number.`,
      }
    }
    const key = JSON.stringify([raw.test_id, raw.variant, raw.market_group, raw.metric])
    if (seen.has(key)) {
      return {
        ok: false,
        error: `Line ${line}: duplicate row for ${raw.test_id} / ${raw.variant} / ${raw.market_group} / ${raw.metric}.`,
      }
    }
    seen.add(key)
    const formatKey = JSON.stringify([raw.test_id, raw.metric])
    const earlier = formats.get(formatKey)
    if (earlier !== undefined && earlier !== format) {
      return {
        ok: false,
        error: `Line ${line}: metric ${raw.metric} has value_format ${format} here but ${earlier} earlier.`,
      }
    }
    formats.set(formatKey, format)
    rows.push({
      dataset_label: raw.dataset_label,
      test_id: raw.test_id,
      test_name: raw.test_name,
      variant: raw.variant,
      market_group: raw.market_group,
      period_start: raw.period_start,
      period_end: raw.period_end,
      metric: raw.metric,
      value: Number(value),
      value_format: format as ValueFormat,
      notes: raw.notes ?? '',
    })
  }
  if (rows.length === 0) return { ok: false, error: 'The data file is empty.' }
  return { ok: true, rows }
}
