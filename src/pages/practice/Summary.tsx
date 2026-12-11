import { formatSecs, percent } from '../../lib/format'
import { go } from '../../lib/router'
import type { SessionTotals } from './session'

/** Shown after ending a session. */
export function Summary({ totals, note, onDone }: { totals: SessionTotals; note?: string; onDone: () => void }) {
  return (
    <div className="stack narrow">
      <h1>Session finished</h1>
      {note && <p className="notice">🔁 {note}</p>}
      <div className="card summary-grid">
        <div><strong>{totals.count}</strong><span>questions</span></div>
        <div><strong>{totals.scored}/{totals.available}</strong><span>marks ({percent(totals.scored, totals.available)}%)</span></div>
        {!!totals.nonCount && <div><strong>{totals.correct ?? 0}/{totals.nonCount}</strong><span>non official correct</span></div>}
        <div><strong>{formatSecs(totals.seconds)}</strong><span>time</span></div>
      </div>
      <div className="row-buttons">
        <button className="primary" onClick={onDone}>Practise again</button>
        {note && <button onClick={() => go('review')}>Spaced repetition</button>}
        <button onClick={() => go('home')}>Home</button>
      </div>
    </div>
  )
}
