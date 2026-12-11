import type { SourceDoc } from '../../db'
import { plural } from '../../lib/format'

export type Mode = 'question' | 'scheme'

/** Step tabs (question / mark scheme), the file picker, Upload, Remove file and the draw/scroll toggle. */
export function AddToolbar({ mode, onMode, questionBoxes, schemeBoxes, sources, chosenFileId, onChooseFile, busy, onUpload, canRemove, onRemoveFile, drawOn, onToggleDraw }: {
  mode: Mode
  onMode: (mode: Mode) => void
  questionBoxes: number
  schemeBoxes: number
  sources: SourceDoc[]
  chosenFileId: string
  onChooseFile: (id: string) => void
  busy: boolean
  onUpload: (files: FileList | null) => void
  canRemove: boolean
  onRemoveFile: () => void
  drawOn: boolean
  onToggleDraw: () => void
}) {
  return (
    <div className="card add-toolbar">
      <div className="steps" role="tablist">
        <button role="tab" aria-selected={mode === 'question'} className={mode === 'question' ? 'step active q' : 'step'} onClick={() => onMode('question')}>
          1. Question <span className="count">{questionBoxes}</span>
        </button>
        <button role="tab" aria-selected={mode === 'scheme'} className={mode === 'scheme' ? 'step active s' : 'step'} onClick={() => onMode('scheme')}>
          2. Mark scheme <span className="count">{schemeBoxes}</span>
        </button>
      </div>
      <div className="toolbar-row">
        <label className="grow">
          <span>{mode === 'question' ? 'Question paper' : 'Mark scheme file'}</span>
          <select
            value={chosenFileId}
            onChange={(e) => onChooseFile(e.target.value)}
          >
            <option value="">{sources.length ? 'Choose a file…' : 'Upload a file first'}</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.kind === 'pdf' ? plural(s.pageCount, 'page') : 'image'})
              </option>
            ))}
          </select>
        </label>
        <label className="btn primary upload-btn">
          {busy ? 'Working…' : 'Upload PDFs / images'}
          <input type="file" multiple accept="application/pdf,image/*" hidden disabled={busy} onChange={(e) => {
            onUpload(e.target.files)
            e.target.value = ''
          }} />
        </label>
        {canRemove && (
          <button className="ghost" onClick={onRemoveFile} title="Remove this file from the device">
            Remove file
          </button>
        )}
      </div>
      <div className="toolbar-row hint">
        <button className={drawOn ? 'toggle on' : 'toggle'} onClick={onToggleDraw}>
          {drawOn ? '✏️ Drawing boxes' : '✋ Scrolling'}
        </button>
        <span className="muted">
          {mode === 'question'
            ? 'Drag a box around the whole question (all parts). Use several boxes if it runs over pages.'
            : 'Now drag a box around the matching mark scheme answer.'}
        </span>
      </div>
    </div>
  )
}
