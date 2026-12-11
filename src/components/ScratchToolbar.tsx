import type { Tool } from '../lib/ink'

const TOOLS: { id: Tool; label: string; title: string }[] = [
  { id: 'black', label: '●', title: 'Black pen' },
  { id: 'blue', label: '●', title: 'Blue pen' },
  { id: 'red', label: '●', title: 'Red pen' },
  { id: 'highlight', label: '▬', title: 'Highlighter' },
  { id: 'erase', label: '⌫', title: 'Eraser (rubs out whole strokes)' },
]

/** The pens, eraser, undo/redo, Clear, "Draw with finger" and Done buttons above the writing area. */
export function ScratchToolbar({ tool, setTool, canUndo, canRedo, undo, redo, canClear, clear, finger, setFinger, onDone }: {
  tool: Tool
  setTool: (tool: Tool) => void
  canUndo: boolean
  canRedo: boolean
  undo: () => void
  redo: () => void
  canClear: boolean
  clear: () => void
  finger: boolean
  setFinger: (on: boolean) => void
  onDone: () => void
}) {
  return (
  <div className="scratch-tools" role="toolbar" aria-label="Writing tools">
    {TOOLS.map((t) => (
      <button key={t.id} type="button" title={t.title} aria-label={t.title} aria-pressed={tool === t.id}
        className={`tool tool-${t.id} ${tool === t.id ? 'on' : ''}`} onClick={() => setTool(t.id)}>{t.label}</button>
    ))}
    <span className="tool-sep" />
    <button type="button" className="tool" title="Undo" aria-label="Undo" disabled={!canUndo} onClick={undo}>↶</button>
    <button type="button" className="tool" title="Redo" aria-label="Redo" disabled={!canRedo} onClick={redo}>↷</button>
    <button type="button" className="tool text" onClick={clear} disabled={!canClear}>Clear</button>
    <label className="tool-finger">
      <input type="checkbox" checked={finger} onChange={(e) => setFinger(e.target.checked)} /> Draw with finger
    </label>
    <span className="spacer" />
    <button type="button" className="primary" onClick={onDone}>Done</button>
  </div>
  )
}
