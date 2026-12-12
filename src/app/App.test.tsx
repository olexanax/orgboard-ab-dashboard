import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'

// fetch crosses the network boundary, so it is the only thing stubbed.
function stubFetch(response: { ok: boolean; status: number; text?: string }) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok: response.ok,
        status: response.status,
        text: () => Promise.resolve(response.text ?? ''),
      }),
    ),
  )
}

const CSV = [
  'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format',
  'EXAMPLE,T1,Test one,Control,US,2026-01-01,2026-01-31,sessions,1000,integer',
  'EXAMPLE,T1,Test one,Variant A,US,2026-01-01,2026-01-31,sessions,1100,integer',
].join('\n')

describe('App', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows Loading data... then error instead of table on 404', async () => {
    stubFetch({ ok: false, status: 404 })
    render(<App />)

    expect(screen.getByText('Loading data...')).toBeInTheDocument()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load the data file (404).')
    expect(screen.queryByText('Loading data...')).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  })

  it('replaces Loading data... with the dashboard once the CSV loads', async () => {
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)

    expect(screen.getByText('Loading data...')).toBeInTheDocument()

    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByText('Loading data...')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // File.text() is replaced by a deferred promise so the "Reading file..." state can be held.
  function deferredFile(name: string, content: string) {
    let resolve!: (text: string) => void
    const pending = new Promise<string>((r) => {
      resolve = r
    })
    const file = new File([content], name, { type: 'text/csv' })
    Object.defineProperty(file, 'text', { value: () => pending })
    return { file, resolve: () => resolve(content) }
  }

  const HEADER =
    'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format'
  const UPLOAD_CSV = [
    HEADER,
    'EXAMPLE,T9,Test nine,Control,US,2026-02-01,2026-02-28,bounce_rate,0.4,rate',
    'EXAMPLE,T9,Test nine,Variant A,US,2026-02-01,2026-02-28,bounce_rate,0.5,rate',
  ].join('\n')

  it('uploads via the button, rejects an invalid file, returns to the sample', async () => {
    const user = userEvent.setup({ applyAccept: false })
    // The second fetch (after Remove) is held so the "Loading data..." state can be observed.
    let finishReload!: () => void
    const reload = new Promise<void>((r) => {
      finishReload = r
    })
    const response = { ok: true, status: 200, text: () => Promise.resolve(CSV) }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(response).mockImplementationOnce(() => reload.then(() => response)),
    )
    render(<App />)

    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'example data' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    const upload = deferredFile('<b>x</b>.csv', UPLOAD_CSV)
    await user.upload(screen.getByLabelText('Upload CSV'), upload.file)

    expect(screen.getByText('Reading file...')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    upload.resolve()
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'T1' })).not.toBeInTheDocument()
    expect(screen.queryByText('Reading file...')).not.toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Bounce rate' })).toHaveTextContent('Bounce rate')
    expect(screen.getByText('<b>x</b>.csv')).toBeInTheDocument()
    expect(document.querySelector('b')).toBeNull()
    expect(screen.queryByText(/Until you upload your own file/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'example data' })).not.toBeInTheDocument()
    const remove = screen.getByRole('button', {
      name: 'Remove uploaded file and return to sample data',
    })
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)

    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File(['hello'], 'data.txt', { type: 'text/plain' }),
    )
    const alerts = await screen.findAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent('Please choose a .csv file.')
    expect(screen.getByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.getByText('<b>x</b>.csv')).toBeInTheDocument()

    await user.click(remove)
    expect(screen.getByText('Loading data...')).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByText(/Until you upload your own file/)).not.toBeInTheDocument()
    finishReload()
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'example data' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('<b>x</b>.csv')).not.toBeInTheDocument()
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
  })

  describe('sample data hint', () => {
    const HINT_EXAMPLE = 'Until you upload your own file, the dashboard shows example data.'
    const HINT_BUNDLED =
      'Until you upload your own file, the dashboard shows the bundled sample data.'
    const hint = () => document.querySelector('p.sample-hint')

    it('links the words example data to the source file for EXAMPLE samples', async () => {
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })

      expect(hint()).toHaveTextContent(HINT_EXAMPLE)
      expect(hint()?.textContent).toBe(HINT_EXAMPLE)
      const link = screen.getByRole('link', { name: 'example data' })
      expect(hint()).toContainElement(link)
      expect(link).toHaveAttribute(
        'href',
        'https://drive.google.com/file/d/1UdHrMXWLSRPs6YE9f7pdg8ISymGvMR9u/view',
      )
      expect(link).toHaveAttribute('target', '_blank')
      expect((link.getAttribute('rel') ?? '').split(/\s+/)).toEqual(
        expect.arrayContaining(['noopener', 'noreferrer']),
      )
      expect(link).not.toHaveAttribute('tabindex')
      expect(screen.queryByText('EXAMPLE DATA')).not.toBeInTheDocument()

      act(() => link.focus())
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'Open the source file in a new tab.',
      )
    })

    it('shows the bundled wording without a link when the sample is not labelled EXAMPLE', async () => {
      stubFetch({ ok: true, status: 200, text: CSV.replaceAll('EXAMPLE', 'REAL') })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })

      expect(hint()?.textContent).toBe(HINT_BUNDLED)
      expect(within(hint() as HTMLElement).queryByRole('link')).not.toBeInTheDocument()
    })

    it('is hidden while the sample loads and while a file is uploaded', async () => {
      const user = userEvent.setup({ applyAccept: false })
      let finish!: () => void
      const loaded = new Promise<void>((r) => {
        finish = r
      })
      vi.stubGlobal(
        'fetch',
        vi.fn(() =>
          loaded.then(() => ({ ok: true, status: 200, text: () => Promise.resolve(CSV) })),
        ),
      )
      render(<App />)
      expect(screen.getByText('Loading data...')).toBeInTheDocument()
      expect(hint()).toBeNull()

      finish()
      await screen.findByRole('tab', { name: 'T1' })
      expect(hint()?.textContent).toBe(HINT_EXAMPLE)

      await user.upload(
        screen.getByLabelText('Upload CSV'),
        new File([UPLOAD_CSV], 'mine.csv', { type: 'text/csv' }),
      )
      await screen.findByRole('tab', { name: 'T9' })
      expect(hint()).toBeNull()
      expect(screen.queryByText(/Until you upload/)).not.toBeInTheDocument()
    })
  })

  describe('rejected upload message', () => {
    const NO_METRIC_CSV =
      HEADER.replace(',metric', '') + '\nEXAMPLE,T9,Test nine,Control,US,a,b,0.4,rate'

    async function renderWithUpload() {
      const user = userEvent.setup({ applyAccept: false })
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      await user.upload(
        screen.getByLabelText('Upload CSV'),
        new File([UPLOAD_CSV], 'mine.csv', { type: 'text/csv' }),
      )
      await screen.findByRole('tab', { name: 'T9' })
      return user
    }

    it('a rejected upload names the file and keeps data and chip', async () => {
      const user = await renderWithUpload()
      await user.upload(
        screen.getByLabelText('Upload CSV'),
        new File(['hello'], 'x.txt', { type: 'text/plain' }),
      )
      const alert = await screen.findByRole('alert')
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      expect(alert.querySelector('.alert__text')).toHaveTextContent(
        /^x\.txt was not loaded: Please choose a \.csv file\.$/,
      )
      expect(screen.getByRole('tab', { name: 'T9' })).toBeInTheDocument()
      expect(screen.getByText('mine.csv')).toBeInTheDocument()
    })

    it.each([
      ['a.txt', 'text/plain', 'hello', 'Please choose a .csv file.'],
      ['empty.csv', 'text/csv', '', 'The data file is empty.'],
      ['nometric.csv', 'text/csv', NO_METRIC_CSV, 'Missing required column(s): metric.'],
    ])('keeps the reason text for %s', async (name, type, content, reason) => {
      const user = userEvent.setup({ applyAccept: false })
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      await user.upload(screen.getByLabelText('Upload CSV'), new File([content], name, { type }))
      const alert = await screen.findByRole('alert')
      expect(alert.querySelector('.alert__text')?.textContent).toBe(
        `${name} was not loaded: ${reason}`,
      )
    })

    it('keeps the size reason for a file over 50 MB', async () => {
      const user = userEvent.setup({ applyAccept: false })
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      const big = new File(['x'], 'big.csv', { type: 'text/csv' })
      Object.defineProperty(big, 'size', { value: 50 * 1024 * 1024 + 1 })
      await user.upload(screen.getByLabelText('Upload CSV'), big)
      const alert = await screen.findByRole('alert')
      expect(alert.querySelector('.alert__text')?.textContent).toBe(
        'big.csv was not loaded: The file is too large (maximum 50 MB).',
      )
    })

    it('two files dropped keep the single-file text without a file name', async () => {
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      const zone = screen.getByText('Upload CSV').closest('.drop-zone')
      if (!(zone instanceof HTMLElement)) throw new Error('drop zone not found')
      const csv = (name: string) => new File([UPLOAD_CSV], name, { type: 'text/csv' })
      fireEvent.drop(zone, { dataTransfer: { files: [csv('a.csv'), csv('b.csv')] } })
      const alert = await screen.findByRole('alert')
      expect(alert.querySelector('.alert__text')?.textContent).toBe(
        'Please drop a single CSV file.',
      )
    })

    it('Dismiss message hides the alert and focuses Upload CSV', async () => {
      const user = userEvent.setup({ applyAccept: false })
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      await user.upload(
        screen.getByLabelText('Upload CSV'),
        new File(['hello'], 'x.txt', { type: 'text/plain' }),
      )
      await screen.findByRole('alert')
      await user.click(screen.getByRole('button', { name: 'Dismiss message' }))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Upload CSV')).toHaveFocus()
    })

    it('removing the file focuses Upload CSV', async () => {
      const user = await renderWithUpload()
      await user.click(
        screen.getByRole('button', { name: 'Remove uploaded file and return to sample data' }),
      )
      expect(screen.getByLabelText('Upload CSV')).toHaveFocus()
      expect(document.body).not.toHaveFocus()
    })

    it('a new rejection replaces the alert', async () => {
      const user = userEvent.setup({ applyAccept: false })
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      const input = screen.getByLabelText('Upload CSV')
      await user.upload(input, new File(['hello'], 'one.txt', { type: 'text/plain' }))
      await screen.findByText(/one\.txt was not loaded/)
      await user.upload(input, new File(['hello'], 'two.txt', { type: 'text/plain' }))
      await screen.findByText(/two\.txt was not loaded/)
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      expect(screen.queryByText(/one\.txt/)).not.toBeInTheDocument()
    })

    it('a valid upload clears the alert', async () => {
      const user = userEvent.setup({ applyAccept: false })
      stubFetch({ ok: true, status: 200, text: CSV })
      render(<App />)
      await screen.findByRole('tab', { name: 'T1' })
      const input = screen.getByLabelText('Upload CSV')
      await user.upload(input, new File(['hello'], 'one.txt', { type: 'text/plain' }))
      await screen.findByRole('alert')
      await user.upload(input, new File([UPLOAD_CSV], 'ok.csv', { type: 'text/csv' }))
      await screen.findByRole('tab', { name: 'T9' })
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('drop zone: drag-over text, two files rejected, valid drop after failed sample load', async () => {
    stubFetch({ ok: false, status: 404 })
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the data file (404).')
    const zone = screen.getByText('Upload CSV').closest('.drop-zone')
    if (!(zone instanceof HTMLElement)) throw new Error('drop zone not found')

    fireEvent.dragEnter(zone)
    expect(screen.getByText('Drop to upload')).toBeInTheDocument()
    // fireEvent returns false when the handler called preventDefault (otherwise the browser would open the file).
    expect(fireEvent.dragOver(zone)).toBe(false)
    fireEvent.dragLeave(zone)
    expect(screen.queryByText('Drop to upload')).not.toBeInTheDocument()

    const csv = (name: string) => new File([UPLOAD_CSV], name, { type: 'text/csv' })
    fireEvent.drop(zone, { dataTransfer: { files: [csv('a.csv'), csv('b.csv')] } })
    await vi.waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Please drop a single CSV file.'),
    )
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()

    expect(fireEvent.drop(zone, { dataTransfer: { files: [csv('good.csv')] } })).toBe(false)
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps an upload when a slower sample load finishes afterwards', async () => {
    const user = userEvent.setup({ applyAccept: false })
    let finishFetch!: () => void
    const gate = new Promise<void>((r) => {
      finishFetch = r
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(() => gate.then(() => ({ ok: true, status: 200, text: () => Promise.resolve(CSV) }))),
    )
    render(<App />)

    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File([UPLOAD_CSV], 'up.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()

    finishFetch()
    await gate
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'T1' })).not.toBeInTheDocument()
    expect(screen.getByText('up.csv')).toBeInTheDocument()
  })

  const sessionsCsv = (...rows: [string, string, string][]) =>
    [
      HEADER,
      ...rows.flatMap(([test, market, value]) => [
        `EXAMPLE,${test},Name ${test},Control,${market},2026-01-01,2026-01-31,sessions,${value},integer`,
        `EXAMPLE,${test},Name ${test},Variant A,${market},2026-01-01,2026-01-31,sessions,${value},integer`,
      ]),
    ].join('\n')

  it('after an upload, selects the first test with every market selected again', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const sample = sessionsCsv(['T1', 'US', '100'], ['T1', 'GB', '100'], ['T2', 'US', '100'])
    stubFetch({ ok: true, status: 200, text: sample })
    render(<App />)
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'T2' }))
    await user.click(screen.getByRole('button', { name: 'US' }))
    expect(screen.getByRole('tab', { name: 'T2' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'US' })).toHaveAttribute('aria-pressed', 'false')

    const upload = sessionsCsv(['T1', 'US', '200'], ['T2', 'US', '200'])
    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File([upload], 'again.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByText('again.csv')).toBeInTheDocument()

    expect(screen.getByRole('tab', { name: 'T1' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'T2' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('button', { name: 'US' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.queryByText('Select at least one market.')).not.toBeInTheDocument()
  })

  // fetch is held open so the sample load stays pending while uploads are tried.
  function deferredFetch() {
    let finish!: () => void
    const gate = new Promise<void>((r) => {
      finish = r
    })
    const respond = () =>
      gate.then(() => ({ ok: true, status: 200, text: () => Promise.resolve(CSV) }))
    return { finish, respond }
  }

  it('an invalid upload during the first load keeps Loading data... and the sample still arrives', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const held = deferredFetch()
    vi.stubGlobal('fetch', vi.fn(held.respond))
    render(<App />)

    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File(['hello'], 'data.txt', { type: 'text/plain' }),
    )
    const alerts = await screen.findAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent('Please choose a .csv file.')
    expect(screen.getByText('Loading data...')).toBeInTheDocument()

    held.finish()
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByText('Loading data...')).not.toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose a .csv file.')
  })

  it('an invalid upload right after Remove keeps Loading data... and the new sample still arrives', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const held = deferredFetch()
    const first = { ok: true, status: 200, text: () => Promise.resolve(CSV) }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(first).mockImplementationOnce(held.respond),
    )
    render(<App />)
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()

    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File([UPLOAD_CSV], 'up.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Remove uploaded file and return to sample data' }),
    )
    expect(screen.getByText('Loading data...')).toBeInTheDocument()

    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File(['hello'], 'data.txt', { type: 'text/plain' }),
    )
    expect(await screen.findAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose a .csv file.')
    expect(screen.getByText('Loading data...')).toBeInTheDocument()

    held.finish()
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByText('Loading data...')).not.toBeInTheDocument()
  })

  it('keeps the newer upload when an older read finishes afterwards', async () => {
    const user = userEvent.setup({ applyAccept: false })
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()

    const older = deferredFile('old.csv', UPLOAD_CSV.replaceAll('T9', 'T8'))
    await user.upload(screen.getByLabelText('Upload CSV'), older.file)
    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File([UPLOAD_CSV], 'new.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()

    older.resolve()
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'T8' })).not.toBeInTheDocument()
    expect(screen.getByText('new.csv')).toBeInTheDocument()
  })

  it('Upload CSV and remove-file tooltips on focus', async () => {
    const user = userEvent.setup()
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)
    await screen.findByRole('tab', { name: 'T1' })

    const input = screen.getByLabelText('Upload CSV')
    const label = input.closest('label') as HTMLElement
    expect(label).not.toHaveAttribute('tabindex')
    act(() => input.focus())
    const uploadTip = await screen.findByRole('tooltip')
    expect(uploadTip).toHaveTextContent(
      'Choose a CSV file with A/B test results to analyse instead of the example data.',
    )
    expect(label).toHaveAttribute('aria-describedby', uploadTip.id)
    expect(screen.getByLabelText('Upload CSV')).toBe(input)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.upload(input, new File([CSV], 'mine.csv', { type: 'text/csv' }))
    await screen.findByText('mine.csv')
    const remove = screen.getByRole('button', {
      name: 'Remove uploaded file and return to sample data',
    })
    expect(remove).not.toHaveAttribute('tabindex')
    act(() => remove.focus())
    const removeTip = await screen.findByRole('tooltip')
    expect(removeTip).toHaveTextContent('Remove the uploaded file and go back to the example data.')
    expect(remove).toHaveAttribute('aria-describedby', removeTip.id)
    act(() => remove.blur())
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('dialog closes when a file is dropped or removed while open', async () => {
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)
    await screen.findByRole('tab', { name: 'T1' })

    // fireEvent, not userEvent: the open modal sets pointer-events: none on the body.
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    const zone = screen.getByText('Upload CSV', { exact: false }).closest('.drop-zone')
    if (!(zone instanceof HTMLElement)) throw new Error('drop zone not found')
    const file = new File([UPLOAD_CSV], 'dropped.csv', { type: 'text/csv' })
    fireEvent.drop(zone, { dataTransfer: { files: [file] } })
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Remove uploaded file and return to sample data',
        hidden: true,
      }),
    )
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('App theme', () => {
  const KEY = 'ab-dashboard:v1:theme'
  const TO_DARK = 'Switch to dark theme'
  const TO_LIGHT = 'Switch to light theme'
  const root = document.documentElement

  // matchMedia is a browser API jsdom lacks, so it is stubbed to control the system preference.
  function stubMedia(dark: boolean) {
    const listeners = new Set<() => void>()
    const mql = {
      matches: dark,
      addEventListener: vi.fn((_type: string, fn: () => void) => listeners.add(fn)),
      removeEventListener: vi.fn((_type: string, fn: () => void) => listeners.delete(fn)),
    }
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => mql),
    )
    return {
      mql,
      listeners,
      setDark(next: boolean) {
        mql.matches = next
        act(() => listeners.forEach((fn) => fn()))
      },
    }
  }

  async function renderApp() {
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)
    await screen.findByRole('tab', { name: 'T1' })
  }

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    root.removeAttribute('data-theme')
    root.style.colorScheme = ''
  })

  it('names the toggle for the current theme, shows its tooltip on focus and switches on click', async () => {
    stubMedia(false)
    await renderApp()

    const toggle = screen.getByRole('button', { name: TO_DARK })
    expect(root.dataset.theme).toBe('light')
    const icon = toggle.querySelector('svg')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(icon).toHaveAttribute('focusable', 'false')
    expect(toggle.querySelector('title')).toBeNull()
    expect(toggle.textContent).toBe('')
    act(() => toggle.focus())
    expect(await screen.findByRole('tooltip')).toHaveTextContent(TO_DARK)

    fireEvent.click(toggle)
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.colorScheme).toBe('dark')
    expect(screen.getByRole('button', { name: TO_LIGHT })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: TO_DARK })).not.toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toBe('{"theme":"dark"}')

    fireEvent.click(screen.getByRole('button', { name: TO_LIGHT }))
    expect(root.dataset.theme).toBe('light')
    expect(root.style.colorScheme).toBe('light')
    expect(localStorage.getItem(KEY)).toBe('{"theme":"light"}')
  })

  it('defaults to the system preference when nothing is saved', async () => {
    stubMedia(true)
    await renderApp()

    expect(root.dataset.theme).toBe('dark')
    expect(root.style.colorScheme).toBe('dark')
    expect(screen.getByRole('button', { name: TO_LIGHT })).toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('lets a saved choice override the system preference', async () => {
    stubMedia(true)
    localStorage.setItem(KEY, '{"theme":"light"}')
    await renderApp()

    expect(root.dataset.theme).toBe('light')
    expect(screen.getByRole('button', { name: TO_DARK })).toBeInTheDocument()
  })

  it('follows system changes while nothing is saved but not after a choice is saved', async () => {
    const media = stubMedia(false)
    await renderApp()
    expect(root.dataset.theme).toBe('light')

    media.setDark(true)
    expect(root.dataset.theme).toBe('dark')
    expect(screen.getByRole('button', { name: TO_LIGHT })).toBeInTheDocument()
    expect(localStorage.getItem(KEY)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: TO_LIGHT }))
    expect(root.dataset.theme).toBe('light')
    media.setDark(false)
    media.setDark(true)
    expect(root.dataset.theme).toBe('light')
    expect(screen.getByRole('button', { name: TO_DARK })).toBeInTheDocument()
  })

  it('ignores a garbage stored value and uses the system default', async () => {
    stubMedia(true)
    localStorage.setItem(KEY, '{"theme":"purple"}')
    await renderApp()
    expect(root.dataset.theme).toBe('dark')

    cleanup()
    localStorage.setItem(KEY, 'not json{')
    await renderApp()
    expect(root.dataset.theme).toBe('dark')
    expect(screen.getByRole('button', { name: TO_LIGHT })).toBeInTheDocument()
  })

  it('still toggles when localStorage throws', async () => {
    stubMedia(false)
    await renderApp()
    // Storage is a browser boundary, so its write is made to fail.
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    // A throw in the click handler surfaces as a window error event, so it is collected here.
    const errors: unknown[] = []
    const onError = (event: ErrorEvent) => {
      event.preventDefault()
      errors.push(event.error)
    }
    window.addEventListener('error', onError)
    fireEvent.click(screen.getByRole('button', { name: TO_DARK }))
    window.removeEventListener('error', onError)

    expect(errors).toEqual([])
    expect(root.dataset.theme).toBe('dark')
    expect(screen.getByRole('button', { name: TO_LIGHT })).toBeInTheDocument()
  })

  it('works without matchMedia and starts light', async () => {
    // This jsdom may ship its own matchMedia, so its absence is made explicit.
    vi.stubGlobal('matchMedia', undefined)
    expect(typeof window.matchMedia).toBe('undefined')
    await renderApp()

    expect(root.dataset.theme).toBe('light')
    expect(root.style.colorScheme).toBe('light')
    fireEvent.click(screen.getByRole('button', { name: TO_DARK }))
    expect(root.dataset.theme).toBe('dark')
  })

  it('removes the system listener on unmount', async () => {
    const media = stubMedia(false)
    await renderApp()
    expect(media.listeners.size).toBe(1)

    cleanup()
    expect(media.listeners.size).toBe(0)
  })

  it('shows the page heading OrgBoard A/B Dashboard', async () => {
    stubMedia(false)
    await renderApp()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('OrgBoard A/B Dashboard')
  })

  it('places the theme toggle in the header title row next to the h1, outside the tools row', async () => {
    stubMedia(false)
    await renderApp()
    const toggle = screen.getByRole('button', { name: TO_DARK })
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(toggle.closest('header')).not.toBeNull()
    expect(toggle.closest('.app-tools')).toBeNull()
    const row = toggle.closest('.app-title-row')
    expect(row).not.toBeNull()
    expect(row?.contains(h1)).toBe(true)
  })

  it('puts the theme on the html element so body-level portals inherit it', async () => {
    stubMedia(true)
    await renderApp()
    const toggle = screen.getByRole('button', { name: TO_LIGHT })
    act(() => toggle.focus())
    const tip = await screen.findByRole('tooltip')

    expect(root.dataset.theme).toBe('dark')
    expect(document.body.dataset.theme).toBeUndefined()
    expect(tip.closest('html')).toBe(root)
    expect(document.body).toContainElement(tip)
  })

  it('system switch while the Edit layout dialog is open updates data-theme and keeps the dialog open', async () => {
    const media = stubMedia(false)
    await renderApp()
    expect(root.dataset.theme).toBe('light')

    // fireEvent, not userEvent: the open modal sets pointer-events: none on the body.
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }))
    const dialog = screen.getByRole('dialog')
    const inner = dialog.querySelector<HTMLElement>('button')
    if (!inner) throw new Error('no button in dialog')
    act(() => inner.focus())
    expect(dialog).toContainElement(document.activeElement as HTMLElement)

    media.setDark(true)
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.colorScheme).toBe('dark')
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    expect(localStorage.getItem(KEY)).toBeNull()

    media.setDark(false)
    expect(root.dataset.theme).toBe('light')
    expect(screen.getByRole('dialog')).toBe(dialog)
  })
})

