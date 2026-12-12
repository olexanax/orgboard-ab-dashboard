import { parseCsv } from './parse.ts'
import type { ParseResult } from '@/core/types'

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

function fail(error: string): ParseResult {
  return { ok: false, error }
}

export async function readUpload(files: readonly File[]): Promise<ParseResult | null> {
  if (files.length === 0) return null
  if (files.some((file) => !/\.csv$/i.test(file.name))) {
    return fail('Please choose a .csv file.')
  }
  if (files.some((file) => file.size > MAX_UPLOAD_BYTES)) {
    return fail('The file is too large (maximum 50 MB).')
  }
  if (files.length > 1) return fail('Please drop a single CSV file.')

  let text: string
  try {
    text = await files[0].text()
  } catch {
    return fail('Could not read the file.')
  }
  return parseCsv(text)
}

export function rejectionMessage(fileNames: readonly string[], error: string): string {
  return fileNames.length === 1 ? `${fileNames[0]} was not loaded: ${error}` : error
}
