import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { CategoryPicker } from '../components/CategoryPicker'
import { ExamBadge } from '../components/ExamToggle'
import { StoredImage } from '../components/StoredImage'
import { KIND_LABELS, db, isExam, live, matchesKind, updateRecord, type KindFilter, type Question } from '../db'
import { plural } from '../lib/format'
import { go } from '../lib/router'
import { QuestionDetail } from './library/QuestionDetail'
import { markLine } from '../lib/format'

/** Cards shown at once; more load on request so big banks stay quick on phones. */
const PAGE = 60

export function Library() {
  const [subjectId, setSubjectId] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Question>()
  const [limit, setLimit] = useState(PAGE)
  const [kind, setKind] = useState<KindFilter>('all')
  // Select mode: tap cards to tick them, then mark them all as Exam / Non official at once.
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)

  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? []
  const subcats = useLiveQuery(() => db.subcategories.toArray(), []) ?? []
  const questions = useLiveQuery(async () => {
    let rows = await db.questions.toArray()
    rows = live(rows)
    if (subjectId) rows = rows.filter((q) => q.subjectId === subjectId)
    if (subcategoryId) rows = rows.filter((q) => q.subcategoryIds.includes(subcategoryId))
    return rows.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  }, [subjectId, subcategoryId])

  const nameOf = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? '—'
  const colorOf = (id: string) => subjects.find((s) => s.id === id)?.color ?? '#888'
  const shown = (questions ?? []).filter(
    (q) => q.label.toLowerCase().includes(search.toLowerCase()) && matchesKind(q, kind),
  )
  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const markSelected = async (official: boolean) => {
    // Non official questions added without marks can't become Exam questions until they have some.
    const noMarks = official ? (questions ?? []).filter((q) => selected.has(q.id) && !(q.marks >= 1)) : []
    setBulkBusy(true)
    try {
      await db.transaction('rw', db.questions, async () => {
        for (const id of selected) if (!noMarks.some((q) => q.id === id)) await updateRecord('questions', id, { official })
      })
      stopSelecting()
      if (noMarks.length) {
        alert(`${noMarks.length} question${noMarks.length === 1 ? ' has' : 's have'} no marks yet, so ${noMarks.length === 1 ? 'it was' : 'they were'} left as Non official. Open ${noMarks.length === 1 ? 'it' : 'each one'}, tap Edit, choose Exam and enter the total marks.`)
      }
    } finally {
      setBulkBusy(false)
    }
  }
  const allShownSelected = shown.length > 0 && shown.every((q) => selected.has(q.id))
  const totalMarks = shown.reduce((n, q) => n + (isExam(q) ? q.marks : 0), 0)

  return (
    <div className="stack">
      <div className="card filters three">
        <CategoryPicker allowAll subjectId={subjectId} subcategoryId={subcategoryId} onChange={(s, c) => { setSubjectId(s); setSubcategoryId(c); setLimit(PAGE) }} />
        <label>
          <span>Search</span>
          <input value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }} placeholder="Paper or question number" />
        </label>
        <label>
          <span>Type</span>
          <select value={kind} onChange={(e) => { setKind(e.target.value as KindFilter); setLimit(PAGE) }}>
            {(Object.keys(KIND_LABELS) as KindFilter[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </select>
        </label>
      </div>
      {questions && !selecting && (
        <div className="bulk-bar">
          <p className="muted">{plural(shown.length, 'question')} · {plural(totalMarks, 'mark')}</p>
          <span className="spacer" />
          {shown.length > 0 && <button className="ghost" onClick={() => setSelecting(true)}>Select</button>}
        </div>
      )}
      {selecting && (
        <div className="card bulk-bar">
          <strong>{selected.size} selected</strong>
          <button className="ghost" onClick={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((q) => q.id)))}>
            {allShownSelected ? 'Clear' : `Select all ${shown.length}`}
          </button>
          <span className="spacer" />
          <button className="primary" disabled={!selected.size || bulkBusy} onClick={() => markSelected(true)}>Mark as Exam</button>
          <button disabled={!selected.size || bulkBusy} onClick={() => markSelected(false)}>Mark as Non official</button>
          <button className="ghost" onClick={stopSelecting}>Done</button>
        </div>
      )}
      {questions && !questions.length && (
        <div className="card empty">
          <p>No questions yet.</p>
          <button className="primary" onClick={() => go('add')}>Add questions</button>
        </div>
      )}
      <div className="q-grid">
        {shown.slice(0, limit).map((q) => (
          <div key={q.id} className="q-card-wrap">
          <button
            className={`q-card ${selecting && selected.has(q.id) ? 'selected' : ''}`}
            aria-pressed={selecting ? selected.has(q.id) : undefined}
            onClick={() => (selecting ? toggle(q.id) : setOpen(q))}
          >
            <div className="q-thumb">{q.questionImageIds[0] && <StoredImage id={q.questionImageIds[0]} />}</div>
            <div className="q-meta">
              <strong>{q.label}</strong>
              <ExamBadge official={isExam(q)} />
              <span className="chip" style={{ '--c': colorOf(q.subjectId) } as React.CSSProperties}>
                {nameOf(subjects, q.subjectId)} › {q.subcategoryIds.map((id) => nameOf(subcats, id)).join(', ')}
              </span>
              <span className="muted small">{markLine(q)}</span>
            </div>
          </button>
          {selecting && <span className={`q-check ${selected.has(q.id) ? 'on' : ''}`}>{selected.has(q.id) ? '✓' : ''}</span>}
          </div>
        ))}
      </div>
      {shown.length > limit && (
        <button className="block" onClick={() => setLimit((n) => n + PAGE)}>
          Show more ({shown.length - limit} left)
        </button>
      )}
      {open && <QuestionDetail question={open} onClose={() => setOpen(undefined)} />}
    </div>
  )
}
