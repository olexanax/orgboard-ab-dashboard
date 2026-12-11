import { useCallback, useEffect, useRef, useState } from 'react'
import { Dashboard } from './components/Dashboard.tsx'
import { UploadControl } from './components/UploadControl.tsx'
import { loadData } from './lib/load.ts'
import { readUpload } from './lib/upload.ts'
import type { DataRow } from './lib/types.ts'
import './App.css'

function App() {
  const [rows, setRows] = useState<DataRow[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [version, setVersion] = useState(0)
  const [sampleLoading, setSampleLoading] = useState(true)
  const sampleToken = useRef(0)
  const readToken = useRef(0)

  const startSampleLoad = useCallback(() => {
    const token = ++sampleToken.current
    loadData().then((r) => {
      if (token !== sampleToken.current) return
      setSampleLoading(false)
      if (r.ok) {
        setRows(r.rows)
      } else {
        setMessage(r.error)
      }
      setVersion((v) => v + 1)
    })
    return token
  }, [])

  useEffect(() => {
    const token = startSampleLoad()
    return () => {
      if (sampleToken.current === token) sampleToken.current += 1
      readToken.current += 1
    }
  }, [startSampleLoad])

  function handleFiles(files: File[]) {
    if (files.length === 0) return
    const token = ++readToken.current
    setReading(true)
    readUpload(files).then((r) => {
      if (token !== readToken.current) return
      setReading(false)
      if (r === null) return
      if (r.ok) {
        sampleToken.current += 1
        setSampleLoading(false)
        setRows(r.rows)
        setFileName(files[0].name)
        setVersion((v) => v + 1)
        setMessage(null)
      } else {
        setMessage(r.error)
      }
    })
  }

  function handleRemove() {
    setFileName(null)
    setMessage(null)
    setRows(null)
    readToken.current += 1
    setReading(false)
    setSampleLoading(true)
    startSampleLoad()
  }

  return (
    <main className="app">
      <header className="app-header">
        <h1>A/B Test Dashboard</h1>
        <p className="app-subtitle">Compare test variants by market and metric.</p>
        <div className="app-tools">
          <UploadControl onFiles={handleFiles} />
          {fileName !== null && (
            <span className="file-chip" title={fileName}>
              <span className="file-chip__name">{fileName}</span>
              <button
                type="button"
                className="file-chip__close"
                aria-label="Remove uploaded file and return to sample data"
                onClick={handleRemove}
              >
                <span aria-hidden="true">×</span>
              </button>
            </span>
          )}
        </div>
      </header>
      {message !== null && (
        <p role="alert" className="alert">
          {message}
        </p>
      )}
      {reading ? (
        <p className="status">Reading file...</p>
      ) : sampleLoading ? (
        <p className="status">Loading data...</p>
      ) : null}
      {rows !== null && (
        <Dashboard key={version} rows={rows} isSample={fileName === null} />
      )}
    </main>
  )
}

export default App
