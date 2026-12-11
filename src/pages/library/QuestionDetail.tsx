import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { ExamBadge, ExamToggle } from '../../components/ExamToggle'
import { Modal } from '../../components/Modal'
import { MultiCategoryPicker } from '../../components/MultiCategoryPicker'
import { ImageStack, StoredImage } from '../../components/StoredImage'
import { db, deleteQuestion, isExam, live, updateRecord, type Question } from '../../db'
import { digitsOnly, isValidMarks, markLine } from '../../lib/format'

/** A question opened from the Library: view it, its mark scheme and past mistakes; edit or delete it. */
export function QuestionDetail({ question, onClose }: { question: Question; onClose: () => void }) {
  const q = useLiveQuery(() => db.questions.get(question.id), [question.id]) ?? question
  const [showScheme, setShowScheme] = useState(false)
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState(q.label)
  const [marks, setMarks] = useState(q.marks >= 1 ? String(q.marks) : '')
  const [subjectId, setSubjectId] = useState(q.subjectId)
  const [subcategoryIds, setSubcategoryIds] = useState(q.subcategoryIds)
  const [official, setOfficial] = useState(isExam(q))

  const marksNum = Number(marks)
  const marksOk = !official || isValidMarks(marksNum)
  const valid = label.trim() && marksOk && subjectId && subcategoryIds.length > 0

  const save = async () => {
    if (!valid) return
    // Non official questions keep any marks they had, in case they're switched back to Exam later.
    await updateRecord('questions', q.id, { label: label.trim(), marks: official ? marksNum : q.marks, subjectId, subcategoryIds, official })
    setEditing(false)
  }
  const remove = async () => {
    if (!confirm(`Delete “${q.label}”? Its past attempts stay in your stats.`)) return
    await deleteQuestion(q.id)
    onClose()
  }

  return (
    <Modal title={q.label} onClose={onClose} wide>
      {editing ? (
        <div className="stack">
          <label><span>Name</span><input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
          <ExamToggle value={official} onChange={setOfficial} />
          {official ? (
            <label><span>Total marks</span><input value={marks} inputMode="numeric" placeholder="e.g. 6" onChange={(e) => setMarks(digitsOnly(e.target.value))} /></label>
          ) : <p className="muted small">Non official questions have no marks or timer: you just mark them correct or incorrect.</p>}
          {!marksOk && <p className="muted small">Enter the total marks to save this as an Exam question.</p>}
          <MultiCategoryPicker subjectId={subjectId} subcategoryIds={subcategoryIds} onChange={(s, c) => { setSubjectId(s); setSubcategoryIds(c) }} />
          <div className="row-buttons">
            <button className="primary" disabled={!valid} onClick={save}>Save changes</button>
            <button className="ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row-buttons">
          <ExamBadge official={isExam(q)} />
          <span className="muted">{markLine(q)}</span>
          <span className="spacer" />
          <button className="ghost" onClick={() => { setOfficial(isExam(q)); setEditing(true) }}>Edit</button>
          <button className="ghost danger" onClick={remove}>Delete</button>
        </div>
      )}
      <ImageStack ids={q.questionImageIds} label="Question" />
      <PastMistakes question={q} />
      <button className="block" onClick={() => setShowScheme((s) => !s)}>
        {showScheme ? 'Hide mark scheme' : 'Show mark scheme'}
      </button>
      {showScheme && (
        <div className="scheme">
          <ImageStack ids={q.schemeImageIds} label="Mark scheme" />
        </div>
      )}
    </Modal>
  )
}

/** Mistakes on this question where Pencil writing was saved, newest first. */
function PastMistakes({ question }: { question: Question }) {
  const rows = useLiveQuery(
    async () => live(await db.attempts.where('questionId').equals(question.id).toArray()).filter((a) => a.workImageId).sort((a, b) => b.at - a.at),
    [question.id],
  )
  const [open, setOpen] = useState(false)
  if (!rows?.length) return null
  return (
    <div className="card stack tight">
      <button className="block" onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide' : 'Show'} your past mistakes ({rows.length})
      </button>
      {open && (
        <div className="past-mistakes">
          {rows.map((a) => (
            <div key={a.id} className="stack tight">
              <span className="muted small">
                {new Date(a.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} ·{' '}
                {a.official === false ? 'Incorrect' : `${a.marksScored}/${a.marksAvailable} marks`}
              </span>
              <StoredImage id={a.workImageId!} alt="Your writing on this question" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
