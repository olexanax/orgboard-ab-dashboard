import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseCsv } from '@/core/data'
import type { DataRow, ValueFormat } from '@/core/types'
import { Dashboard } from './Dashboard.tsx'

let restoreRects: () => void

beforeEach(() => {
  restoreRects = stubSortableRects()
})

afterEach(() => {
  restoreRects()
  cleanup()
})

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

type User = ReturnType<typeof userEvent.setup>

// Opens Edit layout, runs the action, then closes with Done so table queries see the page again.
async function layoutDo(user: User, run: (box: HTMLElement) => Promise<void> | void) {
  await user.click(screen.getByRole('button', { name: 'Edit layout' }))
  const box = screen.getByRole('dialog')
  await run(box)
  await user.click(within(box).getByRole('button', { name: 'Done' }))
}

// Keyboard drag of one dialog item by `steps` positions (negative moves it up).
// Needs stubSortableRects (installed for every test below) because jsdom has no layout.
async function dragIn(user: User, label: string, steps: number) {
  const handle = within(screen.getByRole('dialog')).getByRole('button', { name: `Drag ${label}` })
  act(() => handle.focus())
  const arrow = steps > 0 ? '{ArrowDown}' : '{ArrowUp}'
  await user.keyboard(`{ }${arrow.repeat(Math.abs(steps))}{ }`)
}

// Opens Edit layout, drags each [label, steps] pair in order, closes with Done.
function moveInLayout(user: User, ...moves: [string, number][]) {
  return layoutDo(user, async () => {
    for (const [label, steps] of moves) await dragIn(user, label, steps)
  })
}

function pressInLayout(user: User, ...names: string[]) {
  return layoutDo(user, async (box) => {
    for (const name of names) await user.click(within(box).getByRole('button', { name }))
  })
}

// The label of a row header without the aria-hidden pin marker, as assistive technology reads it.
function rowheaderName(header: HTMLElement): string {
  const copy = header.cloneNode(true) as HTMLElement
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove())
  return copy.textContent ?? ''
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

  it('labels an unknown metric by a humanised name, formats it as a percentage and never judges it', () => {
    const rows = [
      makeRow('Control', 'bounce_rate', 0.4, 'rate'),
      makeRow('V1', 'bounce_rate', 0.5, 'rate'),
      // unknown rates are weighted by purchases, so each variant needs a purchases row
      makeRow('Control', 'purchases', 10, 'integer'),
      makeRow('V1', 'purchases', 10, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    expect(screen.getByRole('rowheader', { name: 'Bounce rate' })).toBeInTheDocument()
    const cells = cellsOf('Bounce rate')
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

const T1_TEXT = 'V2-FAQ: +11.0% revenue per visitor; conversion +12.3%. Winner: V2-FAQ.'

function lineStartingWith(banner: HTMLElement, prefix: string): HTMLElement {
  const item = within(banner)
    .getAllByRole('listitem')
    .find((li) => li.querySelector('.conclusion__text')?.textContent?.startsWith(prefix))
  if (!item) throw new Error(`No banner line starts with ${prefix}`)
  return item
}

describe('Dashboard filters row and pp footnote', () => {
  const FOOTNOTE = 'pp = percentage points'

  it('puts the market chips and Edit layout in one row, with the tabs outside it', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    const row = document.querySelector('.filters-row') as HTMLElement
    expect(row).not.toBeNull()
    const chip = within(row).getByRole('button', { name: 'All' })
    const edit = within(row).getByRole('button', { name: 'Edit layout' })
    expect(chip.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const buttons = within(row).getAllByRole('button')
    expect(buttons[0]).toBe(chip)
    expect(buttons[buttons.length - 1]).toBe(edit)
    expect(within(row).queryByRole('tab')).toBeNull()
    expect(row.contains(screen.getByRole('tablist'))).toBe(false)
  })

  it('shows the pp footnote once after the table when a pp delta is rendered', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    expect(cellsOf('Conversion rate')[variantIndex('V2-FAQ')]).toHaveTextContent('+0.5 pp (+12.3%)')
    expect(screen.getAllByText(FOOTNOTE)).toHaveLength(1)
    const note = screen.getByText(FOOTNOTE)
    const table = screen.getByRole('table', { name: /^Metrics by variant for/ })
    expect(table.contains(note)).toBe(false)
    const wrap = table.closest('.table-wrap') as HTMLElement
    expect(wrap.nextElementSibling).toBe(note)
  })

  it('shows no pp footnote when no delta contains pp', () => {
    const rows = [
      makeRow('Control', 'purchases', 50, 'integer'),
      makeRow('V1', 'purchases', 60, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByText(FOOTNOTE)).not.toBeInTheDocument()
  })

  it('shows no pp footnote when no markets are selected', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    expect(screen.getByText(FOOTNOTE)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Select at least one market.')).toBeInTheDocument()
    expect(screen.queryByText(FOOTNOTE)).not.toBeInTheDocument()
  })

  it('the pp footnote is outside the table and not focusable', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    const note = screen.getByText(FOOTNOTE)
    expect(note.tagName).toBe('P')
    expect(note.closest('table')).toBeNull()
    expect(note).not.toHaveAttribute('tabindex')
    expect(note.querySelector('button, a, input, select, textarea, [tabindex]')).toBeNull()
    expect(note.closest('button, a')).toBeNull()
  })

  it('keeps the table name and delta text unchanged by the footnote', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    const table = screen.getByRole('table', { name: 'Metrics by variant for T001-EXAMPLE' })
    expect(table).not.toHaveTextContent(FOOTNOTE)
    expect(table.querySelectorAll('[tabindex], a, button, input')).toHaveLength(0)
    expect(cellsOf('Conversion rate')[variantIndex('V2-FAQ')]).toHaveTextContent('+0.5 pp (+12.3%)')
  })
})

describe('Dashboard conclusion banner', () => {
  it('shows conclusion lines and caveats above the table and follows test and markets', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    const banner = screen.getByRole('region', { name: 'Conclusion' })
    expect(within(banner).getByText(T1_TEXT, { selector: '.conclusion__text' })).toBeInTheDocument()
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
    // a message line is a single text node with no pill
    const message = within(banner).getByText(
      'No Control variant in this test, so no conclusion can be drawn.',
      { selector: 'li' },
    )
    expect(message.childNodes).toHaveLength(1)
    expect(banner.querySelector('.conclusion__pill')).toBeNull()
  })

  it('each variant line starts with its status pill', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const banner = screen.getByRole('region', { name: 'Conclusion' })
    const pill = banner.querySelector('.conclusion__pill') as HTMLElement
    expect(pill).toHaveTextContent(/^Winner$/)
    expect(pill).toHaveClass('conclusion__pill--good')
    const item = pill.closest('li') as HTMLElement
    expect(item.firstElementChild).toBe(pill)
    expect(item.textContent?.startsWith('Winner ')).toBe(true)

    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    const t2 = screen.getByRole('region', { name: 'Conclusion' })
    const pills = Array.from(t2.querySelectorAll('.conclusion__pill'))
    expect(pills.map((p) => p.textContent)).toEqual(['Winner', 'Worse'])
    expect(pills[0]).toHaveClass('conclusion__pill--good')
    expect(pills[1]).toHaveClass('conclusion__pill--bad')
    expect(pills[1]).not.toHaveClass('conclusion__pill--good')
  })

  it('shows the neutral pill for no clear difference and cannot compute', () => {
    const rows = [
      makeRow('Control', 'sessions', 1000, 'integer'),
      makeRow('Control', 'purchases', 100, 'integer'),
      makeRow('Control', 'revenue', 5000, 'currency_usd'),
      makeRow('V1', 'sessions', 1000, 'integer'),
      makeRow('V1', 'purchases', 110, 'integer'),
      makeRow('V1', 'revenue', 5500, 'currency_usd'),
      makeRow('V2', 'sessions', 0, 'integer'),
      makeRow('V2', 'purchases', 0, 'integer'),
      makeRow('V2', 'revenue', 0, 'currency_usd'),
    ]
    render(<Dashboard rows={rows} />)
    const banner = screen.getByRole('region', { name: 'Conclusion' })
    const pills = Array.from(banner.querySelectorAll('.conclusion__pill'))
    expect(pills.map((p) => p.textContent)).toEqual(['No clear difference', 'Cannot compute'])
    for (const p of pills) expect(p).toHaveClass('conclusion__pill--neutral')
    // the cannot-compute line has no stats element
    expect(pills[1].closest('li')?.querySelector('.conclusion__stats')).toBeNull()
  })

  it('stats are a separate element after the verdict', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    const banner = screen.getByRole('region', { name: 'Conclusion' })
    const text = banner.querySelector('.conclusion__text') as HTMLElement
    const stats = banner.querySelector('.conclusion__stats') as HTMLElement
    expect(text).toHaveTextContent(T1_TEXT)
    expect(text.textContent).not.toContain('z =')
    expect(stats).toHaveTextContent(/^\(z = 3\.09, p = 0\.002\)$/)
    expect(text.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(text.contains(stats)).toBe(false)
    expect(text.parentElement).toBe(stats.parentElement)
  })

  it('keeps the collapsed bar text unchanged for T001 and T002', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(document.querySelector('.conclusion__summary')).toHaveTextContent(
      /^1 variant compared with Control\. Winner: V2-FAQ$/,
    )
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(document.querySelector('.conclusion__summary')).toHaveTextContent(
      /^2 variants compared with Control\. Winner: V1-Headline$/,
    )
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

describe('Dashboard collapsible conclusion', () => {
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
    expect(
      within(body as HTMLElement).getByText(T1_TEXT, { selector: '.conclusion__text' }),
    ).toBeVisible()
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
    expect(within(open).getByText(T1_TEXT, { selector: '.conclusion__text' })).toBeVisible()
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

    expect(headerNames()).toEqual(['Metric', 'Control', 'V1-Headline', 'V2-Headline'])
    expect(sessionsCell('V1-Headline')).toHaveTextContent('17,200')
    const deltaText = (variant: string) =>
      cellsOf('Conversion rate')[variantIndex(variant)].querySelector('.delta')?.textContent
    const v1Delta = deltaText('V1-Headline')
    const v2Delta = deltaText('V2-Headline')
    expect(v1Delta).toBeTruthy()
    expect(v2Delta).toBeTruthy()

    await moveInLayout(user, ['Control', 1])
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
    await moveInLayout(user, ['Control', 1])
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    unmount()
    render(<Dashboard rows={rows} />)
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(headerNames()).toEqual(['Metric', 'V1-Headline', 'Control', 'V2-Headline'])
  })

  it('single variant has no column drag handle; no-Control test moves without deltas', async () => {
    const user = userEvent.setup()
    const single = render(<Dashboard rows={[makeRow('Control', 'sessions', 100, 'integer')]} />)
    await layoutDo(user, (box) => {
      expect(within(box).queryByRole('button', { name: /^Drag / })).not.toBeInTheDocument()
    })
    single.unmount()

    render(
      <Dashboard
        rows={[
          makeRow('V1', 'sessions', 100, 'integer'),
          makeRow('V2', 'sessions', 200, 'integer'),
        ]}
      />,
    )
    expect(headerNames()).toEqual(['Metric', 'V1', 'V2'])
    await moveInLayout(user, ['V1', 1])
    expect(headerNames()).toEqual(['Metric', 'V2', 'V1'])
    expect(document.querySelector('.delta')).toBeNull()
  })
})

describe('Dashboard banner order independent of column order', () => {
  it('keeps banner lines in the default variant order when columns are reordered', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    await moveInLayout(user, ['V2-Headline', -1])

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

    await moveInLayout(user, ['Control', -1])
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1'])
    expect(localStorage.getItem('ab-dashboard:v1:columns:__proto__')).toBe(
      '{"columns":["Control","V1"]}',
    )
    await user.click(screen.getByRole('tab', { name: 'constructor' }))
    expect(headerNames()).toEqual(['Metric', 'V1', 'Control'])
    await moveInLayout(user, ['Control', -1])
    expect(localStorage.getItem('ab-dashboard:v1:columns:constructor')).toBe(
      '{"columns":["Control","V1"]}',
    )
    await user.click(screen.getByRole('tab', { name: '__proto__' }))
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1'])
    await user.click(screen.getByRole('tab', { name: 'constructor' }))
    expect(headerNames()).toEqual(['Metric', 'Control', 'V1'])
  })
})

