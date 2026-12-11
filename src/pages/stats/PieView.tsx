import { Legend, Pie } from '../../components/Pie'
import { SERIES, TRACK, foldSlices, type Slice } from '../../lib/pie'
import type { Subcategory, Subject } from '../../db'
import { formatDuration } from '../../lib/format'
import type { Agg } from '../../lib/stats'
import { PIE_MODES, pct, perMark, type PieMode } from './shared'

/** One pie per subject; tapping one opens its breakdown. */
export function PieGrid({ mode, subjects, subsOf, subcats, bySubject, bySub, onOpen }: {
  mode: PieMode
  subjects: Subject[]
  subsOf: (s: Subject) => Subcategory[]
  subcats: Subcategory[]
  bySubject: Map<string, Agg>
  bySub: Map<string, Agg>
  onOpen: (subjectId: string) => void
}) {
  return (
    <>
      <p className="muted small">{PIE_MODES.find((m) => m.id === mode)!.hint} Tap a subject for its subcategories.</p>
      <div className="pie-grid">
        {subjects.map((s) => {
          const a = bySubject.get(s.id)!
          const slices = subjectSlices(mode, a, subsOf(s), subcats, bySub)
          return (
            <button key={s.id} className="card pie-card" onClick={() => onOpen(s.id)}>
              <h2>{s.name}</h2>
              <Pie
                slices={slices}
                label={`${s.name}: ${PIE_MODES.find((m) => m.id === mode)!.label}`}
                center={mode === 'scored' ? `${pct(a)}%` : String(mode === 'practice' ? a.attempted : a.attempted - a.scored)}
                sub={mode === 'scored' ? `${a.scored}/${a.attempted}` : mode === 'practice' ? 'marks attempted' : 'marks lost'}
              />
              {mode !== 'scored' && <Legend slices={slices} />}
            </button>
          )
        })}
      </div>
    </>
  )
}

/** A subcategory's colour: its fixed slot within the subject (alphabetical order), never its rank. */
function subColor(sub: Subcategory, allSubs: Subcategory[]) {
  const siblings = allSubs.filter((c) => c.subjectId === sub.subjectId)
  const slot = siblings.findIndex((c) => c.id === sub.id)
  return slot >= 0 && slot < SERIES.length ? SERIES[slot] : '#9ca3af'
}

function scoredSlices(agg: Agg): Slice[] {
  return [
    { key: 'scored', label: 'Scored', value: agg.scored, color: SERIES[0], detail: `${agg.scored} marks` },
    { key: 'lost', label: 'Lost', value: agg.attempted - agg.scored, color: TRACK, detail: `${agg.attempted - agg.scored} marks` },
  ]
}

function subjectSlices(mode: PieMode, subjectAgg: Agg, subs: Subcategory[], allSubs: Subcategory[], bySub: Map<string, Agg>): Slice[] {
  if (mode === 'scored') return scoredSlices(subjectAgg)
  return foldSlices(subs.map((sub) => {
    const subAgg = bySub.get(sub.id)!
    const marks = mode === 'practice' ? subAgg.attemptedShare : subAgg.lostShare
    return { key: sub.id, label: sub.name, value: marks, color: subColor(sub, allSubs), detail: `${round1(marks)} marks` }
  }))
}

export function Breakdown({ mode, subject, subs, allSubs, bySub, agg }: {
  mode: PieMode
  subject: Subject
  subs: Subcategory[]
  allSubs: Subcategory[]
  bySub: Map<string, Agg>
  agg: Agg
}) {
  if (!subs.length) return <p className="muted">No subcategory data in this period.</p>
  if (mode === 'scored') {
    return (
      <div className="pie-grid small-pies">
        {subs.map((c) => {
          const a = bySub.get(c.id)!
          return (
            <div key={c.id} className="pie-cell">
              <Pie slices={scoredSlices(a)} size={130} label={`${c.name}: ${pct(a)}% scored`} center={`${pct(a)}%`} sub={`${a.scored}/${a.attempted}`} />
              <strong>{c.name}</strong>
              <span className="muted small">{a.examAttempted ? `${Math.round(perMark(a))}s per mark · ` : ''}{formatDuration(a.seconds)}</span>
            </div>
          )
        })}
      </div>
    )
  }
  const slices = subjectSlices(mode, agg, subs, allSubs, bySub)
  const lost = agg.attempted - agg.scored
  return (
    <div className="breakdown">
      <Pie
        slices={slices}
        size={220}
        label={`${subject.name} by subcategory`}
        center={String(mode === 'practice' ? agg.attempted : lost)}
        sub={mode === 'practice' ? 'marks attempted' : 'marks lost'}
      />
      <Legend slices={slices} />
      {mode === 'lost' && lost === 0 && <p className="muted">No marks lost in this period. 🎉</p>}
      <p className="muted small">Questions with several subcategories have their marks split evenly between them here, so the slices add up to the subject total.</p>
    </div>
  )
}

const round1 = (n: number) => Math.round(n * 10) / 10
