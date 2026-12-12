import type { ConclusionLine } from '@/core/significance'

export const CONCLUSION_KEY = 'ab-dashboard:v1:conclusion'
export const ROWS_KEY = 'ab-dashboard:v1:rows'

export function columnsKey(test: string): string {
  return 'ab-dashboard:v1:columns:' + test
}

export interface RowPrefs {
  rows: string[]
  pinned: string[]
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

function dedupe(values: readonly string[]): string[] {
  return [...new Set(values)]
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

export function parseExpanded(raw: unknown): boolean {
  if (!isRecord(raw)) return true
  return typeof raw.expanded === 'boolean' ? raw.expanded : true
}

export function parseRowPrefs(raw: unknown): RowPrefs {
  if (!isRecord(raw)) return { rows: [], pinned: [] }
  return {
    rows: isStringArray(raw.rows) ? dedupe(raw.rows) : [],
    pinned: isStringArray(raw.pinned) ? dedupe(raw.pinned) : [],
  }
}

export function parseColumns(raw: unknown): string[] | null {
  if (!isRecord(raw)) return null
  return isStringArray(raw.columns) ? [...raw.columns] : null
}

export function resolveColumns(
  saved: readonly string[] | null,
  variants: readonly string[],
): string[] {
  if (
    Array.isArray(saved) &&
    saved.length === variants.length &&
    new Set(saved).size === saved.length &&
    saved.every((v) => variants.includes(v))
  ) {
    return [...saved]
  }
  return [...variants]
}

function readJson(key: string): unknown {
  try {
    const text = localStorage.getItem(key)
    return text === null ? undefined : JSON.parse(text)
  } catch {
    return undefined
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage unavailable: the view still works for this page session
  }
}

export function loadExpanded(): boolean {
  return parseExpanded(readJson(CONCLUSION_KEY))
}

export function loadRowPrefs(): RowPrefs {
  return parseRowPrefs(readJson(ROWS_KEY))
}

export function loadColumns(test: string): string[] | null {
  return parseColumns(readJson(columnsKey(test)))
}

export function saveExpanded(expanded: boolean): void {
  writeJson(CONCLUSION_KEY, { expanded })
}

export function saveRowPrefs(prefs: RowPrefs): void {
  writeJson(ROWS_KEY, { rows: prefs.rows, pinned: prefs.pinned })
}

export function saveColumns(test: string, columns: readonly string[]): void {
  writeJson(columnsKey(test), { columns })
}

export function clearView(test: string): void {
  for (const key of [ROWS_KEY, columnsKey(test)]) {
    try {
      localStorage.removeItem(key)
    } catch {
      // storage unavailable: nothing to clear
    }
  }
}

export function displayedRows(
  prefs: RowPrefs,
  defaultOrder: readonly string[],
): { pinned: string[]; unpinned: string[] } {
  const present = new Set(defaultOrder)
  const pinnedAll = new Set(prefs.pinned)
  const pinned = dedupe(prefs.pinned).filter((m) => present.has(m))
  const savedRows = dedupe(prefs.rows).filter((m) => present.has(m) && !pinnedAll.has(m))
  const inRows = new Set(savedRows)
  const rest = defaultOrder.filter((m) => !pinnedAll.has(m) && !inRows.has(m))
  return { pinned, unpinned: [...savedRows, ...rest] }
}

export function togglePin(prefs: RowPrefs, metric: string): RowPrefs {
  const pinned = prefs.pinned.includes(metric)
    ? prefs.pinned.filter((m) => m !== metric)
    : [...prefs.pinned, metric]
  return { rows: [...prefs.rows], pinned }
}

function swapped(list: readonly string[], index: number, offset: number): string[] {
  const next = [...list]
  const other = index + offset
  ;[next[index], next[other]] = [next[other], next[index]]
  return next
}

export function moveRow(
  prefs: RowPrefs,
  defaultOrder: readonly string[],
  metric: string,
  dir: 'up' | 'down',
): RowPrefs {
  const shown = displayedRows(prefs, defaultOrder)
  const inPinned = shown.pinned.includes(metric)
  const group = inPinned ? shown.pinned : shown.unpinned
  const index = group.indexOf(metric)
  if (index === -1) return prefs
  const offset = dir === 'up' ? -1 : 1
  if (index + offset < 0 || index + offset >= group.length) return prefs
  return rebuildRows(prefs, defaultOrder, shown, inPinned, swapped(group, index, offset))
}

function rebuildRows(
  prefs: RowPrefs,
  defaultOrder: readonly string[],
  shown: { pinned: string[]; unpinned: string[] },
  inPinned: boolean,
  moved: string[],
): RowPrefs {
  const pinned = inPinned ? moved : shown.pinned
  const unpinned = inPinned ? shown.unpinned : moved
  const present = new Set(defaultOrder)
  return {
    rows: [...pinned, ...unpinned, ...dedupe(prefs.rows).filter((m) => !present.has(m))],
    pinned: [...pinned, ...dedupe(prefs.pinned).filter((m) => !present.has(m))],
  }
}

function relocated(list: readonly string[], from: number, to: number): string[] {
  const without = list.filter((_, i) => i !== from)
  return [...without.slice(0, to), list[from], ...without.slice(to)]
}

export function moveRowTo(
  prefs: RowPrefs,
  defaultOrder: readonly string[],
  metric: string,
  target: string,
): RowPrefs {
  if (metric === target) return prefs
  const shown = displayedRows(prefs, defaultOrder)
  const inPinned = shown.pinned.includes(metric)
  const group = inPinned ? shown.pinned : shown.unpinned
  const from = group.indexOf(metric)
  const to = group.indexOf(target)
  if (from === -1 || to === -1) return prefs
  return rebuildRows(prefs, defaultOrder, shown, inPinned, relocated(group, from, to))
}

export function moveColumnTo(
  columns: readonly string[],
  variant: string,
  target: string,
): string[] {
  const from = columns.indexOf(variant)
  const to = columns.indexOf(target)
  if (from === -1 || to === -1 || from === to) return [...columns]
  return relocated(columns, from, to)
}

export function moveColumn(
  columns: readonly string[],
  variant: string,
  dir: 'left' | 'right',
): string[] {
  const index = columns.indexOf(variant)
  const offset = dir === 'left' ? -1 : 1
  if (index === -1 || index + offset < 0 || index + offset >= columns.length) return [...columns]
  return swapped(columns, index, offset)
}

export function isDefaultView(s: {
  pinned: readonly string[]
  unpinned: readonly string[]
  defaultOrder: readonly string[]
  columns: readonly string[]
  defaultColumns: readonly string[]
}): boolean {
  return (
    s.pinned.length === 0 &&
    sameList(s.unpinned, s.defaultOrder) &&
    sameList(s.columns, s.defaultColumns)
  )
}

export function conclusionSummary(
  variants: readonly string[],
  lines: readonly ConclusionLine[],
): string {
  const others = variants.filter((v) => v !== 'Control')
  if (!variants.includes('Control') || others.length === 0) return 'No comparison available'
  const n = others.length
  const base = `${n} ${n === 1 ? 'variant' : 'variants'} compared with Control`
  const winners = lines.filter((line) => line.kind === 'winner')
  return winners.length === 1 ? `${base}. Winner: ${winners[0].variant}` : base
}
