import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearView,
  columnsKey,
  conclusionSummary,
  displayedRows,
  isDefaultView,
  loadColumns,
  loadExpanded,
  loadRowPrefs,
  moveColumn,
  moveColumnTo,
  moveRow,
  moveRowTo,
  parseColumns,
  parseExpanded,
  parseRowPrefs,
  resolveColumns,
  saveColumns,
  saveExpanded,
  saveRowPrefs,
  togglePin,
  type RowPrefs,
} from './view.ts'
import type { ConclusionLine } from '@/core/significance'

// Registered in this file, so it runs before the global localStorage.clear() of src/test/setup.ts
// and the global clear never meets a stubbed or throwing storage.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const D = Object.freeze(['a', 'b', 'c', 'd'])
const P = (): RowPrefs => ({
  rows: Object.freeze(['c', 'x', 'a']) as unknown as string[],
  pinned: Object.freeze(['y', 'd']) as unknown as string[],
})
const EMPTY = (): RowPrefs => ({ rows: [], pinned: [] })

describe('displayedRows', () => {
  it('shows the default order when nothing is saved', () => {
    expect(displayedRows(EMPTY(), D)).toEqual({ pinned: [], unpinned: ['a', 'b', 'c', 'd'] })
  })
  it('applies saved rows and pins, ignoring absent metrics', () => {
    expect(displayedRows(P(), D)).toEqual({ pinned: ['d'], unpinned: ['c', 'a', 'b'] })
  })
  it('keeps a metric listed in rows and pinned only in the pinned group', () => {
    expect(displayedRows({ rows: ['a', 'b'], pinned: ['b'] }, ['a', 'b', 'c'])).toEqual({
      pinned: ['b'],
      unpinned: ['a', 'c'],
    })
  })
})

describe('togglePin', () => {
  it('appends a new pin to the end of pinned and leaves rows untouched', () => {
    const prefs = P()
    const next = togglePin(prefs, 'b')
    expect(next).toEqual({ rows: ['c', 'x', 'a'], pinned: ['y', 'd', 'b'] })
    expect(next).not.toBe(prefs)
    expect(next.pinned).not.toBe(prefs.pinned)
  })
  it('pins c, pins a, unpins c: pinned [a], unpinned [b,c,d]', () => {
    let prefs = togglePin(EMPTY(), 'c')
    prefs = togglePin(prefs, 'a')
    prefs = togglePin(prefs, 'c')
    expect(prefs.pinned).toEqual(['a'])
    expect(displayedRows(prefs, D)).toEqual({ pinned: ['a'], unpinned: ['b', 'c', 'd'] })
  })
})

describe('moveRow', () => {
  it('swaps inside the group and keeps absent saved entries at the end', () => {
    const prefs = P()
    const next = moveRow(prefs, D, 'a', 'up')
    expect(next).toEqual({ rows: ['d', 'a', 'c', 'b', 'x'], pinned: ['d', 'y'] })
    expect(next).not.toBe(prefs)
    expect(prefs.rows).toEqual(['c', 'x', 'a'])
  })
  it('moves a pinned row down inside the pinned group only', () => {
    const next = moveRow({ rows: [], pinned: ['a', 'b'] }, D, 'a', 'down')
    expect(next).toEqual({ rows: ['b', 'a', 'c', 'd'], pinned: ['b', 'a'] })
  })
  it('does not cross groups at a border (first unpinned up, last pinned down)', () => {
    expect(moveRow(P(), D, 'c', 'up')).toEqual(P())
    expect(moveRow(P(), D, 'd', 'down')).toEqual(P())
    expect(moveRow(P(), D, 'b', 'down')).toEqual(P())
  })
  it('returns an equal value for an absent metric', () => {
    expect(moveRow(P(), D, 'x', 'up')).toEqual(P())
  })
})

describe('unpin after a move follows saved rows (Q3)', () => {
  it('returns the unpinned metric to its saved-rows place', () => {
    let prefs = togglePin(EMPTY(), 'c')
    prefs = moveRow(prefs, ['a', 'b', 'c'], 'a', 'down')
    expect(prefs).toEqual({ rows: ['c', 'b', 'a'], pinned: ['c'] })
    prefs = togglePin(prefs, 'c')
    expect(displayedRows(prefs, ['a', 'b', 'c'])).toEqual({
      pinned: [],
      unpinned: ['c', 'b', 'a'],
    })
  })
})

