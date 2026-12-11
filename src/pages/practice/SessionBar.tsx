import { useEffect, useRef } from 'react'
import { clock, plural } from '../../lib/format'

/** The sticky bar at the top of a question: name, marks or type, timer and Pause / End. */
export function SessionBar({ label, detail, marks, timed, exam, allowed, elapsed, paused, showPause, onPause, onResume, onEnd, endLabel = 'End' }: {
  label: string
  /** Topics, shown once the answer is revealed ('' before then). */
  detail: string
  marks: number
  timed: boolean
  exam: boolean
  /** Seconds allowed and seconds used so far. */
  allowed: number
  elapsed: number
  paused: boolean
  showPause: boolean
  onPause: () => void
  onResume: () => void
  onEnd: () => void
  endLabel?: string
}) {
  const remaining = allowed - elapsed
  const over = timed && remaining < 0
  const progress = timed ? Math.min(1, elapsed / allowed) : 0

  // Tell the writing toolbar how tall this bar is, so it can stick just below it.
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const update = () => document.documentElement.style.setProperty('--session-bar-h', `${(parseFloat(getComputedStyle(el).top) || 0) + el.offsetHeight}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    window.addEventListener('resize', update)
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  })

  return (
    <div className="card session-bar" ref={bar}>
      <div className="session-info">
        <strong>{label}</strong>
        <span className="muted small">
          {/* Topics stay hidden until the answer is shown, so they don't give away what the question is about. */}
          {detail ? `${detail} · ` : ''}
          {timed ? plural(marks, 'mark') : exam ? 'Exam' : 'Non official · no timer'}
        </span>
      </div>
      {timed ? (
        <div className={`timer ${over ? 'over' : ''} ${paused ? 'paused' : ''}`} aria-live="off">
          {over ? `+${clock(-remaining)}` : clock(Math.ceil(remaining))}
          <span className="timer-sub">{over ? 'over time' : `of ${clock(allowed)}`}</span>
        </div>
      ) : <span className={`untimed ${paused ? 'paused' : ''}`}>{paused ? 'Paused' : ''}</span>}
      <div className="session-actions">
        {showPause && (
          paused
            ? <button className="primary" onClick={onResume}>▶ Resume</button>
            : <button onClick={onPause}>❚❚ Pause</button>
        )}
        <button className={endLabel === 'End' ? 'ghost' : 'primary'} onClick={onEnd}>{endLabel}</button>
      </div>
      {timed && <div className={`timer-bar ${over ? 'over' : ''}`}><span style={{ width: `${progress * 100}%` }} /></div>}
    </div>
  )
}
