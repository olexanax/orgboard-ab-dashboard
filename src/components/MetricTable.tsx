import { aggregate, computeDelta, metricFormat } from '../lib/calc.ts'
import { formatDelta, formatValue } from '../lib/format.ts'
import { getMetricConfig } from '../lib/metrics.ts'
import type { DataRow } from '../lib/types.ts'

interface MetricTableProps {
  rows: DataRow[]
  test: string
  markets: ReadonlySet<string>
  columns: readonly string[]
  pinned: readonly string[]
  unpinned: readonly string[]
}

export function MetricTable({ rows, test, markets, columns, pinned, unpinned }: MetricTableProps) {
  const hasControl = columns.includes('Control')

  return (
    <div className="table-wrap">
      <table className="metric-table" aria-label={`Metrics by variant for ${test}`}>
        <caption className="visually-hidden">Metrics by variant for {test}</caption>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            {columns.map((variant) => (
              <th key={variant} scope="col">
                {variant}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...pinned, ...unpinned].map((metric) => {
            const isPinned = pinned.includes(metric)
            const format = metricFormat(rows, test, metric)
            const config = getMetricConfig(metric, format)
            const control = hasControl ? aggregate(rows, test, 'Control', markets, metric) : null
            return (
              <tr key={metric} className={isPinned ? 'metric-table__row--pinned' : undefined}>
                <th scope="row">
                  {isPinned && (
                    <span className="metric-table__pin-mark" aria-hidden="true">
                      ★
                    </span>
                  )}
                  {config.label}
                </th>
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
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
