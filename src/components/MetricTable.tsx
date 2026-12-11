import { aggregate, computeDelta, listMetrics, listVariants, metricFormat } from '../lib/calc.ts'
import { formatDelta, formatValue } from '../lib/format.ts'
import { getMetricConfig } from '../lib/metrics.ts'
import type { DataRow } from '../lib/types.ts'

interface MetricTableProps {
  rows: DataRow[]
  test: string
  markets: ReadonlySet<string>
}

export function MetricTable({ rows, test, markets }: MetricTableProps) {
  const variants = listVariants(rows, test)
  const metrics = listMetrics(rows, test)
  const hasControl = variants.includes('Control')

  return (
    <div className="table-wrap">
      <table className="metric-table" aria-label={`Metrics by variant for ${test}`}>
        <caption className="visually-hidden">Metrics by variant for {test}</caption>
        <thead>
          <tr>
            <th scope="col">Metric</th>
            {variants.map((variant) => (
              <th key={variant} scope="col">
                {variant}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metrics.map((metric) => {
            const format = metricFormat(rows, test, metric)
            const config = getMetricConfig(metric, format)
            const control = hasControl ? aggregate(rows, test, 'Control', markets, metric) : null
            return (
              <tr key={metric}>
                <th scope="row">{config.label}</th>
                {variants.map((variant) => {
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
                          {delta.kind === 'zero' && (
                            <span className="delta__label">No change</span>
                          )}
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
