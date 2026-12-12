import { parseCsv } from './parse.ts'
import type { ParseResult } from '@/core/types'

export async function loadData(
  fetchImpl: typeof fetch = fetch,
): Promise<ParseResult> {
  const url = `${import.meta.env.BASE_URL}assessment-sample-ab-test-data.EXAMPLE.csv`
  let text: string
  try {
    const response = await fetchImpl(url, { cache: 'no-store' })
    if (!response.ok) {
      return {
        ok: false,
        error: `Could not load the data file (${response.status}).`,
      }
    }
    text = await response.text()
  } catch {
    return { ok: false, error: 'Could not load the data file (network error).' }
  }
  return parseCsv(text)
}
