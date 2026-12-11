import { ExamToggle } from '../../components/ExamToggle'
import { isExam, live, updateRecord, type Question, type Subcategory } from '../../db'
import { bySpecOrder } from '../../lib/specPresets'

/** The question's type and topics, with buttons to remove a topic or add another (saved straight away). */
export function TopicEditor({ question, subcats }: { question: Question; subcats: Subcategory[] }) {
  const subjectSubcats = live(subcats).filter((s) => s.subjectId === question.subjectId).sort(bySpecOrder)
  const tagged = question.subcategoryIds.map((id) => subcats.find((s) => s.id === id)).filter((s): s is Subcategory => !!s)
  const untagged = subjectSubcats.filter((s) => !question.subcategoryIds.includes(s.id))
  const save = (ids: string[]) => updateRecord('questions', question.id, { subcategoryIds: ids })
  const onlyOne = question.subcategoryIds.length <= 1
  return (
    <div className="card stack tight">
      <ExamToggle label="Question type" value={isExam(question)} onChange={(official) => updateRecord('questions', question.id, { official })} />
      <h2>Topics</h2>
      <div className="topic-chips">
        {tagged.map((s) => (
          <span key={s.id} className="topic-chip">
            {s.name}
            <button
              type="button"
              disabled={onlyOne}
              title={onlyOne ? 'A question needs at least one topic' : `Remove “${s.name}”`}
              aria-label={`Remove topic ${s.name}`}
              onClick={() => save(question.subcategoryIds.filter((id) => id !== s.id))}
            >✕</button>
          </span>
        ))}
      </div>
      {untagged.length > 0 && (
        <select className="topic-add" value="" aria-label="Add a topic" onChange={(e) => e.target.value && save([...question.subcategoryIds, e.target.value])}>
          <option value="">+ Add a topic…</option>
          {untagged.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
    </div>
  )
}
