import { readFileSync } from 'node:fs'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { parseCsv } from '../lib/parse.ts'
import type { DataRow, ValueFormat } from '../lib/types.ts'
import { Dashboard } from './Dashboard.tsx'

afterEach(cleanup)

function loadSampleRows() {
  const text = readFileSync('public/assessment-sample-ab-test-data.EXAMPLE.csv', 'utf8')
  const result = parseCsv(text)
  if (!result.ok) throw new Error(result.error)
  return result.rows
}

// Sessions for T002 V1-Headline in the sample CSV: US 12480, AU 4720 (sum 17200).
function sessionsCell(variant: string): HTMLElement {
  const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
  const row = screen.getByRole('row', { name: /^Sessions/ })
  return within(row).getAllByRole('cell')[headers.indexOf(variant) - 1]
}

describe('Dashboard', () => {
  it('switches tests, filters markets, shows the empty state and resets chips on tab change', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    expect(screen.getByText('EXAMPLE DATA')).toBeInTheDocument()
    expect(screen.getByText(/weighted by purchases/)).toBeInTheDocument()

    const t1 = screen.getByRole('tab', { name: 'T001-EXAMPLE' })
    const t2 = screen.getByRole('tab', { name: 'T002-EXAMPLE' })
    expect(t1).toHaveAttribute('aria-selected', 'true')
    expect(t2).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('columnheader', { name: 'V2-FAQ' })).toBeInTheDocument()

    await user.click(t2)
    expect(t2).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('columnheader', { name: 'V1-Headline' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'V2-Headline' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'V2-FAQ' })).not.toBeInTheDocument()
    expect(sessionsCell('V1-Headline')).toHaveTextContent('17,200')

    await user.click(screen.getByRole('button', { name: 'AU' }))
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    expect(sessionsCell('V1-Headline')).toHaveTextContent('12,480')
    expect(sessionsCell('V1-Headline')).not.toHaveTextContent('17,200')

    await user.click(screen.getByRole('button', { name: 'US' }))
    expect(screen.getByText('Select at least one market.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'AU' }))
    await user.click(t1)
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'US' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Select at least one market.')).not.toBeInTheDocument()
  })
})

function makeRow(variant: string, metric: string, value: number, format: ValueFormat): DataRow {
  return {
    dataset_label: 'TEST',
    test_id: 'T9',
    test_name: 'Hand built',
    variant,
    market_group: 'US',
    period_start: '2026-10-01',
    period_end: '2026-10-21',
    metric,
    value,
    value_format: format,
    notes: '',
  }
}

function metricRow(label: string): HTMLElement {
  return screen.getByRole('row', { name: new RegExp(`^${label}`) })
}

// Cells of a metric row (the row header is not a cell); index follows the variant column order.
function cellsOf(label: string): HTMLElement[] {
  return within(metricRow(label)).getAllByRole('cell')
}

function variantIndex(variant: string): number {
  const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
  return headers.indexOf(variant) - 1
}

describe('Dashboard change display', () => {
  it('shows arrow, pp and relative text and Better for a higher-is-better improvement, nothing under Control', () => {
    render(<Dashboard rows={loadSampleRows()} />)

    const cell = cellsOf('Conversion rate')[variantIndex('V2-FAQ')]
    expect(cell.querySelector('.delta__arrow')).toHaveTextContent('▲')
    expect(cell.querySelector('.delta__text')).toHaveTextContent('+0.5 pp (+12.3%)')
    expect(cell.querySelector('.delta__label')).toHaveTextContent('Better')

    const controlCell = cellsOf('Conversion rate')[variantIndex('Control')]
    expect(controlCell).toHaveTextContent('3.86%')
    expect(controlCell.querySelector('.delta')).toBeNull()
  })

  it('shows a down arrow and Better for a lower-is-better metric that fell', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    const cell = cellsOf('First rebill refund rate')[variantIndex('V2-FAQ')]
    expect(cell.querySelector('.delta__arrow')).toHaveTextContent('▼')
    expect(cell.querySelector('.delta__text')).toHaveTextContent('-1.2 pp (-9.6%)')
    expect(cell.querySelector('.delta__label')).toHaveTextContent('Better')
  })

  it('shows the neutral label Down with neutral styling for sessions', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    const cell = cellsOf('Sessions')[variantIndex('V2-FAQ')]
    expect(cell).toHaveTextContent('33,200')
    expect(cell.querySelector('.delta')).toHaveClass('delta--neutral')
    expect(cell.querySelector('.delta__label')).toHaveTextContent('Down')
    expect(cell).not.toHaveTextContent(/Better|Worse/)
  })

  it('shows No change and no arrow when the variant equals Control', () => {
    const rows = [
      makeRow('Control', 'purchases', 50, 'integer'),
      makeRow('V1', 'purchases', 50, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    const cell = cellsOf('Purchases')[variantIndex('V1')]
    expect(cell.querySelector('.delta')).not.toBeNull()
    expect(cell.querySelector('.delta__label')).toHaveTextContent('No change')
    expect(cell.querySelector('.delta__arrow')).toBeNull()
    expect(cell).not.toHaveTextContent(/Better|Worse|Up|Down/)
  })

  it('labels an unknown metric by its raw name, formats it as a percentage and never judges it', () => {
    const rows = [
      makeRow('Control', 'bounce_rate', 0.4, 'rate'),
      makeRow('V1', 'bounce_rate', 0.5, 'rate'),
      // unknown rates are weighted by purchases, so each variant needs a purchases row
      makeRow('Control', 'purchases', 10, 'integer'),
      makeRow('V1', 'purchases', 10, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    expect(screen.getByRole('rowheader', { name: 'bounce_rate' })).toBeInTheDocument()
    const cells = cellsOf('bounce_rate')
    expect(cells[variantIndex('Control')]).toHaveTextContent('40.00%')
    const v1 = cells[variantIndex('V1')]
    expect(v1).toHaveTextContent('50.00%')
    expect(v1.querySelector('.delta__label')).toHaveTextContent('Up')
    expect(v1.querySelector('.delta')).toHaveClass('delta--neutral')
    expect(v1).not.toHaveTextContent(/Better|Worse/)
  })
})
