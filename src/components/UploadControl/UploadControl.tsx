import { useState } from 'react'
import type { ChangeEvent, DragEvent, Ref } from 'react'
import { Tip } from '@/components/Tip'

interface UploadControlProps {
  onFiles: (files: File[]) => void
  inputRef?: Ref<HTMLInputElement>
}

export function UploadControl({ onFiles, inputRef }: UploadControlProps) {
  const [dragging, setDragging] = useState(false)

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const files = Array.from(input.files ?? [])
    input.value = ''
    onFiles(files)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setDragging(false)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    onFiles(Array.from(event.dataTransfer.files))
  }

  return (
    <div
      className={dragging ? 'drop-zone drop-zone--active' : 'drop-zone'}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Tip text="Choose a CSV file with A/B test results to analyse instead of the example data.">
        <label className="upload-button">
          Upload CSV
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="visually-hidden"
            onChange={handleChange}
          />
        </label>
      </Tip>
      <span className="drop-zone__hint">
        {dragging ? 'Drop to upload' : 'or drop a CSV file here'}
      </span>
    </div>
  )
}
