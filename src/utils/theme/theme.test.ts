import { afterEach, describe, expect, it, vi } from 'vitest'
import indexHtml from '../../../index.html?raw'
import {
  applyTheme,
  getSystemTheme,
  loadTheme,
  parseTheme,
  resolveTheme,
  saveTheme,
  subscribeSystemTheme,
  type Theme,
} from './theme.ts'

const KEY = 'ab-dashboard:v1:theme'

type MediaStub = {
  matches: boolean
  addEventListener?: unknown
  removeEventListener?: unknown
}

// jsdom has no matchMedia, so each test installs a stub (a browser API outside the unit).
function stubMatchMedia(impl: ((query: string) => MediaStub) | undefined) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: impl,
  })
}

function stubDark(dark: boolean) {
  const queries: string[] = []
  stubMatchMedia((query) => {
    queries.push(query)
    return { matches: dark }
  })
  return queries
}

function breakStorage(method: 'getItem' | 'setItem') {
  // Storage that throws (blocked cookies, quota) cannot be produced in jsdom otherwise.
  return vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw new Error('storage blocked')
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'matchMedia')
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.style.colorScheme = ''
})

describe('parseTheme', () => {
  it('accepts light and dark', () => {
    expect(parseTheme({ theme: 'light' })).toBe('light')
    expect(parseTheme({ theme: 'dark' })).toBe('dark')
  })

  it('rejects non-objects, arrays and null', () => {
    for (const raw of [null, undefined, 'dark', 5, true, ['dark'], [{ theme: 'dark' }]]) {
      expect(parseTheme(raw)).toBeNull()
    }
  })

  it('rejects wrong types and unknown values of the theme field', () => {
    for (const theme of ['Dark', 'auto', '', 'system', 1, null, true, ['dark'], { a: 1 }]) {
      expect(parseTheme({ theme })).toBeNull()
    }
    expect(parseTheme({})).toBeNull()
    expect(parseTheme({ colour: 'dark' })).toBeNull()
  })

  it('ignores prototype-ish keys and does not read inherited theme', () => {
    expect(parseTheme(JSON.parse('{"__proto__":{"theme":"dark"}}'))).toBeNull()
    expect(parseTheme(JSON.parse('{"constructor":{"theme":"dark"}}'))).toBeNull()
    expect(parseTheme({ theme: 'dark', extra: 'x' })).toBe('dark')
  })
})

describe('loadTheme', () => {
  it('returns null when nothing is stored', () => {
    expect(loadTheme()).toBeNull()
  })

  it('reads the stored light and dark choice', () => {
    localStorage.setItem(KEY, '{"theme":"dark"}')
    expect(loadTheme()).toBe('dark')
    localStorage.setItem(KEY, '{"theme":"light"}')
    expect(loadTheme()).toBe('light')
  })

  it('returns null for garbage, wrong types and unknown values', () => {
    for (const text of [
      'not json',
      '',
      '{',
      'null',
      '"dark"',
      '["dark"]',
      '5',
      '{"theme":"blue"}',
      '{"theme":1}',
      '{}',
    ]) {
      localStorage.setItem(KEY, text)
      expect(loadTheme()).toBeNull()
    }
  })

  it('returns null instead of throwing when storage throws', () => {
    breakStorage('getItem')
    expect(loadTheme()).toBeNull()
  })
})

describe('saveTheme', () => {
  it('stores the choice under the versioned key as JSON', () => {
    saveTheme('dark')
    expect(localStorage.getItem(KEY)).toBe('{"theme":"dark"}')
    saveTheme('light')
    expect(localStorage.getItem(KEY)).toBe('{"theme":"light"}')
  })

  it('round-trips through loadTheme', () => {
    saveTheme('dark')
    expect(loadTheme()).toBe('dark')
  })

  it('does not throw when storage throws', () => {
    breakStorage('setItem')
    expect(() => saveTheme('dark')).not.toThrow()
  })
})

describe('resolveTheme', () => {
  it('prefers the saved choice over the system theme', () => {
    expect(resolveTheme('dark', 'light')).toBe('dark')
    expect(resolveTheme('light', 'dark')).toBe('light')
  })

  it('falls back to the system theme when nothing is saved', () => {
    expect(resolveTheme(null, 'dark')).toBe('dark')
    expect(resolveTheme(null, 'light')).toBe('light')
  })
})

describe('getSystemTheme', () => {
  it('is dark when the dark query matches, asking for prefers-color-scheme: dark', () => {
    const queries = stubDark(true)
    expect(getSystemTheme()).toBe('dark')
    expect(queries).toEqual(['(prefers-color-scheme: dark)'])
  })

  it('is light when the dark query does not match', () => {
    stubDark(false)
    expect(getSystemTheme()).toBe('light')
  })

  it('is light when matchMedia is missing', () => {
    expect(typeof window.matchMedia).toBe('undefined')
    expect(getSystemTheme()).toBe('light')
  })

  it('is light when matchMedia throws', () => {
    stubMatchMedia(() => {
      throw new Error('boom')
    })
    expect(getSystemTheme()).toBe('light')
  })
})