describe('Dashboard metric row pins and order', () => {
  const rowLabels = () => screen.getAllByRole('rowheader').map(rowheaderName)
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

    await layoutDo(user, async (box) => {
      const pinOf = (label: string) => within(box).getByRole('button', { name: `Pin ${label}` })
      const handleOf = (label: string) =>
        within(box).queryByRole('button', { name: `Drag ${label}` })
      expect(pinOf('Conversion rate')).toHaveAttribute('aria-pressed', 'false')
      const unpinnedGlyph = pinOf('Conversion rate').textContent
      pinOf('Conversion rate').focus()
      await user.keyboard('{ }')

      expect(pinOf('Conversion rate')).toHaveAttribute('aria-pressed', 'true')
      expect(pinOf('Conversion rate').textContent).not.toBe(unpinnedGlyph)
      expect(pinOf('Sessions').textContent).toBe(unpinnedGlyph)
      // the lone pinned row keeps its handle; every row has one
      expect(handleOf('Conversion rate')).toBeInTheDocument()
      expect(handleOf('Sessions')).toBeInTheDocument()
    })
    expect(rowLabels()[0]).toBe('Conversion rate')

    // layout: two value cells per body row, no buttons, no header cell, a hidden marker on pinned rows
    const table = screen.getByRole('table')
    expect(cellsOf('Sessions')).toHaveLength(2)
    for (const row of within(table).getAllByRole('row').slice(1)) {
      expect(within(row).getAllByRole('cell')).toHaveLength(2)
    }
    expect(within(table).queryAllByRole('button')).toHaveLength(0)
    expect(table.querySelectorAll('thead td')).toHaveLength(0)
    expect(within(within(table).getAllByRole('row')[0]).queryAllByRole('cell')).toHaveLength(0)
    const marks = table.querySelectorAll('.metric-table__pin-mark')
    expect(marks).toHaveLength(1)
    expect(marks[0]).toHaveAttribute('aria-hidden', 'true')
    expect(marks[0].closest('th')).toBe(screen.getByRole('rowheader', { name: 'Conversion rate' }))
    expect(screen.getByRole('rowheader', { name: 'Sessions' })).toHaveTextContent(/^Sessions$/)

    await moveInLayout(user, ['Revenue', -1])
    expect(rowLabels().slice(0, 6)).toEqual(PINNED_AND_MOVED_ORDER)
    const expectedJson =
      '{"rows":["conversion_rate","sessions","add_to_cart","checkout_started","revenue","purchases","aov","revenue_per_visitor","upsell_take_rate","subscription_rate","first_rebill_refund_rate"],"pinned":["conversion_rate"]}'
    expect(localStorage.getItem(ROWS_KEY)).toBe(expectedJson)

    // global: the other test shows the same order and pin
    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    expect(rowLabels().slice(0, 6)).toEqual(PINNED_AND_MOVED_ORDER)
    await layoutDo(user, (box) => {
      expect(within(box).getByRole('button', { name: 'Pin Conversion rate' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    expect(localStorage.getItem(ROWS_KEY)).toBe(expectedJson)

    unmount()
    render(<Dashboard rows={rows} />)
    expect(rowLabels().slice(0, 6)).toEqual(PINNED_AND_MOVED_ORDER)
    await layoutDo(user, (box) => {
      expect(within(box).getByRole('button', { name: 'Pin Conversion rate' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
  })

  it('saved rows with absent and new metrics', async () => {
    const user = userEvent.setup()
    localStorage.setItem(ROWS_KEY, '{"rows":["purchases","zzz"],"pinned":["yyy","bounce_rate"]}')
    const rows = ['Control', 'V1'].flatMap((variant) => [
      makeRow(variant, 'sessions', 1000, 'integer'),
      makeRow(variant, 'purchases', 10, 'integer'),
      makeRow(variant, 'bounce_rate', 0.4, 'rate'),
    ])
    render(<Dashboard rows={rows} />)

    expect(rowLabels()).toEqual(['Bounce rate', 'Purchases', 'Sessions', 'Conversion rate'])
    await layoutDo(user, async (box) => {
      expect(within(box).getByRole('button', { name: 'Pin Bounce rate' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      expect(within(box).getByRole('button', { name: 'Pin Purchases' })).toHaveAttribute(
        'aria-pressed',
        'false',
      )
      // the dialog shows the humanised label, while the saved layout keeps the raw name
      expect(within(box).getByText('Bounce rate')).toBeInTheDocument()
      await user.click(within(box).getByRole('button', { name: 'Pin Purchases' }))
      const saved = localStorage.getItem(ROWS_KEY) ?? ''
      expect(saved).toContain('"bounce_rate"')
      expect(saved).not.toContain('Bounce rate')
    })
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
  const rowLabels = () => screen.getAllByRole('rowheader').map(rowheaderName)

  // Spies on Storage.prototype must be gone before the global localStorage.clear runs.
  afterEach(() => vi.restoreAllMocks())

  it('Reset view: disabled by default, enabled by a change, resets the current test only', async () => {
    const user = userEvent.setup()
    const rows = loadSampleRows()
    const { unmount } = render(<Dashboard rows={rows} />)
    expect(screen.queryByRole('button', { name: 'Reset view' })).not.toBeInTheDocument()
    await layoutDo(user, () => expect(resetButton()).toBeDisabled())
    unmount()

    localStorage.setItem(ROWS_KEY, '{"rows":["zzz"],"pinned":["yyy"]}')
    render(<Dashboard rows={rows} />)
    await layoutDo(user, () => expect(resetButton()).toBeDisabled())

    // Collapsing alone does not enable it.
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    await layoutDo(user, () => expect(resetButton()).toBeDisabled())
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    await layoutDo(user, () => expect(resetButton()).toBeDisabled())
    // A column move alone also enables it; moving back returns to the default view.
    await moveInLayout(user, ['Control', 1])
    await layoutDo(user, () => expect(resetButton()).toBeEnabled())
    await moveInLayout(user, ['Control', -1])
    await layoutDo(user, () => expect(resetButton()).toBeDisabled())

    await user.click(screen.getByRole('tab', { name: 'T002-EXAMPLE' }))
    await moveInLayout(user, ['Control', 1])
    await user.click(screen.getByRole('tab', { name: 'T001-EXAMPLE' }))
    await moveInLayout(user, ['Control', 1])
    await pressInLayout(user, 'Pin Sessions')
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])

    await layoutDo(user, async () => {
      expect(resetButton()).toBeEnabled()
      await user.click(resetButton())
      expect(resetButton()).toBeDisabled()
      expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' })).toHaveFocus()
    })
    // Reset never touches the banner: it stays collapsed and the stored key stays.
    expect(screen.getByRole('button', { name: 'Conclusion' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(headerNames()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    await layoutDo(user, (box) => {
      const pins = within(box).getAllByRole('button', { name: /^Pin / })
      expect(pins.every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
      expect(resetButton()).toBeDisabled()
    })
    expect(rowLabels()[0]).toBe('Sessions')
    expect(localStorage.getItem(CONCLUSION_KEY)).toBe('{"expanded":false}')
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
    await pressInLayout(user, 'Pin Purchases')
    await moveInLayout(user, ['Control', 1])
    const storedColumns = localStorage.getItem(T1_COLUMNS_KEY)
    expect(storedColumns).toBe('{"columns":["V2-FAQ","Control"]}')

    const other = ['Control', 'V1', 'V2'].flatMap((variant) => [
      { ...makeRow(variant, 'sessions', 1000, 'integer'), test_id: 'T001-EXAMPLE' },
      { ...makeRow(variant, 'purchases', 10, 'integer'), test_id: 'T001-EXAMPLE' },
      { ...makeRow(variant, 'bounce_rate', 0.4, 'rate'), test_id: 'T001-EXAMPLE' },
    ])
    rerender(<Dashboard key="b" rows={other} />)

    expect(rowLabels()).toEqual(['Purchases', 'Sessions', 'Conversion rate', 'Bounce rate'])
    await layoutDo(user, (box) => {
      expect(within(box).getByRole('button', { name: 'Pin Purchases' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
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
    await moveInLayout(user, ['Control', 1])
    expect(headerNames()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    await pressInLayout(user, 'Pin Purchases')
    await moveInLayout(user, ['Checkout started', -1])
    expect(rowLabels().slice(0, 4)).toEqual([
      'Purchases',
      'Sessions',
      'Checkout started',
      'Add to cart',
    ])

    await layoutDo(user, async () => {
      expect(resetButton()).toBeEnabled()
      await user.click(resetButton())
    })
    expect(screen.getByRole('button', { name: 'Conclusion' })).toHaveAttribute(
      'aria-expanded',
      'false',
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

describe('Dashboard tooltips and conclusion bar', () => {
  const TIPS = {
    all: 'Select or clear all markets.',
  }

  afterEach(() => vi.useRealTimers())

  it('bar is one button named Conclusion with Hide/Show; aria-controls only while expanded; Space toggles', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    const region = screen.getByRole('region', { name: 'Conclusion' })
    expect(within(region).getAllByRole('button', { name: 'Conclusion' })).toHaveLength(1)
    const bar = screen.getByRole('button', { name: 'Conclusion' })
    expect(bar).toHaveAttribute('aria-expanded', 'true')
    expect(bar).toHaveAttribute('aria-controls')
    expect(bar).toHaveTextContent('Hide')
    expect(bar).not.toHaveTextContent('Show')

    bar.focus()
    await user.keyboard(' ')
    expect(bar).toHaveAttribute('aria-expanded', 'false')
    expect(bar).not.toHaveAttribute('aria-controls')
    expect(bar).toHaveTextContent('Show')
    expect(screen.getByRole('button', { name: 'Conclusion' })).toBe(bar)
    expect(screen.getByText('1 variant compared with Control. Winner: V2-FAQ')).toBeVisible()
    expect(localStorage.getItem('ab-dashboard:v1:conclusion')).toBe('{"expanded":false}')

    await user.keyboard(' ')
    expect(bar).toHaveAttribute('aria-expanded', 'true')
    expect(bar).toHaveAttribute('aria-controls')
    expect(localStorage.getItem('ab-dashboard:v1:conclusion')).toBe('{"expanded":true}')
  })

  it('each tooltip opens on focus with exact text and aria-describedby, closes on Escape and blur', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)

    const cases: [HTMLElement, HTMLElement, string][] = [
      [
        screen.getByRole('button', { name: 'All' }),
        screen.getByRole('button', { name: 'All' }),
        TIPS.all,
      ],
    ]

    for (const [focusTarget, described, text] of cases) {
      expect(described).not.toHaveAttribute('aria-describedby')
      act(() => focusTarget.focus())
      const tip = await screen.findByRole('tooltip')
      expect(tip).toHaveTextContent(text)
      expect(described).toHaveAttribute('aria-describedby', tip.id)

      await user.keyboard('{Escape}')
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
      expect(described).not.toHaveAttribute('aria-describedby')

      act(() => {
        focusTarget.blur()
        focusTarget.focus()
      })
      expect(await screen.findByRole('tooltip')).toHaveTextContent(text)
      act(() => focusTarget.blur())
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    }
  })

  it('the Conclusion bar shows no tooltip on hover or focus', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    render(<Dashboard rows={loadSampleRows()} />)
    const bar = screen.getByRole('button', { name: 'Conclusion' })

    fireEvent.pointerMove(bar)
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(bar).not.toHaveAttribute('aria-describedby')

    act(() => bar.focus())
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(bar).not.toHaveAttribute('aria-describedby')
  })

  it('tooltips keep accessible names and add no tab stop', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    expect(screen.getByRole('button', { name: 'All' })).not.toHaveAttribute('tabindex')
    expect(screen.getByRole('button', { name: 'Conclusion' })).not.toHaveAttribute('tabindex')
  })

  it('hover opens after 300 ms, pointer leave closes', () => {
    // Only the timers are faked: fake Date or microtasks would hang Testing Library.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    render(<Dashboard rows={loadSampleRows()} />)
    const trigger = screen.getByRole('button', { name: 'All' })

    fireEvent.pointerMove(trigger)
    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByRole('tooltip')).toHaveTextContent(TIPS.all)

    fireEvent.pointerLeave(trigger)
    fireEvent.pointerMove(document, { clientX: 500, clientY: 500 })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })
})

describe('Dashboard edit layout dialog', () => {
  const ROWS_KEY = 'ab-dashboard:v1:rows'
  const T1_COLUMNS_KEY = 'ab-dashboard:v1:columns:T001-EXAMPLE'
  const CONCLUSION_KEY = 'ab-dashboard:v1:conclusion'
  const RESET_TIP = 'Restore the default order of columns and rows and remove pins.'
  const DEFAULT_ROWS = [
    'Sessions',
    'Add to cart',
    'Checkout started',
    'Purchases',
    'Revenue',
    'Conversion rate',
    'AOV',
    'Revenue per visitor',
    'Upsell take rate',
    'Subscription rate',
    'First rebill refund rate',
  ]

  afterEach(() => vi.restoreAllMocks())

  // The table sits behind the modal (aria-hidden), so table queries need hidden: true.
  const tableHeaders = () =>
    screen.getAllByRole('columnheader', { hidden: true }).map((h) => h.textContent)
  const tableRows = () => screen.getAllByRole('rowheader', { hidden: true }).map(rowheaderName)
  const dialog = () => screen.getByRole('dialog')
  const inDialog = (name: string | RegExp) => within(dialog()).getByRole('button', { name })
  const itemLabels = (list: HTMLElement) =>
    within(list)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.layout-item__label')?.textContent)

  async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    return screen.getByRole('dialog')
  }

  it('opens titled dialog with description, Close, Columns, Rows; background aria-hidden; Tab stays inside', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    const box = await openDialog(user)
    expect(box).toHaveAccessibleName('Edit layout')
    expect(box).toHaveAccessibleDescription(
      'Reorder columns and rows and pin rows. Changes apply immediately.',
    )
    expect(within(box).getByRole('button', { name: 'Close' })).toBeInTheDocument()
    expect(within(box).getByRole('region', { name: 'Columns' })).toBeInTheDocument()
    expect(within(box).getByRole('region', { name: 'Rows' })).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: 'Done' })).toBeInTheDocument()
    // Close is the first tabbable, so it has the initial focus.
    expect(inDialog('Close')).toHaveFocus()

    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getAllByRole('tab', { hidden: true }).length).toBeGreaterThan(0)

    for (let i = 0; i < 40; i++) {
      await user.tab()
      expect(box).toContainElement(document.activeElement as HTMLElement)
    }
    for (let i = 0; i < 5; i++) {
      await user.tab({ shift: true })
      expect(box).toContainElement(document.activeElement as HTMLElement)
    }
  })

  it('Done, Close and Escape close it; focus returns to Edit layout', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const trigger = screen.getByRole('button', { name: 'Edit layout' })

    for (const close of ['Done', 'Close', 'Escape']) {
      await openDialog(user)
      if (close === 'Escape') await user.keyboard('{Escape}')
      else await user.click(inDialog(close))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
      expect(screen.getAllByRole('tab').length).toBeGreaterThan(0)
    }
  })

  it('lists current variants and displayed metrics in Pinned/Not pinned; absent saved metrics not listed', async () => {
    const user = userEvent.setup()
    localStorage.setItem(ROWS_KEY, '{"rows":["zzz"],"pinned":["purchases","yyy"]}')
    localStorage.setItem(T1_COLUMNS_KEY, '{"columns":["V2-FAQ","Control"]}')
    render(<Dashboard rows={loadSampleRows()} />)
    const box = await openDialog(user)

    const columns = within(within(box).getByRole('region', { name: 'Columns' })).getByRole('list')
    expect(itemLabels(columns)).toEqual(['V2-FAQ', 'Control'])
    const pinned = within(box).getByRole('group', { name: 'Pinned' })
    expect(itemLabels(within(pinned).getByRole('list'))).toEqual(['Purchases'])
    const rest = within(box).getByRole('group', { name: 'Not pinned' })
    expect(itemLabels(within(rest).getByRole('list'))).toEqual(
      DEFAULT_ROWS.filter((l) => l !== 'Purchases'),
    )
    expect(within(box).queryByText(/zzz|yyy/)).not.toBeInTheDocument()
  })

  it('shows no Pinned group when nothing is pinned', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const box = await openDialog(user)
    expect(within(box).queryByRole('group', { name: 'Pinned' })).not.toBeInTheDocument()
    const rest = within(box).getByRole('group', { name: 'Not pinned' })
    expect(itemLabels(within(rest).getByRole('list'))).toEqual(DEFAULT_ROWS)
  })

  it('every item has a drag handle, the lone pinned row too; dragging past an edge changes nothing', async () => {
    const user = userEvent.setup()
    localStorage.setItem(ROWS_KEY, '{"rows":[],"pinned":["purchases"]}')
    render(<Dashboard rows={loadSampleRows()} />)
    const box = await openDialog(user)

    expect(within(box).getAllByRole('button', { name: /^Drag / })).toHaveLength(2 + 11)
    expect(
      within(within(box).getByRole('group', { name: 'Pinned' })).getByRole('button', {
        name: 'Drag Purchases',
      }),
    ).toBeInTheDocument()
    expect(within(box).queryByRole('button', { name: /^Move / })).toBeNull()

    // first column up and last column down stay where they are, nothing is saved
    await dragIn(user, 'Control', -1)
    await dragIn(user, 'V2-FAQ', 1)
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()
  })

  it('drag and pins update table and storage immediately', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const box = await openDialog(user)
    const columnList = () =>
      within(within(box).getByRole('region', { name: 'Columns' })).getByRole('list')
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])

    await dragIn(user, 'Control', 1)
    expect(tableHeaders()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBe('{"columns":["V2-FAQ","Control"]}')
    expect(itemLabels(columnList())).toEqual(['V2-FAQ', 'Control'])
    await dragIn(user, 'Control', -1)
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])

    await dragIn(user, 'Sessions', 1)
    expect(tableRows().slice(0, 3)).toEqual(['Add to cart', 'Sessions', 'Checkout started'])
    expect(JSON.parse(localStorage.getItem(ROWS_KEY) as string).rows.slice(0, 3)).toEqual([
      'add_to_cart',
      'sessions',
      'checkout_started',
    ])

    const pin = within(box).getByRole('button', { name: 'Pin Purchases' })
    expect(pin).toHaveAttribute('aria-pressed', 'false')
    await user.click(pin)
    expect(within(box).getByRole('button', { name: 'Pin Purchases' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(tableRows()[0]).toBe('Purchases')
    expect(JSON.parse(localStorage.getItem(ROWS_KEY) as string).pinned).toEqual(['purchases'])
    expect(
      itemLabels(within(within(box).getByRole('group', { name: 'Pinned' })).getByRole('list')),
    ).toEqual(['Purchases'])

    await user.click(within(box).getByRole('button', { name: 'Pin Purchases' }))
    expect(tableRows()[0]).toBe('Add to cart')
    expect(within(box).queryByRole('group', { name: 'Pinned' })).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(ROWS_KEY) as string).pinned).toEqual([])
  })

  it('focus lands on the row Pin button after a group change', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    const btn = (name: string) => within(dialog()).getByRole('button', { name })

    // pinning moves the row to another group: focus lands on its Pin button there
    // (fireEvent does not move focus itself, so any focus here comes from the dialog code)
    fireEvent.click(btn('Pin Purchases'))
    expect(btn('Pin Purchases')).toHaveFocus()
    expect(btn('Pin Purchases')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(btn('Pin Purchases'))
    expect(btn('Pin Purchases')).toHaveFocus()
    expect(btn('Pin Purchases')).toHaveAttribute('aria-pressed', 'false')
  })

  it('dialog Reset view resets, stays open, is disabled, focuses Done; banner state and key unchanged', async () => {
    const user = userEvent.setup()
    localStorage.setItem(ROWS_KEY, '{"rows":[],"pinned":["purchases"]}')
    localStorage.setItem(T1_COLUMNS_KEY, '{"columns":["V2-FAQ","Control"]}')
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Conclusion' }))
    expect(localStorage.getItem(CONCLUSION_KEY)).toBe('{"expanded":false}')
    const box = await openDialog(user)
    const reset = within(box).getByRole('button', { name: 'Reset view' })
    expect(reset).toBeEnabled()
    expect(tableHeaders()).toEqual(['Metric', 'V2-FAQ', 'Control'])

    await user.click(reset)
    expect(screen.getByRole('dialog')).toBe(box)
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    expect(tableRows()).toEqual(DEFAULT_ROWS)
    expect(reset).toBeDisabled()
    expect(within(box).getByRole('button', { name: 'Done' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Conclusion', hidden: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(localStorage.getItem(CONCLUSION_KEY)).toBe('{"expanded":false}')
    expect(localStorage.getItem(ROWS_KEY)).toBeNull()
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()
  })

  it('collapsing the banner alone leaves Reset view disabled; a column drag enables it; Reset keeps the banner collapsed', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const bar = screen.getByRole('button', { name: 'Conclusion' })
    await user.click(bar)
    expect(bar).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Reset view' })).not.toBeInTheDocument()

    const box = await openDialog(user)
    const reset = within(box).getByRole('button', { name: 'Reset view' })
    expect(reset).toBeDisabled()

    await dragIn(user, 'Control', 1)
    expect(reset).toBeEnabled()
    await user.click(reset)
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    expect(reset).toBeDisabled()
    await user.click(within(box).getByRole('button', { name: 'Done' }))
    expect(bar).toHaveAttribute('aria-expanded', 'false')
    expect(localStorage.getItem(CONCLUSION_KEY)).toBe('{"expanded":false}')
  })

  it('single variant or single metric: no drag handle for it, pin works', async () => {
    const user = userEvent.setup()
    const noHandles = () =>
      expect(within(dialog()).queryByRole('button', { name: /^Drag / })).toBeNull()

    const oneOfEach = render(<Dashboard rows={[makeRow('Control', 'sessions', 100, 'integer')]} />)
    const box = await openDialog(user)
    noHandles()
    expect(within(box).getByText('Control')).toBeInTheDocument()
    const pin = within(box).getByRole('button', { name: 'Pin Sessions' })
    expect(pin).toHaveAttribute('aria-pressed', 'false')
    await user.click(pin)
    expect(within(box).getByRole('button', { name: 'Pin Sessions' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(JSON.parse(localStorage.getItem(ROWS_KEY) as string).pinned).toEqual(['sessions'])
    oneOfEach.unmount()

    // one metric, two variants: columns keep their handles, the row has none
    const oneMetric = render(
      <Dashboard
        rows={[
          makeRow('V1', 'sessions', 100, 'integer'),
          makeRow('V2', 'sessions', 200, 'integer'),
        ]}
      />,
    )
    await openDialog(user)
    expect(within(dialog()).getByRole('button', { name: 'Drag V1' })).toBeEnabled()
    expect(within(dialog()).queryByRole('button', { name: 'Drag Sessions' })).toBeNull()
    expect(within(dialog()).getByRole('button', { name: 'Pin Sessions' })).toBeInTheDocument()
    oneMetric.unmount()

    // the pin saved above would otherwise make Sessions a lone pinned row
    localStorage.clear()
    // one variant, two metrics: rows keep their handles, the column has none
    render(
      <Dashboard
        rows={[makeRow('V1', 'sessions', 100, 'integer'), makeRow('V1', 'purchases', 5, 'integer')]}
      />,
    )
    await openDialog(user)
    expect(within(dialog()).queryByRole('button', { name: 'Drag V1' })).toBeNull()
    expect(within(dialog()).getByRole('button', { name: 'Drag Sessions' })).toBeEnabled()
  })

  it('Edit layout is enabled with no market selected', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getByText('Select at least one market.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit layout' })).toBeEnabled()
    const box = await openDialog(user)
    expect(within(box).getByRole('button', { name: 'Drag Control' })).toBeEnabled()
  })

  it('disabled Reset view in the dialog: tooltip on wrapper hover, no tabindex', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const box = await openDialog(user)
    const reset = within(box).getByRole('button', { name: 'Reset view' })
    expect(reset).toBeDisabled()
    expect(reset).not.toHaveAttribute('tabindex')
    const wrap = reset.parentElement as HTMLElement
    expect(wrap).not.toHaveAttribute('tabindex')

    await user.hover(wrap)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(RESET_TIP)
    expect(wrap).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id)
    expect(reset).not.toHaveAttribute('tabindex')
  })

  it('dialog shows the new test columns after a tab switch', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const box = await openDialog(user)
    const list = () =>
      within(within(box).getByRole('region', { name: 'Columns' })).getByRole('list')
    expect(itemLabels(list())).toEqual(['Control', 'V2-FAQ'])

    fireEvent.click(screen.getByRole('tab', { name: 'T002-EXAMPLE', hidden: true }))
    expect(itemLabels(list())).toEqual(['Control', 'V1-Headline', 'V2-Headline'])
  })

  it('dialog tooltip texts', async () => {
    const user = userEvent.setup()
    localStorage.setItem(T1_COLUMNS_KEY, '{"columns":["V2-FAQ","Control"]}')
    render(<Dashboard rows={loadSampleRows()} />)
    const trigger = screen.getByRole('button', { name: 'Edit layout' })
    const box = await openDialog(user)
    // opening moves focus into the dialog; the trigger tip is checked after closing it
    const reset = within(box).getByRole('button', { name: 'Reset view' })
    const cases: [HTMLElement, HTMLElement, string][] = [
      [
        within(box).getByRole('button', { name: 'Drag Control' }),
        within(box).getByRole('button', { name: 'Drag Control' }),
        'Drag to reorder.',
      ],
      [
        within(box).getByRole('button', { name: 'Pin Sessions' }),
        within(box).getByRole('button', { name: 'Pin Sessions' }),
        'Pin to the top or unpin.',
      ],
      [reset, reset.parentElement as HTMLElement, RESET_TIP],
    ]
    for (const [target, described, text] of cases) {
      act(() => target.focus())
      const tip = await screen.findByRole('tooltip')
      expect(tip).toHaveTextContent(text)
      // the drag handle also carries dnd-kit's own instructions id
      expect(described).toHaveAttribute('aria-describedby', expect.stringContaining(tip.id))
      act(() => target.blur())
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    }

    await user.click(within(box).getByRole('button', { name: 'Done' }))
    act(() => trigger.blur())
    act(() => trigger.focus())
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Reorder columns and rows and pin rows.',
    )
  })
})

// jsdom has no layout, and dnd-kit's keyboard sensor needs element rects. Process boundary: layout.
// Each list item gets a 200x40 box stacked by its index among its parent's items; everything
// else keeps the original result. Returns a function that restores the originals.
function stubSortableRects(): () => void {
  const original = Element.prototype.getBoundingClientRect
  const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element,
  ) {
    const parent = this.parentElement
    if (this.tagName === 'LI' && parent !== null && parent.matches('ul.layout-list')) {
      const i = Array.from(parent.children)
        .filter((c) => c.tagName === 'LI')
        .indexOf(this)
      const top = i * 40
      return {
        x: 0,
        y: top,
        left: 0,
        top,
        width: 200,
        height: 40,
        right: 200,
        bottom: top + 40,
        toJSON: () => ({}),
      } as DOMRect
    }
    return original.call(this)
  })
  const hadScroll = 'scrollIntoView' in Element.prototype
  if (!hadScroll) {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: () => {},
      configurable: true,
      writable: true,
    })
  }
  return () => {
    spy.mockRestore()
    if (!hadScroll) delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView
  }
}

describe('Dashboard edit layout drag', () => {
  const ROWS_KEY = 'ab-dashboard:v1:rows'
  const T1_COLUMNS_KEY = 'ab-dashboard:v1:columns:T001-EXAMPLE'

  afterEach(() => vi.restoreAllMocks())

  const dialog = () => screen.getByRole('dialog')
  const handle = (label: string) => within(dialog()).getByRole('button', { name: `Drag ${label}` })
  const savedRows = () => JSON.parse(localStorage.getItem(ROWS_KEY) as string)
  const tableRows = () => screen.getAllByRole('rowheader', { hidden: true }).map(rowheaderName)
  const tableHeaders = () =>
    screen.getAllByRole('columnheader', { hidden: true }).map((h) => h.textContent)
  const list = (box: HTMLElement, group: string) =>
    within(within(box).getByRole('group', { name: group })).getByRole('list')
  const labelsOf = (ul: HTMLElement) =>
    within(ul)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.layout-item__label')?.textContent)
  // one live region per list; only the list being dragged has text
  const status = () =>
    screen
      .getAllByRole('status', { hidden: true })
      .find((el) => el.textContent !== '') as HTMLElement

  async function openAndFocus(user: ReturnType<typeof userEvent.setup>, label: string) {
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    const h = handle(label)
    act(() => h.focus())
    return h
  }

  it('keyboard drag reorders a row in its group and saves', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await openAndFocus(user, 'Sessions')
    await user.keyboard('{ }{ArrowDown}{ }')
    expect(tableRows().slice(0, 3)).toEqual(['Add to cart', 'Sessions', 'Checkout started'])
    expect(savedRows().rows.slice(0, 3)).toEqual(['add_to_cart', 'sessions', 'checkout_started'])
    expect(labelsOf(list(dialog(), 'Not pinned')).slice(0, 3)).toEqual([
      'Add to cart',
      'Sessions',
      'Checkout started',
    ])
  })

  it('keyboard drag reorders a column and saves per test', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await openAndFocus(user, 'Control')
    await user.keyboard('{ }{ArrowDown}{ }')
    expect(tableHeaders()).toEqual(['Metric', 'V2-FAQ', 'Control'])
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBe('{"columns":["V2-FAQ","Control"]}')
  })

  it('last pinned row cannot be dragged into Not pinned', async () => {
    const user = userEvent.setup()
    localStorage.setItem(ROWS_KEY, '{"rows":[],"pinned":["purchases"]}')
    render(<Dashboard rows={loadSampleRows()} />)
    await openAndFocus(user, 'Purchases')
    await user.keyboard('{ }{ArrowDown}{ArrowDown}{ }')
    expect(labelsOf(list(dialog(), 'Pinned'))).toEqual(['Purchases'])
    expect(labelsOf(list(dialog(), 'Not pinned'))).not.toContain('Purchases')
    expect(tableRows()[0]).toBe('Purchases')
    expect(savedRows().pinned).toEqual(['purchases'])
  })

  it('Escape during a keyboard drag cancels, dialog stays; second Escape closes', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const h = await openAndFocus(user, 'Sessions')
    // the focus tooltip is the top layer: the first Escape only dismisses it
    await screen.findByRole('tooltip')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await user.keyboard('{ }{ArrowDown}')
    expect(h).toHaveFocus()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(tableRows()).toEqual([
      'Sessions',
      'Add to cart',
      'Checkout started',
      'Purchases',
      'Revenue',
      'Conversion rate',
      'AOV',
      'Revenue per visitor',
      'Upsell take rate',
      'Subscription rate',
      'First rebill refund rate',
    ])
    expect(localStorage.getItem(ROWS_KEY)).toBeNull()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Escape guard with no tooltip layer: cancel keeps the dialog, guard released after a drop', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await openAndFocus(user, 'Control')
    await screen.findByRole('tooltip')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.keyboard('{ }{ArrowDown}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()

    await user.keyboard('{ }{ArrowDown}{ }')
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBe('{"columns":["V2-FAQ","Control"]}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('a drag left active when the dialog closes does not reorder or save later', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await openAndFocus(user, 'Control')
    // the focus tooltip is the top layer: the first Escape only dismisses it
    await screen.findByRole('tooltip')
    await user.keyboard('{Escape}')
    await user.keyboard('{ }{ArrowDown}')
    await user.click(within(dialog()).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // dnd-kit keeps its document key listener; the late drop must be ignored
    await user.keyboard('{Tab}{ }')
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])
    await user.keyboard('{ArrowDown}{ }')
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()
    expect(tableHeaders()).toEqual(['Metric', 'Control', 'V2-FAQ'])
  })

  it('pinning the first row and unpinning it adds and removes the Pinned group without errors', async () => {
    const user = userEvent.setup()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    const box = dialog()
    expect(within(box).queryByRole('group', { name: 'Pinned' })).not.toBeInTheDocument()

    await user.click(within(box).getByRole('button', { name: 'Pin Sessions' }))
    expect(within(box).getByRole('group', { name: 'Pinned' })).toBeInTheDocument()
    expect(handle('Sessions')).toBeInTheDocument()
    expect(handle('Add to cart')).toBeInTheDocument()

    await user.click(within(box).getByRole('button', { name: 'Pin Sessions' }))
    expect(within(box).queryByRole('group', { name: 'Pinned' })).not.toBeInTheDocument()
    expect(handle('Sessions')).toBeInTheDocument()
    expect(errors).not.toHaveBeenCalled()
  })

  it('lone pinned row in a multi-metric test keeps Drag <label>', async () => {
    const user = userEvent.setup()
    localStorage.setItem(ROWS_KEY, '{"rows":[],"pinned":["purchases"]}')
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    const box = dialog()
    expect(
      within(list(box, 'Pinned')).getByRole('button', { name: 'Drag Purchases' }),
    ).toBeVisible()
  })

  it('handles named Drag <label> with the tooltip text; none for single variant or metric', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    const box = dialog()
    expect(within(box).getAllByRole('button', { name: /^Drag / })).toHaveLength(2 + 11)
    const h = handle('V2-FAQ')
    act(() => h.focus())
    const tip = await screen.findByRole('tooltip')
    expect(tip).toHaveTextContent('Drag to reorder.')
    expect(h).toHaveAttribute('aria-describedby', expect.stringContaining(tip.id))
    act(() => h.blur())
    cleanup()

    render(<Dashboard rows={[makeRow('Control', 'sessions', 100, 'integer')]} />)
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    expect(within(dialog()).queryByRole('button', { name: /^Drag / })).toBeNull()
    cleanup()

    render(
      <Dashboard
        rows={[
          makeRow('V1', 'sessions', 100, 'integer'),
          makeRow('V2', 'sessions', 200, 'integer'),
        ]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    expect(handle('V1')).toBeInTheDocument()
    expect(within(dialog()).queryByRole('button', { name: 'Drag Sessions' })).toBeNull()
  })

  it('announcements are English and use labels', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await openAndFocus(user, 'Add to cart')
    await screen.findByRole('tooltip')
    await user.keyboard('{Escape}')

    await user.keyboard('{ }')
    // dnd-kit announces the over-position right after pick-up, replacing the pick-up text
    expect(status()).toHaveTextContent('Add to cart is over position 2 of 11.')
    await user.keyboard('{ArrowDown}')
    expect(status()).toHaveTextContent('Add to cart is over position 3 of 11.')
    await user.keyboard('{ }')
    expect(status()).toHaveTextContent('Add to cart was dropped at position 3 of 11.')

    act(() => handle('Add to cart').focus())
    await user.keyboard('{ }{ArrowDown}{Escape}')
    expect(status()).toHaveTextContent('Moving Add to cart was cancelled. Position 3 of 11.')
    expect(dialog()).toHaveTextContent('To pick up an item')
    const desc = handle('Add to cart').getAttribute('aria-describedby') as string
    expect(document.getElementById(desc)).toHaveTextContent(
      'To pick up an item, press Space or Enter. Use the up and down arrow keys to move it within its list. Press Space or Enter to drop it, or Escape to cancel.',
    )
  })

  // Closing the dialog mid-drag must not leave a dnd-kit drag alive on document.
  async function dragThenClose(user: ReturnType<typeof userEvent.setup>) {
    await openAndFocus(user, 'Control')
    await screen.findByRole('tooltip')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).toBeNull()
    await user.keyboard('{ }{ArrowDown}')
    await user.click(within(dialog()).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  }

  it('Escape cancels a new drag and keeps the dialog open after closing mid-drag earlier', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const before = tableHeaders()
    await dragThenClose(user)
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    await user.click(handle('Control'))
    await user.keyboard('{ }{ArrowDown}')
    expect(status()).toHaveTextContent('Control is over position 2 of 2.')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(status()).toHaveTextContent('Moving Control was cancelled.')
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()
    expect(tableHeaders()).toEqual(before)
  })

  it('a stale drag does not save anything after the dialog was closed mid-drag', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    const before = tableHeaders()
    await dragThenClose(user)
    await user.keyboard('{Tab}{ }{ArrowDown}{Enter}')
    expect(localStorage.getItem(T1_COLUMNS_KEY)).toBeNull()
    expect(tableHeaders()).toEqual(before)
  })

  it('one Enter on the focused Edit layout opens the dialog after closing mid-drag', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await dragThenClose(user)
    expect(screen.getByRole('button', { name: 'Edit layout' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('a plain click on a drag handle does not start a drag', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={loadSampleRows()} />)
    await user.click(screen.getByRole('button', { name: 'Edit layout' }))
    const h = handle('Control')
    fireEvent.pointerDown(h, { button: 0, clientX: 5, clientY: 5, pointerId: 1, isPrimary: true })
    fireEvent.pointerUp(h, { button: 0, clientX: 5, clientY: 5, pointerId: 1, isPrimary: true })
    // dnd-kit announces pick-up and drop in its live regions; a click must announce nothing
    const spoken = screen.getAllByRole('status', { hidden: true }).map((el) => el.textContent)
    expect(spoken.every((text) => text === '')).toBe(true)
  })
})

describe('Dashboard markets present in every variant', () => {
  function mk(variant: string, market: string, metric: string, value: number, format: ValueFormat) {
    return { ...makeRow(variant, metric, value, format), market_group: market }
  }
  const arm = (variant: string, market: string, s: number, p: number, r: number) => [
    mk(variant, market, 'sessions', s, 'integer'),
    mk(variant, market, 'purchases', p, 'integer'),
    mk(variant, market, 'revenue', r, 'currency_usd'),
  ]
  // Control has US and GB, B only US: the old all-markets comparison made B a false Winner.
  const partial = [
    ...arm('Control', 'US', 1000, 50, 2500),
    ...arm('Control', 'GB', 1000, 10, 500),
    ...arm('B', 'US', 1000, 52, 2600),
  ]
  const note = () => document.querySelector('p.market-note')

  it('compares on US only, lists GB as excluded and shows no Winner', () => {
    render(<Dashboard rows={partial} />)
    expect(note()).toHaveTextContent(
      'Compared on markets present in every variant: US. Excluded: GB (missing for B).',
    )
    expect(cellsOf('Conversion rate')[variantIndex('Control')]).toHaveTextContent('5.00%')
    expect(cellsOf('Conversion rate')[variantIndex('B')]).toHaveTextContent('5.20%')
    expect(cellsOf('Sessions')[variantIndex('Control')]).toHaveTextContent('1,000')
    expect(screen.getByText(/Not yet significant, no winner/)).toBeInTheDocument()
    expect(screen.queryByText(/Winner/)).not.toBeInTheDocument()
  })

  it('joins several exclusions with a comma and several missing variants', () => {
    const rows = [
      ...arm('Control', 'US', 1000, 50, 2500),
      ...arm('V1', 'US', 1000, 50, 2500),
      ...arm('V2', 'US', 1000, 50, 2500),
      ...arm('Control', 'AU', 100, 5, 250),
      ...arm('V1', 'AU', 100, 5, 250),
      ...arm('Control', 'DE', 100, 5, 250),
    ]
    render(<Dashboard rows={rows} />)
    expect(note()).toHaveTextContent(
      'Compared on markets present in every variant: US. Excluded: AU (missing for V2), DE (missing for V1, V2).',
    )
  })

  it('shows the empty-intersection message and no table or conclusion', () => {
    const rows = [...arm('Control', 'US', 1000, 50, 2500), ...arm('B', 'GB', 1000, 52, 2600)]
    render(<Dashboard rows={rows} />)
    expect(
      screen.getByText('No market is present in every variant, so there is nothing to compare.'),
    ).toBeInTheDocument()
    expect(note()).toBeNull()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Conclusion' })).not.toBeInTheDocument()
  })

  it('a deselected market is not reported as excluded', async () => {
    const user = userEvent.setup()
    render(<Dashboard rows={partial} />)
    await user.click(screen.getByRole('button', { name: 'GB' }))
    expect(note()).toBeNull()
    expect(cellsOf('Conversion rate')[variantIndex('B')]).toHaveTextContent('5.20%')
  })

  it('the sample data shows no note and the numbers are unchanged', () => {
    render(<Dashboard rows={loadSampleRows()} />)
    expect(note()).toBeNull()
    expect(sessionsCell('V2-FAQ')).toHaveTextContent('33,200')
    expect(cellsOf('Conversion rate')[variantIndex('Control')]).toHaveTextContent('3.86%')
    expect(screen.getByText(/Winner: V2-FAQ/)).toBeInTheDocument()
  })

  it('a derived metric uses only markets that have both parts', () => {
    const rows = [
      mk('Control', 'AU', 'sessions', 1000, 'integer'),
      mk('Control', 'US', 'sessions', 1000, 'integer'),
      mk('Control', 'US', 'purchases', 50, 'integer'),
      mk('B', 'AU', 'sessions', 1000, 'integer'),
      mk('B', 'US', 'sessions', 1000, 'integer'),
      mk('B', 'US', 'purchases', 60, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    expect(cellsOf('Conversion rate')[variantIndex('Control')]).toHaveTextContent('5.00%')
    expect(cellsOf('Conversion rate')[variantIndex('B')]).toHaveTextContent('6.00%')
  })

  it('a file with only conversion_rate rows shows weighted values, not a dash', () => {
    const rows = [
      mk('Control', 'US', 'conversion_rate', 0.04, 'rate'),
      mk('Control', 'GB', 'conversion_rate', 0.1, 'rate'),
      mk('Control', 'US', 'purchases', 30, 'integer'),
      mk('Control', 'GB', 'purchases', 10, 'integer'),
      mk('B', 'US', 'conversion_rate', 0.05, 'rate'),
      mk('B', 'GB', 'conversion_rate', 0.1, 'rate'),
      mk('B', 'US', 'purchases', 30, 'integer'),
      mk('B', 'GB', 'purchases', 10, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    // (0.04 * 30 + 0.10 * 10) / 40 = 5.5%; B: (0.05 * 30 + 0.10 * 10) / 40 = 6.25%
    expect(cellsOf('Conversion rate')[variantIndex('Control')]).toHaveTextContent('5.50%')
    expect(cellsOf('Conversion rate')[variantIndex('B')]).toHaveTextContent('6.25%')
  })

  it('derived rows of a file with only sessions, purchases and revenue use rate and dollar formats', () => {
    // Control US 1000 sessions, 50 purchases, $3000: 5.00%, $60.00, $3.00. B 1000, 60, $4200: 6.00%, $70.00, $4.20
    const rows = [...arm('Control', 'US', 1000, 50, 3000), ...arm('B', 'US', 1000, 60, 4200)]
    render(<Dashboard rows={rows} />)
    expect(cellsOf('Conversion rate')[variantIndex('Control')]).toHaveTextContent('5.00%')
    const conv = cellsOf('Conversion rate')[variantIndex('B')]
    expect(conv).toHaveTextContent('6.00%')
    expect(conv.querySelector('.delta__text')).toHaveTextContent('+1.0 pp (+20.0%)')
    expect(cellsOf('AOV')[variantIndex('Control')]).toHaveTextContent('$60.00')
    expect(cellsOf('AOV')[variantIndex('B')]).toHaveTextContent('$70.00')
    expect(cellsOf('Revenue per visitor')[variantIndex('Control')]).toHaveTextContent('$3.00')
    expect(cellsOf('Revenue per visitor')[variantIndex('B')]).toHaveTextContent('$4.20')
  })
})

describe('Dashboard paired totals and no-change display', () => {
  function mk(variant: string, metric: string, value: number, format: ValueFormat, market = 'US') {
    return { ...makeRow(variant, metric, value, format), market_group: market }
  }
  const arm = (variant: string, market: string, s: number, p: number, r: number) => [
    mk(variant, 'sessions', s, 'integer', market),
    mk(variant, 'purchases', p, 'integer', market),
    mk(variant, 'revenue', r, 'currency_usd', market),
  ]

  it('table and banner agree when Control GB has sessions only', () => {
    const rows = [
      ...arm('Control', 'US', 1000, 50, 2500),
      mk('Control', 'sessions', 1000, 'integer', 'GB'),
      ...arm('B', 'US', 1000, 52, 2600),
      ...arm('B', 'GB', 1000, 40, 2000),
    ]
    render(<Dashboard rows={rows} />)
    expect(cellsOf('Conversion rate')[variantIndex('Control')]).toHaveTextContent('5.00%')
    const conv = cellsOf('Conversion rate')[variantIndex('B')]
    expect(conv).toHaveTextContent('4.60%')
    expect(conv.querySelector('.delta__text')).toHaveTextContent('-0.4 pp (-8.0%)')
    expect(cellsOf('Revenue per visitor')[variantIndex('Control')]).toHaveTextContent('$2.50')
    expect(cellsOf('Revenue per visitor')[variantIndex('B')]).toHaveTextContent('$2.30')
    expect(
      screen.getByText(/B: -8\.0% revenue per visitor; conversion -8\.0%\. Not yet significant/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Winner/)).not.toBeInTheDocument()
  })

  it('a change that displays as 0.0% shows No change without arrow, a real +0.1% keeps its arrow', () => {
    const rows = [
      mk('Control', 'sessions', 10000, 'integer'),
      mk('B', 'sessions', 10004, 'integer'),
      mk('Control', 'purchases', 10000, 'integer'),
      mk('B', 'purchases', 10010, 'integer'),
    ]
    render(<Dashboard rows={rows} />)
    const flat = cellsOf('Sessions')[variantIndex('B')]
    expect(flat.querySelector('.delta__label')).toHaveTextContent('No change')
    expect(flat.querySelector('.delta__arrow')).toBeNull()
    expect(flat.querySelector('.delta--neutral')).not.toBeNull()
    expect(flat.querySelector('.delta__text')).toHaveTextContent('0.0%')
    const real = cellsOf('Purchases')[variantIndex('B')]
    expect(real.querySelector('.delta__arrow')).toHaveTextContent('▲')
    expect(real.querySelector('.delta__label')).toHaveTextContent('Better')
    expect(real.querySelector('.delta__text')).toHaveTextContent('+0.1%')
  })
})

describe('Dashboard unknown value_format', () => {
  it('shows a summed number metric with a thousands separator, no $ or %, and a neutral delta', () => {
    const sec = (variant: string, market: string, value: number) => ({
      ...makeRow(variant, 'avg_session_seconds', value, 'number'),
      market_group: market,
    })
    const rows = [
      sec('Control', 'US', 1234.5),
      sec('Control', 'GB', 2000),
      sec('B', 'US', 1500),
      sec('B', 'GB', 2500),
    ]
    render(<Dashboard rows={rows} />)
    const control = cellsOf('Avg session seconds')[variantIndex('Control')]
    expect(control.querySelector('.metric-table__value')).toHaveTextContent(/^3,234\.5$/)
    const b = cellsOf('Avg session seconds')[variantIndex('B')]
    expect(b.querySelector('.metric-table__value')).toHaveTextContent(/^4,000$/)
    // (4000 - 3234.5) / 3234.5 = +23.7%
    expect(b.querySelector('.delta__text')).toHaveTextContent('+23.7%')
    expect(b.querySelector('.delta__label')).toHaveTextContent('Up')
    expect(b.querySelector('.delta--neutral')).not.toBeNull()
    expect(b.textContent).not.toMatch(/[$]|pp/)
  })
})
