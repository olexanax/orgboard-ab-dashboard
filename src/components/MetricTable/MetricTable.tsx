import {
  aggregate,
  computeDelta,
  formatDelta,
  formatValue,
  getMetricConfig,
  metricFormat,
} from '@/core/metrics'
import type { DataRow } from '@/core/types'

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
  const body = [...pinned, ...unpinned].map((metric) => {
    const format = metricFormat(rows, test, metric)
    const config = getMetricConfig(metric, format)
    const control = hasControl ? aggregate(rows, test, 'Control', markets, metric) : null
    const cells = columns.map((variant) => {
      const value = aggregate(rows, test, variant, markets, metric)
      const showDelta = hasControl && variant !== 'Control'
      const delta = showDelta ? computeDelta(control, value, format, config.direction) : null
      return { variant, value, delta, deltaText: delta ? formatDelta(delta, format) : null }
    })
    return { metric, format, config, cells }
  })
  const hasPp = body.some((row) => row.cells.some((cell) => cell.deltaText?.includes('pp')))

  return (
    <>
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
            {body.map(({ metric, format, config, cells }) => {
              const isPinned = pinned.includes(metric)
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
                  {cells.map(({ variant, value, delta, deltaText }) => (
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
                          <span className="delta__text">{deltaText}</span>
                          {delta.kind === 'change' && (
                            <span className="delta__label">{delta.label}</span>
                          )}
                          {delta.kind === 'zero' && <span className="delta__label">No change</span>}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {hasPp && <p className="table-footnote">pp = percentage points</p>}
    </>
  )
}