describe('subscribeSystemTheme', () => {
  it('registers a change listener and the unsubscribe removes the same listener', () => {
    const add = vi.fn()
    const remove = vi.fn()
    stubMatchMedia(() => ({ matches: false, addEventListener: add, removeEventListener: remove }))
    const onChange = vi.fn()
    const unsubscribe = subscribeSystemTheme(onChange)
    expect(add).toHaveBeenCalledWith('change', onChange)
    expect(remove).not.toHaveBeenCalled()
    unsubscribe()
    expect(remove).toHaveBeenCalledWith('change', onChange)
  })

  it('returns a harmless no-op when matchMedia is missing', () => {
    const unsubscribe = subscribeSystemTheme(() => {})
    expect(() => unsubscribe()).not.toThrow()
  })

  it('returns a harmless no-op when the query has no addEventListener', () => {
    stubMatchMedia(() => ({ matches: true }))
    const unsubscribe = subscribeSystemTheme(() => {})
    expect(() => unsubscribe()).not.toThrow()
  })

  it('returns a harmless no-op when matchMedia throws', () => {
    stubMatchMedia(() => {
      throw new Error('boom')
    })
    const unsubscribe = subscribeSystemTheme(() => {})
    expect(() => unsubscribe()).not.toThrow()
  })
})

describe('applyTheme', () => {
  it('sets data-theme and color-scheme on the root element', () => {
    applyTheme('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
    applyTheme('light')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.documentElement.style.colorScheme).toBe('light')
  })
})

describe('inline script in index.html', () => {
  const match = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)
  const source = match ? match[1] : ''

  function runInline(): { theme: string | null; scheme: string } {
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.style.colorScheme = ''
    new Function(source)()
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      scheme: document.documentElement.style.colorScheme,
    }
  }

  it('is found as the first classic inline script, before the module entry', () => {
    expect(source).toContain(KEY)
    expect(indexHtml.indexOf('<script>')).toBeLessThan(indexHtml.indexOf('type="module"'))
  })

  // Each case: storage text (undefined = nothing stored), throwing storage, system dark
  // (undefined = no matchMedia), and the independently written expected theme.
  const cases: {
    name: string
    stored?: string
    throws?: boolean
    system?: boolean
    expected: Theme
  }[] = [
    {
      name: 'saved dark beats light system',
      stored: '{"theme":"dark"}',
      system: false,
      expected: 'dark',
    },
    {
      name: 'saved light beats dark system',
      stored: '{"theme":"light"}',
      system: true,
      expected: 'light',
    },
    {
      name: 'garbage storage falls back to dark system',
      stored: 'not json',
      system: true,
      expected: 'dark',
    },
    {
      name: 'unknown value falls back to light system',
      stored: '{"theme":"blue"}',
      system: false,
      expected: 'light',
    },
    {
      name: 'array storage falls back to dark system',
      stored: '["dark"]',
      system: true,
      expected: 'dark',
    },
    { name: 'no storage and dark system', system: true, expected: 'dark' },
    { name: 'no storage and light system', system: false, expected: 'light' },
    { name: 'no storage and no matchMedia', expected: 'light' },
    { name: 'throwing storage uses dark system', throws: true, system: true, expected: 'dark' },
    { name: 'throwing storage and no matchMedia', throws: true, expected: 'light' },
  ]

  for (const c of cases) {
    it(`${c.name}: matches resolveTheme and applyTheme output`, () => {
      if (c.stored !== undefined) localStorage.setItem(KEY, c.stored)
      if (c.throws) breakStorage('getItem')
      if (c.system !== undefined) stubDark(c.system)

      const result = runInline()
      expect(result).toEqual({ theme: c.expected, scheme: c.expected })

      const viaModule = resolveTheme(loadTheme(), getSystemTheme())
      expect(viaModule).toBe(c.expected)
      expect(result.theme).toBe(viaModule)
    })
  }

  it('does not write to storage', () => {
    stubDark(true)
    runInline()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('does not throw when matchMedia throws', () => {
    stubMatchMedia(() => {
      throw new Error('boom')
    })
    expect(() => runInline()).not.toThrow()
  })

  it('writes light when there is no saved theme and matchMedia throws', () => {
    stubMatchMedia(() => {
      throw new Error('boom')
    })
    const result = runInline()
    expect(result).toEqual({ theme: 'light', scheme: 'light' })
    expect(result.theme).toBe(resolveTheme(loadTheme(), getSystemTheme()))
  })

  it('writes the saved dark theme when matchMedia throws', () => {
    localStorage.setItem(KEY, '{"theme":"dark"}')
    stubMatchMedia(() => {
      throw new Error('boom')
    })
    const result = runInline()
    expect(result).toEqual({ theme: 'dark', scheme: 'dark' })
    expect(result.theme).toBe(resolveTheme(loadTheme(), getSystemTheme()))
  })
})