describe('About page route', () => {
  const root = document.documentElement
  const CV = 'https://drive.google.com/file/d/1lk6r4HzwmxASrRzsbobk74RUr8_Ibim-/view'
  const SITE = 'https://oleksandr-sylko.vercel.app/'

  function goTo(hash: string) {
    act(() => {
      window.location.hash = hash
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
  }

  async function renderAt(hash: string) {
    window.location.hash = hash
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)
  }

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.location.hash = ''
    root.removeAttribute('data-theme')
    root.style.colorScheme = ''
  })

  it('puts the A note from me link before the theme toggle in the same container', async () => {
    await renderAt('')
    await screen.findByRole('tab', { name: 'T1' })

    const link = screen.getByRole('link', { name: 'A note from me' })
    const toggle = screen.getByRole('button', { name: /Switch to (dark|light) theme/ })
    expect(link).toHaveAttribute('href', '#/about')
    expect(link.parentElement).toBe(toggle.parentElement)
    expect(link.parentElement).toHaveClass('app-header-actions')
    expect(link.parentElement?.parentElement).toHaveClass('app-title-row')
    expect(link.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the about page instead of the dashboard when loaded on #/about', async () => {
    await renderAt('#/about')
    // Let the sample fetch settle so a wrongly rendered dashboard would have appeared.
    await act(async () => {})

    expect(screen.getByRole('region', { name: 'About the author' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'A note from me' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Information about me' })).toBeNull()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('OrgBoard A/B Dashboard')
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Upload CSV')).not.toBeInTheDocument()
    expect(
      screen.queryByText('Compare test variants by market and metric.'),
    ).not.toBeInTheDocument()
    expect(document.querySelector('.sample-hint')).toBeNull()
    expect(screen.queryByText('Loading data...')).not.toBeInTheDocument()
  })

  it('hides alerts on the about page', async () => {
    const user = userEvent.setup({ applyAccept: false })
    await renderAt('')
    await screen.findByRole('tab', { name: 'T1' })
    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File(['hello'], 'data.txt', { type: 'text/plain' }),
    )
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    goTo('#/about')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('switches to the page on link click and back with Back to dashboard', async () => {
    const user = userEvent.setup()
    await renderAt('')
    await screen.findByRole('tab', { name: 'T1' })

    await user.click(screen.getByRole('link', { name: 'A note from me' }))
    expect(window.location.hash).toBe('#/about')
    expect(await screen.findByRole('region', { name: 'About the author' })).toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()

    const back = screen.getByRole('link', { name: 'Back to dashboard' })
    expect(back).toHaveAttribute('href', '#/')
    expect(back.textContent?.trim()).toBe('← Back')
    expect(back.querySelector('span')).toHaveAttribute('aria-hidden', 'true')
    expect(back.querySelector('span')).toHaveTextContent('←')
    await user.click(back)
    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'About the author' })).toBeNull()
  })

  it('shows the dashboard for an unknown hash', async () => {
    await renderAt('#/nope')

    expect(await screen.findByRole('tab', { name: 'T1' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'About the author' })).toBeNull()
  })

  it('contains the short letter with one smiling face and no removed text', async () => {
    await renderAt('#/about')

    const about = screen.getByRole('region', { name: 'About the author' })
    expect(about.querySelector('p.about__greeting')).toHaveTextContent('Dear OrgBoard team,')
    expect(about).toHaveTextContent(
      'Thank you for the opportunity to work on this assessment. I genuinely enjoyed building this dashboard, and I hope you enjoy using it as much as I enjoyed making it.',
    )
    expect(about.querySelector('p.about__closing')?.textContent).toBe(
      'Best regards,Oleksandr Sylko',
    )
    const smiles = screen.getAllByRole('img', { name: 'smiling face' })
    expect(smiles).toHaveLength(1)
    expect(smiles[0]).toHaveTextContent('🙂')
    for (const gone of ['Claude Code', 'A/B test', 'I would be glad', 'Thank you for your time']) {
      expect(about).not.toHaveTextContent(gone)
    }
    expect(screen.queryByRole('heading', { name: 'A note from me' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Information about me' })).toBeNull()
  })

  it('opens the CV and website in a new tab safely', async () => {
    await renderAt('#/about')

    const cv = screen.getByRole('link', { name: 'Open my CV' })
    const site = screen.getByRole('link', { name: 'Visit my website' })
    expect(cv).toHaveAttribute('href', CV)
    expect(site).toHaveAttribute('href', SITE)
    for (const a of [cv, site]) {
      expect(a).toHaveAttribute('target', '_blank')
      expect((a.getAttribute('rel') ?? '').split(/\s+/)).toEqual(
        expect.arrayContaining(['noopener', 'noreferrer']),
      )
    }
  })

  it('keeps the uploaded data and file chip across a round trip to the about page', async () => {
    const user = userEvent.setup({ applyAccept: false })
    await renderAt('')
    await screen.findByRole('tab', { name: 'T1' })
    await user.upload(
      screen.getByLabelText('Upload CSV'),
      new File([UPLOAD_CSV_ABOUT], 'mine.csv', { type: 'text/csv' }),
    )
    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'A note from me' }))
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back to dashboard' }))

    expect(await screen.findByRole('tab', { name: 'T9' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'T1' })).not.toBeInTheDocument()
    expect(screen.getByText('mine.csv')).toBeInTheDocument()
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
  })

  it('renders the about page in dark theme without console errors', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem('ab-dashboard:v1:theme', '{"theme":"dark"}')
    try {
      await renderAt('#/about')

      expect(root.dataset.theme).toBe('dark')
      expect(screen.getByText('Dear OrgBoard team,')).toBeInTheDocument()
      expect(error).not.toHaveBeenCalled()
    } finally {
      localStorage.removeItem('ab-dashboard:v1:theme')
    }
  })
})

