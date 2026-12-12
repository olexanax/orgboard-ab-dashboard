export type ValueFormat = 'integer' | 'currency_usd' | 'rate' | 'number'

export interface DataRow {
  dataset_label: string
  test_id: string
  test_name: string
  variant: string
  market_group: string
  period_start: string
  period_end: string
  metric: string
  value: number
  value_format: ValueFormat
  notes: string
}

export type ParseResult =
  | { ok: true; rows: DataRow[] }
  | { ok: false; error: string }
