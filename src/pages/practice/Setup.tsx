import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { MultiCategoryPicker } from '../../components/MultiCategoryPicker'
import { Switch } from '../../components/Switch'
import { db, type KindFilter } from '../../db'
import { plural } from '../../lib/format'
import { useStoredFlag } from '../../lib/storage'
import { subcategoryPool } from '../../lib/weighting'
import { loadPool, pickNext, type Active } from './session'

/** The Practice start screen: choose a subject and topics, then Start. */
export function Setup({ onStart }: { onStart: (active: Active) => void }) {
  const [subjectId, setSubjectId] = useState(() => localStorage.getItem('qb.lastSubject') ?? '')
  const [picked, setPicked] = useState<string[]>([])
  // Off = Exam questions only. Remembered between visits.
  const [includeNon, setIncludeNon] = useStoredFlag('qb.includeNonOfficial', true)
  const kind: KindFilter = includeNon ? 'all' : 'exam'
  const [error, setError] = useState<string>()

  const info = useLiveQuery(async () => {
    if (!subjectId || !(await db.subjects.get(subjectId))) return undefined
    const { subcats, subcategoryIds, questions, attempts, settings } = await loadPool(subjectId, picked, kind)
    const pool = subcategoryPool(subcategoryIds, questions, attempts, settings)
    return { subcats, pool, questionCount: questions.length }
  }, [subjectId, picked.join(), kind])

  const start = async () => {
    setError(undefined)
    const first = await pickNext(subjectId, picked, [], kind)
    if (!first) return setError('There are no questions in that selection yet.')
    localStorage.setItem('qb.lastSubject', subjectId)
    onStart({
      subjectId,
      picked,
      kind,
      questionId: first.id,
      phase: 'question',
      elapsedMs: 0,
      runningSince: Date.now(),
      recent: [first.id],
      totals: { count: 0, scored: 0, available: 0, seconds: 0 },
    })
  }

  const subcatName = (id: string) => info?.subcats.find((s) => s.id === id)?.name ?? '—'

  return (
    <div className="stack narrow">
      <h1>Practice</h1>
      <div className="card stack">
        <MultiCategoryPicker
          subjectId={subjectId}
          subcategoryIds={picked}
          allowCreate={false}
          searchable
          emptyHint="None picked: questions come from every subcategory of this subject."
          onChange={(subject, subcats) => {
            setSubjectId(subject)
            setPicked(subcats)
          }}
        />
        <Switch label="Include non official questions" checked={includeNon} onChange={setIncludeNon} />
        {!includeNon && <p className="muted small">Exam questions only.</p>}
        {info && (
          <p className="muted small">
            {plural(info.questionCount, 'question')} available.
          </p>
        )}
        <button className="primary block big" disabled={!subjectId || !info?.questionCount} onClick={start}>
          Start
        </button>
        {error && <p className="error">{error}</p>}
      </div>
      {info && info.pool.length > 1 && (
        <div className="card stack tight">
          <h2>What comes up next</h2>
          <p className="muted small">Chance each subcategory is picked, based on your marks and timing so far.</p>
          {[...info.pool].sort((a, b) => b.chance - a.chance).map((entry) => (
            <div key={entry.subcategoryId} className="bar-row">
              <span className="bar-label">{subcatName(entry.subcategoryId)}</span>
              <span className="bar"><span style={{ width: `${entry.chance * 100}%` }} /></span>
              <span className="bar-num">{Math.round(entry.chance * 100)}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
