import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { SCRATCH_KEY, paintStroke, renderWriting, type Stroke, type Tool } from '../lib/ink'
import { readJson, useStoredFlag } from '../lib/storage'
import { ScratchToolbar } from './ScratchToolbar'
import { ImageStack } from './StoredImage'

/**
 * Pencil writing over a question plus blank working space below it.
 * Apple Pencil (and a mouse) writes; a finger scrolls unless "Draw with finger" is on.
 * Points are stored as fractions of the area's width, so writing stays in place if the
 * screen size changes. The writing survives reloads (kept in localStorage per question).
 */

interface Saved {
  questionId: string
  strokes: Stroke[]
  pages: number
}

const PAGE = 0.75 // blank space added per "page", as a fraction of the width
const MAX_CANVAS_PIXELS = 15_000_000 // iPad Safari refuses canvases much bigger than ~16.7M pixels

function load(questionId: string): Saved {
  const saved = readJson<Saved>(SCRATCH_KEY)
  return saved?.questionId === questionId ? saved : { questionId, strokes: [], pages: 1 }
}

export interface ScratchHandle {
  /** A picture of the question with the writing on it (null if nothing was written). */
  exportImage(): Promise<Blob | null>
  hasWriting(): boolean
}

export function Scratchpad({ questionId, imageIds, writing, onWritingChange, handle }: {
  questionId: string
  imageIds: string[]
  writing: boolean
  onWritingChange: (on: boolean) => void
  handle: { current: ScratchHandle | null }
}) {
  const [saved, setSaved] = useState<Saved>(() => load(questionId))
  const [tool, setTool] = useState<Tool>('black')
  const [finger, setFinger] = useStoredFlag('qb.drawWithFinger', false)
  const [undoStack, setUndo] = useState<Stroke[][]>([])
  const [redoStack, setRedo] = useState<Stroke[][]>([])
  const area = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const currentStroke = useRef<Stroke | null>(null) // the stroke being drawn right now
  const strokesRef = useRef(saved.strokes) // always the latest strokes, for pointer handlers mid-stroke
  const frame = useRef(0)

  // A different question: start fresh (done during render so the old writing never flashes up).
  if (saved.questionId !== questionId) {
    setSaved(load(questionId))
    setUndo([])
    setRedo([])
  }
  useEffect(() => {
    strokesRef.current = saved.strokes
  }, [saved.strokes])

  const persist = (next: Saved) => {
    strokesRef.current = next.strokes
    setSaved(next)
    if (next.strokes.length || next.pages > 1) localStorage.setItem(SCRATCH_KEY, JSON.stringify(next))
    else localStorage.removeItem(SCRATCH_KEY)
  }
  const commit = (strokes: Stroke[]) => {
    const before = strokesRef.current
    setUndo((stack) => [...stack.slice(-99), before])
    setRedo([])
    persist({ ...saved, strokes })
  }

  /* ---------- drawing ---------- */

  const draw = () => {
    const canvasEl = canvas.current
    const areaEl = area.current
    if (!canvasEl || !areaEl) return
    const width = areaEl.clientWidth
    const height = areaEl.clientHeight
    // Sharp on Retina screens, but scaled down if the area is so tall the canvas would be too big for Safari.
    const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height)))
    if (canvasEl.width !== Math.round(width * scale) || canvasEl.height !== Math.round(height * scale)) {
      canvasEl.width = Math.round(width * scale)
      canvasEl.height = Math.round(height * scale)
      canvasEl.style.width = `${width}px`
      canvasEl.style.height = `${height}px`
    }
    const ctx = canvasEl.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const all = currentStroke.current ? [...strokesRef.current, currentStroke.current] : strokesRef.current
    for (const stroke of all) paintStroke(ctx, stroke, width)
  }
  const redraw = () => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(draw)
  }

  useEffect(redraw, [saved])
  useEffect(() => {
    const areaEl = area.current
    if (!areaEl) return
    const observer = new ResizeObserver(redraw)
    observer.observe(areaEl)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // iPad: stop the Pencil from scrolling the page (fingers still scroll).
  useEffect(() => {
    const canvasEl = canvas.current
    if (!canvasEl) return
    const stop = (e: TouchEvent) => {
      if (!writing) return
      const touch = e.touches[0] as Touch & { touchType?: string }
      if (finger || touch?.touchType === 'stylus') e.preventDefault()
    }
    canvasEl.addEventListener('touchstart', stop, { passive: false })
    canvasEl.addEventListener('touchmove', stop, { passive: false })
    return () => {
      canvasEl.removeEventListener('touchstart', stop)
      canvasEl.removeEventListener('touchmove', stop)
    }
  }, [writing, finger])

  const canDraw = (e: React.PointerEvent) => writing && (e.pointerType !== 'touch' || finger)
  const point = (e: { clientX: number; clientY: number; pressure: number; pointerType: string }): [number, number, number] => {
    const box = area.current!.getBoundingClientRect()
    const pressure = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5
    return [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.width, pressure]
  }
  /** Rub out every stroke that passes near this point. */
  const eraseAt = ([px, py]: [number, number, number]) => {
    const radius = 0.015
    const kept = strokesRef.current.filter((stroke) => !stroke.pts.some(([x, y]) => Math.hypot(x - px, y - py) < radius))
    if (kept.length !== strokesRef.current.length) {
      strokesRef.current = kept
      setSaved((cur) => ({ ...cur, strokes: kept }))
    }
  }
  const eraseStart = useRef<Stroke[] | null>(null)

  const onDown = (e: React.PointerEvent) => {
    if (!canDraw(e)) return
    e.preventDefault()
    try { canvas.current!.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
    if (tool === 'erase') {
      eraseStart.current = strokesRef.current
      eraseAt(point(e))
      return
    }
    currentStroke.current = { tool, pts: [point(e)] }
    redraw()
  }
  const onMove = (e: React.PointerEvent) => {
    if (!currentStroke.current && !eraseStart.current) return
    e.preventDefault()
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]
    // Use every sample the Pencil sent since the last frame, for smoother lines.
    for (const sample of events.length ? events : [e.nativeEvent]) {
      const at = point(sample)
      if (eraseStart.current) eraseAt(at)
      else currentStroke.current!.pts.push(at)
    }
    redraw()
  }
  const onUp = () => {
    if (eraseStart.current) {
      const before = eraseStart.current
      eraseStart.current = null
      if (before.length !== strokesRef.current.length) {
        setUndo((stack) => [...stack.slice(-99), before])
        setRedo([])
        persist({ ...saved, strokes: strokesRef.current })
      }
      return
    }
    const finished = currentStroke.current
    currentStroke.current = null
    if (finished) commit([...strokesRef.current, finished])
  }

  const undo = () => {
    const prev = undoStack[undoStack.length - 1]
    if (!prev) return
    setUndo(undoStack.slice(0, -1))
    setRedo([...redoStack, saved.strokes])
    persist({ ...saved, strokes: prev })
  }
  const redo = () => {
    const next = redoStack[redoStack.length - 1]
    if (!next) return
    setRedo(redoStack.slice(0, -1))
    setUndo([...undoStack, saved.strokes])
    persist({ ...saved, strokes: next })
  }
  const clear = () => {
    if (!saved.strokes.length || !confirm('Clear all your writing on this question?')) return
    commit([])
  }

  // For saving mistakes: whether anything was written, and a picture of it.
  useImperativeHandle(handle, () => ({
    hasWriting: () => strokesRef.current.length > 0,
    exportImage: async () => (area.current ? renderWriting(area.current, imageIds, strokesRef.current) : null),
  }), [imageIds])

  const showSpace = writing || saved.strokes.length > 0 || saved.pages > 1


  return (
    <div className="scratch">
      {writing ? (
        <ScratchToolbar
          tool={tool}
          setTool={setTool}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          undo={undo}
          redo={redo}
          canClear={saved.strokes.length > 0}
          clear={clear}
          finger={finger}
          setFinger={setFinger}
          onDone={() => onWritingChange(false)}
        />
      ) : (
        <div className="row-buttons scratch-off">
          <button type="button" onClick={() => onWritingChange(true)}>✏️ Write</button>
          {saved.strokes.length > 0 && <span className="muted small">Your writing is kept until you move on.</span>}
        </div>
      )}
      <div ref={area} className={`scratch-area ${writing ? 'writing' : ''} ${writing && finger ? 'finger' : ''}`}>
        <ImageStack ids={imageIds} label="Question" />
        {showSpace && (
          <div className="scratch-space" style={{ paddingBottom: `${saved.pages * PAGE * 100}%` }} aria-label="Working space" />
        )}
        <canvas
          ref={canvas}
          className="scratch-canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      </div>
      {writing && (
        <button type="button" className="block" onClick={() => persist({ ...saved, pages: saved.pages + 1 })}>+ More space</button>
      )}
    </div>
  )
}