describe('moveColumn', () => {
  const cols = Object.freeze(['Control', 'V1', 'V2'])
  it('swaps with the neighbour without mutating the input', () => {
    const a = moveColumn(cols, 'Control', 'right')
    expect(a).toEqual(['V1', 'Control', 'V2'])
    expect(a).not.toBe(cols)
    expect(moveColumn(cols, 'V1', 'left')).toEqual(['V1', 'Control', 'V2'])
    expect(cols).toEqual(['Control', 'V1', 'V2'])
  })
  it('returns an equal new array at the borders', () => {
    const r = moveColumn(cols, 'V2', 'right')
    expect(r).toEqual(['Control', 'V1', 'V2'])
    expect(r).not.toBe(cols)
    expect(moveColumn(cols, 'Control', 'left')).toEqual(['Control', 'V1', 'V2'])
  })
})

describe('moveColumnTo', () => {
  const cols = Object.freeze(['A', 'B', 'C', 'D'])
  it('moves to the target index', () => {
    expect(moveColumnTo(cols, 'A', 'C')).toEqual(['B', 'C', 'A', 'D'])
    expect(moveColumnTo(cols, 'D', 'B')).toEqual(['A', 'D', 'B', 'C'])
  })
  it('returns an equal copy for absent or same names, no mutation', () => {
    for (const [v, t] of [
      ['Z', 'A'],
      ['A', 'Z'],
      ['B', 'B'],
    ]) {
      const r = moveColumnTo(cols, v, t)
      expect(r).toEqual(['A', 'B', 'C', 'D'])
      expect(r).not.toBe(cols)
    }
    expect(cols).toEqual(['A', 'B', 'C', 'D'])
  })
})

describe('moveRowTo', () => {
  const freeze = (p: RowPrefs): RowPrefs => ({
    rows: Object.freeze([...p.rows]) as unknown as string[],
    pinned: Object.freeze([...p.pinned]) as unknown as string[],
  })
  it('reorders inside unpinned', () => {
    const prefs = freeze(EMPTY())
    expect(moveRowTo(prefs, D, 'a', 'c')).toEqual({ rows: ['b', 'c', 'a', 'd'], pinned: [] })
    expect(prefs).toEqual(EMPTY())
  })
  it('keeps absent saved entries at the end', () => {
    const prefs = freeze({ rows: ['zzz'], pinned: ['c', 'yyy'] })
    expect(moveRowTo(prefs, D, 'd', 'a')).toEqual({
      rows: ['c', 'd', 'a', 'b', 'zzz'],
      pinned: ['c', 'yyy'],
    })
    expect(prefs).toEqual({ rows: ['zzz'], pinned: ['c', 'yyy'] })
  })
  it('moves inside pinned', () => {
    const prefs = freeze({ rows: [], pinned: ['c', 'd'] })
    expect(moveRowTo(prefs, D, 'c', 'd')).toEqual({
      rows: ['d', 'c', 'a', 'b'],
      pinned: ['d', 'c'],
    })
  })
  it('returns the same prefs across groups, for absent metrics and for metric = target', () => {
    const prefs = freeze({ rows: [], pinned: ['c'] })
    expect(moveRowTo(prefs, D, 'a', 'c')).toBe(prefs)
    expect(moveRowTo(prefs, D, 'c', 'a')).toBe(prefs)
    expect(moveRowTo(prefs, D, 'x', 'a')).toBe(prefs)
    expect(moveRowTo(prefs, D, 'a', 'x')).toBe(prefs)
    expect(moveRowTo(prefs, D, 'a', 'a')).toBe(prefs)
  })
  it('Q3 holds after moveRowTo then pin/unpin', () => {
    let prefs = togglePin(EMPTY(), 'c')
    prefs = moveRowTo(prefs, D, 'd', 'a')
    expect(prefs).toEqual({ rows: ['c', 'd', 'a', 'b'], pinned: ['c'] })
    prefs = togglePin(prefs, 'c')
    expect(displayedRows(prefs, D)).toEqual({ pinned: [], unpinned: ['c', 'd', 'a', 'b'] })
    prefs = togglePin(prefs, 'b')
    expect(displayedRows(prefs, D)).toEqual({ pinned: ['b'], unpinned: ['c', 'd', 'a'] })
    prefs = togglePin(prefs, 'b')
    expect(displayedRows(prefs, D)).toEqual({ pinned: [], unpinned: ['c', 'd', 'a', 'b'] })
  })
})

