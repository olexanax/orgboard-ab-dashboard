import { useEffect, useState } from 'react'
import { Dashboard } from './components/Dashboard.tsx'
import { loadData } from './lib/load.ts'
import type { ParseResult } from './lib/types.ts'
import './App.css'

function App() {
  const [result, setResult] = useState<ParseResult | null>(null)

  useEffect(() => {
    let active = true
    loadData().then((r) => {
      if (active) setResult(r)
    })
    return () => {
      active = false
    }
  }, [])

  return (
    <main className="app">
      <header className="app-header">
        <h1>A/B Test Dashboard</h1>
        <p className="app-subtitle">Compare test variants by market and metric.</p>
      </header>
      {result === null ? (
        <p className="status">Loading data...</p>
      ) : result.ok ? (
        <Dashboard rows={result.rows} />
      ) : (
        <p role="alert" className="alert">
          {result.error}
        </p>
      )}
    </main>
  )
}

export default App