const UPLOAD_CSV_ABOUT = [
  'dataset_label,test_id,test_name,variant,market_group,period_start,period_end,metric,value,value_format',
  'EXAMPLE,T9,Test nine,Control,US,2026-02-01,2026-02-28,bounce_rate,0.4,rate',
  'EXAMPLE,T9,Test nine,Variant A,US,2026-02-01,2026-02-28,bounce_rate,0.5,rate',
].join('\n')

describe('App page landmarks', () => {
  const TOGGLE = /Switch to (dark|light) theme/

  async function renderAt(hash: string) {
    window.location.hash = hash
    stubFetch({ ok: true, status: 200, text: CSV })
    render(<App />)
    if (hash === '') await screen.findByRole('tab', { name: 'T1' })
    else await screen.findByRole('region', { name: 'About the author' })
  }

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.location.hash = ''
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.style.colorScheme = ''
  })

  function expectBanner() {
    const banner = screen.getByRole('banner')
    const main = screen.getByRole('main')
    expect(screen.getAllByRole('banner')).toHaveLength(1)
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(
      within(banner).getByRole('heading', { level: 1, name: 'OrgBoard A/B Dashboard' }),
    ).toBeInTheDocument()
    expect(within(banner).getByRole('link', { name: 'A note from me' })).toBeInTheDocument()
    expect(within(banner).getByRole('button', { name: TOGGLE })).toBeInTheDocument()
    expect(within(main).queryByRole('heading', { level: 1 })).toBeNull()
    expect(banner.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(banner.contains(main)).toBe(false)
    return { banner, main }
  }

  it('has one banner with the title, note link and theme toggle, outside the single main', async () => {
    await renderAt('')
    expectBanner()
  })

  it('keeps the subtitle, upload control and tabs in main and out of the header', async () => {
    await renderAt('')
    const { banner, main } = expectBanner()

    for (const el of [
      screen.getByText('Compare test variants by market and metric.'),
      screen.getByLabelText(/upload/i),
      screen.getByRole('tab', { name: 'T1' }),
    ]) {
      expect(main).toContainElement(el)
      expect(banner).not.toContainElement(el)
    }
  })

  it('keeps the banner on the about route with the about content inside main', async () => {
    await renderAt('#/about')
    const { banner, main } = expectBanner()

    const about = screen.getByRole('region', { name: 'About the author' })
    expect(main).toContainElement(about)
    expect(banner).not.toContainElement(about)
  })
})
