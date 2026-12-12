import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'

describe('toolchain smoke test', () => {
  it('parses a CSV string with Papa Parse', () => {
    const result = Papa.parse<{ a: string; b: string }>('a,b\n1,2', { header: true })
    expect(result.data).toEqual([{ a: '1', b: '2' }])
  })
})
