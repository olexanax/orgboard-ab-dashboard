import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AboutPage, Dashboard, ThemeToggle, Tip, UploadControl } from '@/components'
import { loadData, readUpload, rejectionMessage } from '@/core/data'
import type { DataRow } from '@/core/types'
import './App.css'

function subscribeHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

function getHash() {
  return window.location.hash
}

function scrollToTop() {
  window.scrollTo?.(0, 0)
}

function App() {
  const [rows, setRows] = useState<DataRow[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [version, setVersion] = useState(0)
  const [sampleLoading, setSampleLoading] = useState(true)
  const sampleToken = useRef(0)
  const readToken = useRef(0)
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const hash = useSyncExternalStore(subscribeHash, getHash, () => '')
  const showAbout = hash === '#/about'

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
        setMessage(
          rejectionMessage(
            files.map((f) => f.name),
            r.error,
          ),
        )
      }
    })
  }

  function dismiss() {
    setMessage(null)
    uploadInputRef.current?.focus()
  }

  function handleRemove() {
    setFileName(null)
    setMessage(null)
    setRows(null)
    readToken.current += 1
    setReading(false)
    setSampleLoading(true)
    startSampleLoad()
    uploadInputRef.current?.focus()
  }

  const sampleHint =
    fileName !== null || rows === null
      ? null
      : rows.some((r) => r.dataset_label.startsWith('EXAMPLE'))
        ? 'example'
        : 'bundled'

  return (
    <>
      <header className="app-header">
        <div className="app-title-row">
          <h1>OrgBoard A/B Dashboard</h1>
          <div className="app-header-actions">
            <a className="about-link" href="#/about" onClick={scrollToTop}>
              A note from me
            </a>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="app">
        {showAbout ? (
          <AboutPage />
        ) : (
          <>
            <div className="app-intro">
              <p className="app-subtitle">Compare test variants by market and metric.</p>
              <div className="app-tools">
                <UploadControl onFiles={handleFiles} inputRef={uploadInputRef} />
                {fileName !== null && (
                  <span className="file-chip" title={fileName}>
                    <span className="file-chip__name">{fileName}</span>
                    <Tip text="Remove the uploaded file and go back to the example data.">
                      <button
                        type="button"
                        className="file-chip__close"
                        aria-label="Remove uploaded file and return to sample data"
                        onClick={handleRemove}
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                    </Tip>
                  </span>
                )}
              </div>
              {sampleHint !== null && (
                <p className="sample-hint">
                  Until you upload your own file, the dashboard shows{' '}
                  {sampleHint === 'example' ? (
                    <Tip text="Open the source file in a new tab.">
                      <a
                        className="sample-hint__link"
                        href="https://drive.google.com/file/d/1UdHrMXWLSRPs6YE9f7pdg8ISymGvMR9u/view"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        example data
                      </a>
                    </Tip>
                  ) : (
                    'the bundled sample data'
                  )}
                  .
                </p>
              )}
            </div>
            {message !== null && (
              <p role="alert" className="alert">
                <span className="alert__text">{message}</span>
                <button
                  type="button"
                  className="alert__dismiss"
                  aria-label="Dismiss message"
                  onClick={dismiss}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </p>
            )}
            {reading ? (
              <p className="status">Reading file...</p>
            ) : sampleLoading ? (
              <p className="status">Loading data...</p>
            ) : null}
            {rows !== null && <Dashboard key={version} rows={rows} />}
          </>
        )}
      </main>
    </>
  )
}

export default App
