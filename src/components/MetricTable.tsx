import { useLayoutEffect, useRef } from 'react'
import { aggregate, computeDelta, metricFormat } from '../lib/calc.ts'
import { formatDelta, formatValue } from '../lib/format.ts'
import { getMetricConfig } from '../lib/metrics.ts'
import type { DataRow } from '../lib/types.ts'

interface MetricTableProps {
  rows: DataRow[]
  test: string
  markets: ReadonlySet<string>
  columns: readonly string[]
  onMoveColumn: (variant: string, dir: 'left' | 'right') => void
  pinned: readonly string[]
  unpinned: readonly string[]
  onTogglePin: (metric: string) => void
  onMoveRow: (metric: string, dir: 'up' | 'down') => void
}

export function MetricTable({
  rows,
  test,
  markets,
  columns,
  onMoveColumn,
  pinned,
  unpinned,
  onTogglePin,
  onMoveRow,
}: MetricTableProps) {
  const hasControl = columns.includes('Control')
  const wrapRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string[] | null>(null)

  // After a move or pin, React may move the focused button's DOM node, which drops focus.
  // Put focus back on the first enabled button from the remembered accessible names.
  useLayoutEffect(() => {
    const names = pendingFocus.current
    pendingFocus.current = null
    if (names === null || wrapRef.current === null) return
    const buttons = Array.from(wrapRef.current.querySelectorAll('button'))
    for (const name of names) {
      const target = buttons.find((b) => b.getAttribute('aria-label') === name && !b.disabled)
      if (target) {
        target.focus()
        return
      }
    }
  })

  function moveColumn(variant: string, dir: 'left' | 'right', index: number) {
    const next = index + (dir === 'left' ? -1 : 1)
    const atBorder = next === 0 || next === columns.length - 1
    const same = `Move ${variant} ${dir}`
    const other = `Move ${variant} ${dir === 'left' ? 'right' : 'left'}`
    pendingFocus.current = atBorder ? [other, same] : [same, other]
    onMoveColumn(variant, dir)
  }

  function moveMetric(
    metric: string,
    label: string,
    dir: 'up' | 'down',
    position: number,
    size: number,
  ) {
    const next = position + (dir === 'up' ? -1 : 1)
    const atBorder = next === 0 || next === size - 1
    const same = `Move ${label} ${dir}`
    const other = `Move ${label} ${dir === 'up' ? 'down' : 'up'}`
    pendingFocus.current = atBorder ? [other, same] : [same, other]
    onMoveRow(metric, dir)
  }

  function pinMetric(metric: string, label: string) {
    pendingFocus.current = [`Pin ${label}`]
    onTogglePin(metric)
  }

  return (
    <div className="table-wrap" ref={wrapRef}>
      <table className="metric-table" aria-label={`Metrics by variant for ${test}`}>
        <caption className="visually-hidden">Metrics by variant for {test}</caption>
        <thead>
          <tr className="metric-table__controls">
            <td />
            {columns.map((variant, index) => (
              <td key={variant}>
                <button
                  type="button"
                  aria-label={`Move ${variant} left`}
                  disabled={index === 0}
                  onClick={() => moveColumn(variant, 'left', index)}
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label={`Move ${variant} right`}
                  disabled={index === columns.length - 1}
                  onClick={() => moveColumn(variant, 'right', index)}
                >
                  →
                </button>
              </td>
            ))}
            <td />
          </tr>
          <tr>
            <th scope="col">Metric</th>
            {columns.map((variant) => (
              <th key={variant} scope="col">
                {variant}
              </th>
            ))}
            <td />
          </tr>
        </thead>
        <tbody>
          {[...pinned, ...unpinned].map((metric) => {
            const isPinned = pinned.includes(metric)
            const group = isPinned ? pinned : unpinned
            const position = group.indexOf(metric)
            const format = metricFormat(rows, test, metric)
            const config = getMetricConfig(metric, format)
            const control = hasControl ? aggregate(rows, test, 'Control', markets, metric) : null
            return (
              <tr key={metric} className={isPinned ? 'metric-table__row--pinned' : undefined}>
                <th scope="row">{config.label}</th>
                {columns.map((variant) => {
                  const value = aggregate(rows, test, variant, markets, metric)
                  const showDelta = hasControl && variant !== 'Control'
                  const delta = showDelta
                    ? computeDelta(control, value, format, config.direction)
                    : null
                  return (
                    <td key={variant}>
                      <span className="metric-table__value">{formatValue(value, format)}</span>
                      {delta && (
                        <span
                          className={`delta delta--${delta.kind === 'change' ? delta.tone : 'neutral'}`}
                        >
                          {delta.kind === 'change' && (
                            <span className="delta__arrow" aria-hidden="true">
                              {delta.up ? '▲' : '▼'}
                            </span>
                          )}
                          <span className="delta__text">{formatDelta(delta, format)}</span>
                          {delta.kind === 'change' && (
                            <span className="delta__label">{delta.label}</span>
                          )}
                          {delta.kind === 'zero' && <span className="delta__label">No change</span>}
                        </span>
                      )}
                    </td>
                  )
                })}
                <td className="metric-table__row-actions">
                  <button
                    type="button"
                    className="metric-table__pin"
                    aria-label={`Pin ${config.label}`}
                    aria-pressed={isPinned}
                    onClick={() => pinMetric(metric, config.label)}
                  >
                    {isPinned ? '★' : '☆'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${config.label} up`}
                    disabled={position === 0}
                    onClick={() => moveMetric(metric, config.label, 'up', position, group.length)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${config.label} down`}
                    disabled={position === group.length - 1}
                    onClick={() => moveMetric(metric, config.label, 'down', position, group.length)}
                  >
                    ↓
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
