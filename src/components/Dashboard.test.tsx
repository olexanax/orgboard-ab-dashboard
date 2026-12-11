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

const CAVEATS = [
  'Significance is computed for conversion rate only; revenue per visitor has no per-order variance data.',
  'Several variants are compared with Control without correction for multiple comparisons.',
  'Short test period and small samples: treat results as indicative.',
]

function lineStartingWith(banner: HTMLElement, prefix: string): HTMLElement {
  const item = within(banner)
    .getAllByRole('listitem')
    .find((li) => li.textContent?.startsWith(prefix))
  if (!item) throw new Error(`No banner line starts with ${prefix}`)
  return item
}

describe('Dashboard conclusion banner', () => {
  it('shows conclusion lines and caveats above the table and follows test and markets', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    const banner = screen.getByRole('region', { name: 'Conclusion' })
    const line = within(banner).getByText(
      'V2-FAQ: +11.0% revenue per visitor; conversion +12.3%, statistically significant (z = 3.09, p = 0.002). Winner: V2-FAQ.',
      { selector: 'li' },
    )
    // AC-9: each line is a single text node
    expect(line.childNodes).toHaveLength(1)
    for (const caveat of CAVEATS) {
      expect(within(banner).getByText(caveat, { selector: 'li' })).toBeInTheDocument()
    }
    expect(
      banner.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    const t2Banner = screen.getByRole('region', { name: 'Conclusion' })
    expect(lineStartingWith(t2Banner, 'V1-Headline:')).toHaveTextContent('Winner: V1-Headline.')
    expect(lineStartingWith(t2Banner, 'V2-Headline:')).toHaveTextContent(
      'Clearly worse than Control; Control is ahead.',
    )

    await user.click(screen.getByRole('tab', { name: 'T001-EXAMPLE' }))
    await user.click(screen.getByRole('button', { name: 'CA' }))
    await user.click(screen.getByRole('button', { name: 'GB' }))
    const usLine = lineStartingWith(screen.getByRole('region', { name: 'Conclusion' }), 'V2-FAQ:')
    expect(usLine).toHaveTextContent('z = 2.38')
    expect(usLine).toHaveTextContent('p = 0.017')
    expect(usLine).toHaveTextContent('+10.3% revenue per visitor; conversion +12.5%')

    await user.click(screen.getByRole('button', { name: 'US' }))
    expect(screen.getByText('Select at least one market.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Conclusion' })).not.toBeInTheDocument()
    for (const caveat of CAVEATS) {
      expect(screen.queryByText(caveat)).not.toBeInTheDocument()
    }
  })

  it('shows the no-Control message with caveats', () => {
    const rows = [
      makeRow('V1', 'sessions', 1000, 'integer'),
      makeRow('V2', 'sessions', 1000, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    const banner = screen.getByRole('region', { name: 'Conclusion' })
    expect(
      within(banner).getByText('No Control variant in this test, so no conclusion can be drawn.', {
        selector: 'li',
      }),
    ).toBeInTheDocument()
    for (const caveat of CAVEATS) {
      expect(within(banner).getByText(caveat, { selector: 'li' })).toBeInTheDocument()
    }
  })
})

describe('Dashboard All toggle', () => {
  const marketChips = () => {
    const group = screen.getByRole('group', { name: 'Markets' })
    return within(group)
      .getAllByRole('button')
      .filter((b) => b.textContent !== 'All')
  }

  it('All toggles the whole market selection off and on', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    expect(screen.getAllByRole('button', { name: 'All' })).toHaveLength(1)
    const all = screen.getByRole('button', { name: 'All' })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(marketChips().length).toBeGreaterThan(1)

    // decorative divider
    const divider = document.querySelector('.chips__divider')
    expect(divider).not.toBeNull()
    expect(divider).toHaveAttribute('aria-hidden', 'true')

    await user.click(all)
    expect(screen.getByText('Select at least one market.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Conclusion' })).not.toBeInTheDocument()
    expect(all).toHaveAttribute('aria-pressed', 'false')
    for (const chip of marketChips()) expect(chip).toHaveAttribute('aria-pressed', 'false')

    await user.click(all)
    expect(all).toHaveAttribute('aria-pressed', 'true')
    for (const chip of marketChips()) expect(chip).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('Select at least one market.')).not.toBeInTheDocument()
  })

  it('All selects every market when only some are selected', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    await user.click(screen.getByRole('button', { name: 'US' }))
    const all = screen.getByRole('button', { name: 'All' })
    expect(all).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'US' })).toHaveAttribute('aria-pressed', 'false')

    await user.click(all)
    expect(all).toHaveAttribute('aria-pressed', 'true')
    for (const chip of marketChips()) expect(chip).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('table')).toBeInTheDocument()
  })
})

describe('Dashboard example badge', () => {
  it('badge is a Drive link only for bundled EXAMPLE data', () => {
    const { unmount } = render(<Dashboard rows={loadSampleRows()} />)
    const link = screen.getByRole('link', { name: 'EXAMPLE DATA' })
    expect(link).toHaveAttribute(
      'href',
      'https://drive.google.com/file/d/1UdHrMXWLSRPs6YE9f7pdg8ISymGvMR9u/view',
    )
    expect(link).toHaveAttribute('target', '_blank')
    const rel = (link.getAttribute('rel') ?? '').split(/\s+/)
    expect(rel).toContain('noopener')
    expect(rel).toContain('noreferrer')
    expect(link.childNodes).toHaveLength(1)
    unmount()

    // hand-built rows, label does not start with EXAMPLE
    const hand = render(
      <Dashboard
        rows={[makeRow('Control', 'sessions', 100, 'integer'), makeRow('V1', 'sessions', 100, 'integer')]}
      />,
    )
    expect(screen.queryByText('EXAMPLE DATA')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'EXAMPLE DATA' })).not.toBeInTheDocument()
    hand.unmount()

    // sample rows that were uploaded by the user
    render(<Dashboard rows={loadSampleRows()} isSample={false} />)
    expect(screen.queryByText('EXAMPLE DATA')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'EXAMPLE DATA' })).not.toBeInTheDocument()
  })
})
