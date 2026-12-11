import { readFileSync } from 'node:fs'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

describe('Dashboard collapsible conclusion', () => {
  const T1_LINE =
    'V2-FAQ: +11.0% revenue per visitor; conversion +12.3%, statistically significant (z = 3.09, p = 0.002). Winner: V2-FAQ.'
  const T1_SUMMARY = '1 variant compared with Control. Winner: V2-FAQ'

  it('collapses and expands the conclusion, remembers it across tests, markets and remount', async () => {
    const user = userEvent.setup()
    const rows = loadSampleRows()
    const { unmount } = render(<Dashboard rows={rows} />)

    const button = screen.getByRole('button', { name: 'Conclusion' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const bodyId = button.getAttribute('aria-controls')
    expect(bodyId).toBeTruthy()
    const body = document.getElementById(bodyId ?? '')
    expect(body).not.toBeNull()
    expect(within(body as HTMLElement).getByText(T1_LINE, { selector: 'li' })).toBeVisible()
    expect(screen.queryByText(T1_SUMMARY)).not.toBeInTheDocument()

    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
    const region = screen.getByRole('region', { name: 'Conclusion' })
    expect(within(region).queryAllByRole('listitem')).toHaveLength(0)
    expect(screen.getByText(T1_SUMMARY)).toBeVisible()
    expect(localStorage.getItem('ab-dashboard:v1:conclusion')).toBe('{"expanded":false}')

    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(screen.getByText('2 variants compared with Control. Winner: V1-Headline')).toBeVisible()
    expect(
      within(screen.getByRole('region', { name: 'Conclusion' })).queryAllByRole('listitem'),
    ).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.queryByRole('region', { name: 'Conclusion' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByRole('button', { name: 'Conclusion' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.getByText('2 variants compared with Control. Winner: V1-Headline')).toBeVisible()

    unmount()
    render(<Dashboard rows={rows} />)
    const again = screen.getByRole('button', { name: 'Conclusion' })
    expect(again).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText(T1_SUMMARY)).toBeVisible()
    expect(
      within(screen.getByRole('region', { name: 'Conclusion' })).queryAllByRole('listitem'),
    ).toHaveLength(0)

    again.focus()
    await user.keyboard('{Enter}')
    expect(again).toHaveAttribute('aria-expanded', 'true')
    const open = screen.getByRole('region', { name: 'Conclusion' })
    expect(within(open).getByText(T1_LINE, { selector: 'li' })).toBeVisible()
    for (const caveat of CAVEATS) {
      expect(within(open).getByText(caveat, { selector: 'li' })).toBeVisible()
    }
    expect(screen.queryByText(T1_SUMMARY)).not.toBeInTheDocument()
    expect(localStorage.getItem('ab-dashboard:v1:conclusion')).toBe('{"expanded":true}')
  })

  it('collapsed banner without Control reads No comparison available', async () => {
    const user = userEvent.setup()
    const rows = [
      makeRow('V1', 'sessions', 1000, 'integer'),
      makeRow('V2', 'sessions', 1000, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(screen.getByText('No comparison available')).toBeVisible()
  })
})

describe('Dashboard variant column order', () => {
  const headerNames = () => screen.getAllByRole('columnheader').map((h) => h.textContent)

  it('moves variant columns per test, keeps deltas against Control, restores them', async () => {
    const user = userEvent.setup()
    const rows = loadSampleRows()
    const { unmount } = render(<Dashboard rows={rows} />)
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))

    expect(screen.getByRole('button', { name: 'Move Control left' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move V2-Headline right' })).toBeDisabled()
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1-Headline', 'V2-Headline'])
    expect(sessionsCell('V1-Headline')).toHaveTextContent('17,200')
    const deltaText = (variant: string) =>
      cellsOf('Conversion rate')[variantIndex(variant)].querySelector('.delta')?.textContent
    const v1Delta = deltaText('V1-Headline')
    const v2Delta = deltaText('V2-Headline')
    expect(v1Delta).toBeTruthy()
    expect(v2Delta).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    // deltas are still measured against Control, not against the first column
    expect(deltaText('V1-Headline')).toBe(v1Delta)
    expect(deltaText('V2-Headline')).toBe(v2Delta)

    expect(headerNames()).toEqual(['Metric', 'V1-Headline', 'Control', 'V2-Headline'])
    expect(sessionsCell('V1-Headline')).toHaveTextContent('17,200')
    expect(cellsOf('Conversion rate')[variantIndex('Control')].querySelector('.delta')).toBeNull()
    expect(
      cellsOf('Conversion rate')[variantIndex('V1-Headline')].querySelector('.delta'),
    ).not.toBeNull()
    expect(
      cellsOf('Conversion rate')[variantIndex('V2-Headline')].querySelector('.delta'),
    ).not.toBeNull()
    const banner = screen.getByRole('region', { name: 'Conclusion' })
    expect(
      lineStartingWith(banner, 'V1-Headline:').compareDocumentPosition(
        lineStartingWith(banner, 'V2-Headline:'),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(localStorage.getItem('ab-dashboard:v1:columns:T002-EXAMPLE')).toBe(
      '{"columns":["V1-Headline","Control","V2-Headline"]}',
    )

    await user.click(screen.getByRole('tab', { name: 'T001-EXAMPLE' }))
    expect(headerNames()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(headerNames()).toEqual(['Metric', 'V1-Headline', 'Control', 'V2-Headline'])

    // the first test is also restored on a fresh render; the other test keeps its own saved order
    await user.click(screen.getByRole('tab', { name: 'T001-EXAMPLE' }))
    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    unmount()
    render(<Dashboard rows={rows} />)
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(headerNames()).toEqual(['Metric', 'V1-Headline', 'Control', 'V2-Headline'])
  })

  it('single variant disables both column buttons; no-Control test moves without deltas', async () => {
    const user = userEvent.setup()
    const single = render(<Dashboard rows={[makeRow('Control', 'sessions', 100, 'integer')]} />)
    expect(screen.getByRole('button', { name: 'Move Control left' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Control right' })).toBeDisabled()
    single.unmount()

    render(
      <Dashboard
        rows={[makeRow('V1', 'sessions', 100, 'integer'), makeRow('V2', 'sessions', 200, 'integer')]}
      />,
    )
    expect(headerNames()).toEqual(['Metric', 'V1', 'V2'])
    await user.click(screen.getByRole('button', { name: 'Move V1 right' }))
    expect(headerNames()).toEqual(['Metric', 'V2', 'V1'])
    expect(document.querySelector('.delta')).toBeNull()
  })
})

describe('Dashboard banner order independent of column order', () => {
  it('keeps banner lines in the default variant order when columns are reordered', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    await user.click(screen.getByRole('button', { name: 'Move V2-Headline left' }))

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual(['Metric', 'Control', 'V2-Headline', 'V1-Headline'])
    const banner = screen.getByRole('region', { name: 'Conclusion' })
    expect(
      lineStartingWith(banner, 'V1-Headline:').compareDocumentPosition(
        lineStartingWith(banner, 'V2-Headline:'),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})

describe('Dashboard test ids named like Object.prototype members', () => {
  const headerNames = () => screen.getAllByRole('columnheader').map((h) => h.textContent)

  it('loads, moves and restores columns for constructor and __proto__ tabs', async () => {
    const user = userEvent.setup()
    const rows = ['constructor', '__proto__'].flatMap((id) =>
      ['Control', 'V1'].flatMap((variant) => [
        { ...makeRow(variant, 'sessions', 1000, 'integer'), test_id: id },
        { ...makeRow(variant, 'purchases', 10, 'integer'), test_id: id },
      ]),
    )
    localStorage.setItem('ab-dashboard:v1:columns:constructor', '{"columns":["V1","Control"]}')
    localStorage.setItem('ab-dashboard:v1:columns:__proto__', '{"columns":["V1","Control"]}')
    render(<Dashboard rows={rows} />)

    // saved order is loaded on first visit to each tab, not hidden by inherited object members
    await user.click(screen.getByRole('tab', { name: 'constructor' }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(headerNames()).toEqual(['Metric', 'V1', 'Control'])
    await user.click(screen.getByRole('tab', { name: '__proto__' }))
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(headerNames()).toEqual(['Metric', 'V1', 'Control'])

    await user.click(screen.getByRole('button', { name: 'Move Control left' }))
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1'])
    expect(localStorage.getItem('ab-dashboard:v1:columns:__proto__')).toBe(
      '{"columns":["Control","V1"]}',
    )
    await user.click(screen.getByRole('tab', { name: 'constructor' }))
    expect(headerNames()).toEqual(['Metric', 'V1', 'Control'])
    await user.click(screen.getByRole('button', { name: 'Move Control left' }))
    expect(localStorage.getItem('ab-dashboard:v1:columns:constructor')).toBe(
      '{"columns":["Control","V1"]}',
    )
    await user.click(screen.getByRole('tab', { name: '__proto__' }))
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1'])
    await user.click(screen.getByRole('tab', { name: 'constructor' }))
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1'])
  })
})

// jsdom does not drop focus when React moves a node, so these are regression guards for the
// pending-focus logic in MetricTable and Dashboard, not a reproduction of the browser behaviour.
describe('Dashboard keyboard focus after actions', () => {
  const rowLabels = () => screen.getAllByRole('rowheader').map((h) => h.textContent)
  const button = (name: string) => screen.getByRole('button', { name })

  it('keeps focus on a row move button, or its sibling when the row reaches the edge', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    button('Move Sessions down').focus()
    await user.keyboard('{Enter}')
    expect(button('Move Sessions down')).toHaveFocus()

    const labels = rowLabels()
    const beforeLast = labels[labels.length - 2] ?? ''
    button(`Move ${beforeLast} down`).focus()
    await user.keyboard('{Enter}')
    expect(rowLabels()[labels.length - 1]).toBe(beforeLast)
    expect(button(`Move ${beforeLast} down`)).toBeDisabled()
    expect(button(`Move ${beforeLast} up`)).toHaveFocus()
  })

  it('keeps focus on a column move button, or its sibling at the border', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))

    button('Move Control right').focus()
    await user.keyboard('{Enter}')
    expect(button('Move Control right')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(button('Move Control right')).toBeDisabled()
    expect(button('Move Control left')).toHaveFocus()
  })

  it('keeps focus on the pin button when pinning moves the row to the pinned group', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    button('Pin Purchases').focus()
    await user.keyboard('{Enter}')
    expect(rowLabels()[0]).toBe('Purchases')
    expect(button('Pin Purchases')).toHaveFocus()
  })

  it('moves focus to the Conclusion button after Reset view', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(button('Move Control right'))

    button('Reset view').focus()
    await user.keyboard('{Enter}')
    expect(button('Reset view')).toBeDisabled()
    expect(button('Conclusion')).toHaveFocus()
  })
})

describe('Dashboard metric row pins and order', () => {
  const rowLabels = () => screen.getAllByRole('rowheader').map((h) => h.textContent)
  const ROWS_KEY = 'ab-dashboard:v1:rows'
  const PINNED_AND_MOVED_ORDER = [
    'Conversion rate',
    'Sessions',
    'Add to cart',
    'Checkout started',
    'Revenue',
    'Purchases',
  ]

  it('pins and moves rows inside their group, across tests, and saves them', async () => {
    const user = userEvent.setup()
    const rows = loadSampleRows()
    const { unmount } = render(<Dashboard rows={rows} />)

    const pin = screen.getByRole('button', { name: 'Pin Conversion rate' })
    expect(pin).toHaveAttribute('aria-pressed', 'false')
    const unpinnedGlyph = pin.textContent
    pin.focus()
    await user.keyboard('{ }')

    expect(pin).toHaveAttribute('aria-pressed', 'true')
    expect(rowLabels()[0]).toBe('Conversion rate')
    expect(pin.textContent).not.toBe(unpinnedGlyph)
    expect(screen.getByRole('button', { name: 'Pin Sessions' }).textContent).toBe(unpinnedGlyph)
    expect(screen.getByRole('button', { name: 'Move Conversion rate up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Conversion rate down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Sessions up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Sessions down' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move First rebill refund rate down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move First rebill refund rate up' })).toBeEnabled()

    // layout: the row header holds only text; the three buttons sit in the one trailing cell
    const sessionsCells = cellsOf('Sessions')
    expect(sessionsCells).toHaveLength(3)
    expect(within(sessionsCells[2]).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Pin Sessions',
      'Move Sessions up',
      'Move Sessions down',
    ])
    expect(within(screen.getByRole('rowheader', { name: 'Sessions' })).queryAllByRole('button')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Move Revenue up' }))
    expect(rowLabels().slice(0, 6)).toEqual(PINNED_AND_MOVED_ORDER)
    const expectedJson =
      '{"rows":["conversion_rate","sessions","add_to_cart","checkout_started","revenue","purchases","aov","revenue_per_visitor","upsell_take_rate","subscription_rate","first_rebill_refund_rate"],"pinned":["conversion_rate"]}'
    expect(localStorage.getItem(ROWS_KEY)).toBe(expectedJson)

    // global: the other test shows the same order and pin
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(rowLabels().slice(0, 6)).toEqual(PINNED_AND_MOVED_ORDER)
    expect(screen.getByRole('button', { name: 'Pin Conversion rate' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(localStorage.getItem(ROWS_KEY)).toBe(expectedJson)

    unmount()
    render(<Dashboard rows={rows} />)
    expect(rowLabels().slice(0, 6)).toEqual(PINNED_AND_MOVED_ORDER)
    expect(screen.getByRole('button', { name: 'Pin Conversion rate' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('saved rows with absent and new metrics', () => {
    localStorage.setItem(
      ROWS_KEY,
      '{"rows":["purchases","zzz"],"pinned":["yyy","bounce_rate"]}',
    )
    const rows = ['Control', 'V1'].flatMap((variant) => [
      makeRow(variant, 'sessions', 1000, 'integer'),
      makeRow(variant, 'purchases', 10, 'integer'),
      makeRow(variant, 'bounce_rate', 0.4, 'rate'),
    ])
    render(<Dashboard rows={rows} />)

    expect(rowLabels()).toEqual(['bounce_rate', 'Purchases', 'Sessions'])
    expect(screen.getByRole('button', { name: 'Pin bounce_rate' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'Pin Purchases' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.queryByText('yyy')).not.toBeInTheDocument()
    expect(screen.queryByText('zzz')).not.toBeInTheDocument()
  })
})

describe('Dashboard reset view', () => {
  const CONCLUSION_KEY = 'ab-dashboard:v1:conclusion'
  const ROWS_KEY = 'ab-dashboard:v1:rows'
  const T1_COLUMNS_KEY = 'ab-dashboard:v1:columns:T001-EXAMPLE'
  const T2_COLUMNS_KEY = 'ab-dashboard:v1:columns:T002-EXAMPLE'
  const resetButton = () => screen.getByRole('button', { name: 'Reset view' })
  const headerNames = () => screen.getAllByRole('columnheader').map((h) => h.textContent)
  const rowLabels = () => screen.getAllByRole('rowheader').map((h) => h.textContent)
  const pins = () => screen.getAllByRole('button', { name: /^Pin / })

  // Spies on Storage.prototype must be gone before the global localStorage.clear runs.
  afterEach(() => vi.restoreAllMocks())

  it('Reset view: disabled by default, enabled by a change, resets the current test only', async () => {
    const user = userEvent.setup()
    const rows = loadSampleRows()
    const { unmount } = render(<Dashboard rows={rows} />)
    expect(resetButton()).toBeDisabled()
    unmount()

    localStorage.setItem(ROWS_KEY, '{"rows":["zzz"],"pinned":["yyy"]}')
    render(<Dashboard rows={rows} />)
    expect(resetButton()).toBeDisabled()

    // Collapsing alone enables it; expanding again returns to the default view.
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(resetButton()).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(resetButton()).toBeDisabled()
    // A column move alone also enables it; moving back returns to the default view.
    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    expect(resetButton()).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Move Control left' }))
    expect(resetButton()).toBeDisabled()

    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    await user.click(screen.getByRole('tab', { name: 'T001-EXAMPLE' }))
    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    await user.click(screen.getByRole('button', { name: 'Pin Sessions' }))
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    expect(resetButton()).toBeEnabled()

    await user.click(resetButton())
    expect(screen.getByRole('button', { name: 'Conclusion' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(headerNames()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    expect(pins().every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(rowLabels()[0]).toBe('Sessions')
    expect(resetButton()).toBeDisabled()
    expect(localStorage.getItem(CONCLUSION_KEY)).toBeNull()
    expect(localStorage.getItem(ROWS_KEY)).toBeNull()
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()

    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(headerNames()).toEqual(['Metric', 'V1-Headline', 'Control', 'V2-Headline'])
    expect(localStorage.getItem(T2_COLUMNS_KEY)).not.toBeNull()
    expect(rowLabels()[0]).toBe('Sessions')
    expect(screen.getAllByRole('button', { name: 'All' })).toHaveLength(1)
  })

  it('rows and pins survive a remount with another dataset; mismatched columns ignored', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Dashboard key="a" rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Pin Purchases' }))
    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    const storedColumns = localStorage.getItem(T1_COLUMNS_KEY)
    expect(storedColumns).toBe('{"columns":["V2-FAQ","Control"]}')

    const other = ['Control', 'V1', 'V2'].flatMap((variant) => [
      { ...makeRow(variant, 'sessions', 1000, 'integer'), test_id: 'T001-EXAMPLE' },
      { ...makeRow(variant, 'purchases', 10, 'integer'), test_id: 'T001-EXAMPLE' },
      { ...makeRow(variant, 'bounce_rate', 0.4, 'rate'), test_id: 'T001-EXAMPLE' },
    ])
    rerender(<Dashboard key="b" rows={other} isSample={false} />)

    expect(rowLabels()).toEqual(['Purchases', 'Sessions', 'bounce_rate'])
    expect(screen.getByRole('button', { name: 'Pin Purchases' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1', 'V2'])
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBe(storedColumns)
  })

  it('works for the session with no alert when storage throws', async () => {
    const boom = () => {
      throw new Error('storage unavailable')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(screen.getByRole('button', { name: 'Conclusion' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    await user.click(screen.getByRole('button', { name: 'Move Control right' }))
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    await user.click(screen.getByRole('button', { name: 'Pin Purchases' }))
    await user.click(screen.getByRole('button', { name: 'Move Checkout started up' }))
    expect(rowLabels().slice(0, 4)).toEqual([
      'Purchases',
      'Sessions',
      'Checkout started',
      'Add to cart',
    ])

    expect(resetButton()).toBeEnabled()
    await user.click(resetButton())
    expect(screen.getByRole('button', { name: 'Conclusion' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(headerNames()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    expect(rowLabels().slice(0, 4)).toEqual([
      'Sessions',
      'Add to cart',
      'Checkout started',
      'Purchases',
    ])
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
