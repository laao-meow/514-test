import { formatDuration } from '../../lib/format'
import type { Agg } from '../../lib/stats'
import type { Subcategory, Subject } from '../../db'
import { TARGET_PER_MARK, pct, perMark } from './shared'

/** Marks, %, time per mark and total time per subject; tap a subject to show its subcategories. */
export function StatsTable({ subjects, subsOf, bySubject, bySub, expanded, toggle }: {
  subjects: Subject[]
  subsOf: (s: Subject) => Subcategory[]
  bySubject: Map<string, Agg>
  bySub: Map<string, Agg>
  expanded: Set<string>
  toggle: (subjectId: string) => void
}) {
  return (
    <div className="card table-card">
      <table className="stats-table">
        <thead>
          <tr>
            <th>Subject / subcategory</th>
            <th className="num">Marks</th>
            <th className="meter-col">%</th>
            <th className="num">Per mark</th>
            <th className="num">Time</th>
          </tr>
        </thead>
        <tbody>
          {subjects.map((s) => {
            const a = bySubject.get(s.id)!
            const open = expanded.has(s.id)
            return [
              <tr key={s.id} className="subject-row" onClick={() => toggle(s.id)} aria-expanded={open}>
                <td>
                  <span className="caret">{open ? '▾' : '▸'}</span>
                  <span className="dot" style={{ '--c': s.color } as React.CSSProperties} />
                  {s.name}
                </td>
                <StatCells agg={a} />
              </tr>,
              ...(open ? subsOf(s).map((c) => (
                <tr key={c.id} className="sub-row">
                  <td>{c.name}</td>
                  <StatCells agg={bySub.get(c.id)!} />
                </tr>
              )) : []),
            ]
          })}
        </tbody>
      </table>
      <p className="muted small table-note">
        Tap a subject to see its subcategories. A question tagged with several subcategories counts fully in each of them.
        Per mark is time taken ÷ marks attempted on Exam questions; the target is {TARGET_PER_MARK}s.
      </p>
    </div>
  )
}

/** The Marks, %, Per mark and Time cells of one row. */
function StatCells({ agg }: { agg: Agg }) {
  const scoredPct = pct(agg)
  const secsPerMark = perMark(agg)
  return (
    <>
      <td className="num">{agg.scored}/{agg.attempted}</td>
      <td className="meter-col">
        <span className="meter" title={`${scoredPct}% scored`}><span style={{ width: `${scoredPct}%` }} /></span>
        <span className="meter-num">{scoredPct}%</span>
      </td>
      {agg.examAttempted ? (
        <td className={`num ${secsPerMark > TARGET_PER_MARK ? 'slow' : ''}`} title={secsPerMark > TARGET_PER_MARK ? 'Slower than 45s per mark' : 'Within 45s per mark'}>
          {Math.round(secsPerMark)}s{secsPerMark > TARGET_PER_MARK ? ' ▲' : ''}
        </td>
      ) : <td className="num muted" title="No Exam questions">—</td>}
      <td className="num">{formatDuration(agg.seconds)}</td>
    </>
  )
}
