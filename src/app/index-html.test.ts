import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'

describe('index.html branding', () => {
  it('sets the document title to OrgBoard A/B Dashboard', () => {
    expect(indexHtml).toContain('<title>OrgBoard A/B Dashboard</title>')
  })

  it('links a favicon.ico icon', () => {
    const link = /<link[^>]*rel="icon"[^>]*>/.exec(indexHtml)
    expect(link).not.toBeNull()
    const href = /href="([^"]*)"/.exec(link![0])
    expect(href?.[1].endsWith('favicon.ico')).toBe(true)
  })

  it('ships public/favicon.ico as a real ICO file', () => {
    // Reads the file system (a process boundary); path is cwd-relative like the CSV tests.
    const bytes = readFileSync('public/favicon.ico')
    expect([...bytes.subarray(0, 4)]).toEqual([0, 0, 1, 0])
  })
})