describe('parse and validate', () => {
  it('dedupes rows (first kept) and drops pinned that is not all strings', () => {
    expect(parseRowPrefs({ rows: ['b', 'a', 'b'], pinned: ['c', 1] })).toEqual({
      rows: ['b', 'a'],
      pinned: [],
    })
  })
  it('ignores non-array rows and dedupes pinned', () => {
    expect(parseRowPrefs({ rows: 'a', pinned: ['a', 'a'] })).toEqual({ rows: [], pinned: ['a'] })
  })
  it.each([null, [], 'x', 5, {}])('gives defaults for %j', (raw) => {
    expect(parseRowPrefs(raw)).toEqual({ rows: [], pinned: [] })
    expect(parseExpanded(raw)).toBe(true)
    expect(parseColumns(raw)).toBeNull()
  })
  it('takes expanded only when boolean', () => {
    expect(parseExpanded({ expanded: 'false' })).toBe(true)
    expect(parseExpanded({ expanded: false })).toBe(false)
  })
  it('keeps a valid saved column order', () => {
    const saved = parseColumns({ columns: ['V2', 'Control', 'V1'] })
    expect(saved).toEqual(['V2', 'Control', 'V1'])
    expect(resolveColumns(saved, ['Control', 'V1', 'V2'])).toEqual(['V2', 'Control', 'V1'])
  })
  it.each([
    [['V1', 'Control']],
    [['Control', 'V1', 'V2', 'V3']],
    [['Control', 'V1', 'V1']],
    [['Control', 'V1', 'V9']],
    [null],
  ])('falls back to the variants for saved %j', (saved) => {
    expect(resolveColumns(saved, ['Control', 'V1', 'V2'])).toEqual(['Control', 'V1', 'V2'])
  })
  it('rejects columns holding a non-string', () => {
    expect(parseColumns({ columns: ['Control', 3] })).toBeNull()
    expect(parseColumns({ columns: 'Control' })).toBeNull()
  })
})

describe('isDefaultView', () => {
  const base = {
    pinned: [] as string[],
    unpinned: ['a', 'b', 'c', 'd'],
    defaultOrder: ['a', 'b', 'c', 'd'],
    columns: ['Control', 'V1'],
    defaultColumns: ['Control', 'V1'],
  }
  it('is true for saved prefs that all fall outside the current test', () => {
    const shown = displayedRows({ rows: ['x'], pinned: ['y'] }, D)
    expect(isDefaultView({ ...base, ...shown, defaultOrder: D })).toBe(true)
  })
  it('is true for the untouched view', () => {
    expect(isDefaultView(base)).toBe(true)
  })
  it('is false when pinned, a row moved or a column moved', () => {
    expect(isDefaultView({ ...base, pinned: ['a'], unpinned: ['b', 'c', 'd'] })).toBe(false)
    expect(isDefaultView({ ...base, unpinned: ['b', 'a', 'c', 'd'] })).toBe(false)
    expect(isDefaultView({ ...base, columns: ['V1', 'Control'] })).toBe(false)
  })
})

describe('conclusionSummary', () => {
  const line = (kind: ConclusionLine['kind'], v: string): ConclusionLine => ({
    kind,
    variant: v,
    text: `${v}: text`,
    stats: null,
  })
  const win = (v: string) => line('winner', v)
  it('names the single winner', () => {
    expect(
      conclusionSummary(['Control', 'V1', 'V2'], [win('V1'), line('not-significant', 'V2')]),
    ).toBe('2 variants compared with Control. Winner: V1')
  })
  it('has no suffix without a winner and uses the singular', () => {
    expect(conclusionSummary(['Control', 'V1'], [line('not-significant', 'V1')])).toBe(
      '1 variant compared with Control',
    )
  })
  it('has no suffix for two winners', () => {
    expect(conclusionSummary(['Control', 'V1', 'V2'], [win('V1'), win('V2')])).toBe(
      '2 variants compared with Control',
    )
  })
  it('conclusionSummary reads winners from kind, not from the text', () => {
    const wordy = { ...line('mixed', 'V1'), text: 'V1: sessions up. Winner: V1.' }
    expect(conclusionSummary(['Control', 'V1'], [wordy])).toBe('1 variant compared with Control')
    const quiet = { ...line('winner', 'V1'), text: 'V1: nothing to see.' }
    expect(conclusionSummary(['Control', 'V1'], [quiet])).toBe(
      '1 variant compared with Control. Winner: V1',
    )
    for (const kind of ['worse', 'mixed', 'cannot-compute'] as const) {
      expect(conclusionSummary(['Control', 'V1'], [line(kind, 'V1')])).toBe(
        '1 variant compared with Control',
      )
    }
  })
  it('reads No comparison available without Control or with only Control', () => {
    expect(conclusionSummary(['V1', 'V2'], [])).toBe('No comparison available')
    expect(conclusionSummary(['Control'], [])).toBe('No comparison available')
  })
})

