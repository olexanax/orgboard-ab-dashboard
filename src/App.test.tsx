import { cleanup, render, screen } from '@testing-library/react'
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
})