describe('storage keys and JSON', () => {
  it('writes exact keys and JSON strings', () => {
    saveExpanded(false)
    saveRowPrefs({ rows: ['b', 'a'], pinned: ['c'] })
    saveColumns('T001', ['V2', 'Control'])
    expect(localStorage.getItem('ab-dashboard:v1:conclusion')).toBe('{"expanded":false}')
    expect(localStorage.getItem('ab-dashboard:v1:rows')).toBe('{"rows":["b","a"],"pinned":["c"]}')
    expect(localStorage.getItem('ab-dashboard:v1:columns:T001')).toBe(
      '{"columns":["V2","Control"]}',
    )
    expect(columnsKey('T001')).toBe('ab-dashboard:v1:columns:T001')
  })
  it('round-trips through the loaders', () => {
    saveExpanded(false)
    saveRowPrefs({ rows: ['b', 'a'], pinned: ['c'] })
    saveColumns('T001', ['V2', 'Control'])
    expect(loadExpanded()).toBe(false)
    expect(loadRowPrefs()).toEqual({ rows: ['b', 'a'], pinned: ['c'] })
    expect(loadColumns('T001')).toEqual(['V2', 'Control'])
    expect(loadColumns('T002')).toBeNull()
  })
  it('never reads view:* keys', () => {
    localStorage.setItem('ab-dashboard:v1:view:T001', '{"columns":["V2","Control"]}')
    expect(loadColumns('T001')).toBeNull()
    expect(loadExpanded()).toBe(true)
    expect(loadRowPrefs()).toEqual({ rows: [], pinned: [] })
  })
  it("clearView removes rows and this test's columns, keeps conclusion and another test's columns", () => {
    saveExpanded(false)
    saveRowPrefs({ rows: ['a'], pinned: ['b'] })
    saveColumns('T001', ['V2', 'Control'])
    saveColumns('T002', ['V1', 'Control'])
    clearView('T001')
    expect(localStorage.getItem('ab-dashboard:v1:conclusion')).toBe('{"expanded":false}')
    expect(localStorage.getItem('ab-dashboard:v1:rows')).toBeNull()
    expect(localStorage.getItem('ab-dashboard:v1:columns:T001')).toBeNull()
    expect(localStorage.getItem('ab-dashboard:v1:columns:T002')).toBe('{"columns":["V1","Control"]}')
  })
})

describe('storage failures', () => {
  it.each(['{', '[1]'])('gives defaults for stored %s', (text) => {
    localStorage.setItem('ab-dashboard:v1:conclusion', text)
    localStorage.setItem('ab-dashboard:v1:rows', text)
    localStorage.setItem('ab-dashboard:v1:columns:T001', text)
    expect(loadExpanded()).toBe(true)
    expect(loadRowPrefs()).toEqual({ rows: [], pinned: [] })
    expect(loadColumns('T001')).toBeNull()
  })
  it('loads defaults when getItem throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(loadExpanded()).toBe(true)
    expect(loadRowPrefs()).toEqual({ rows: [], pinned: [] })
    expect(loadColumns('T001')).toBeNull()
  })
  it('does not throw when setItem throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => {
      saveExpanded(false)
      saveRowPrefs({ rows: ['a'], pinned: [] })
      saveColumns('T001', ['V1'])
    }).not.toThrow()
  })
  it('does not throw when removeItem throws', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => clearView('T001')).not.toThrow()
  })
  it('still removes the other keys when one removeItem call throws', () => {
    saveRowPrefs({ rows: ['a'], pinned: [] })
    saveColumns('T001', ['V2', 'Control'])
    const real = Storage.prototype.removeItem
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key) {
      if (key === 'ab-dashboard:v1:rows') throw new Error('denied')
      real.call(this, key)
    })
    expect(() => clearView('T001')).not.toThrow()
    expect(localStorage.getItem('ab-dashboard:v1:columns:T001')).toBeNull()
  })
  it('works when localStorage is undefined', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(loadExpanded()).toBe(true)
    expect(loadRowPrefs()).toEqual({ rows: [], pinned: [] })
    expect(loadColumns('T001')).toBeNull()
    expect(() => {
      saveExpanded(false)
      saveRowPrefs({ rows: [], pinned: [] })
      saveColumns('T001', [])
      clearView('T001')
    }).not.toThrow()
  })
})

describe('resolveColumns with non-array saved values', () => {
  it('returns the default variants for a function, undefined, string, number or object', () => {
    const variants = ['Control', 'V1']
    const bad: unknown[] = [() => ['V1', 'Control'], undefined, 'V1,Control', 2, { length: 2 }]
    for (const saved of bad) {
      expect(resolveColumns(saved as unknown as readonly string[] | null, variants)).toEqual(
        variants,
      )
    }
  })
})
