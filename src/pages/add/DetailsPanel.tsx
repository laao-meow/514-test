import { ExamToggle } from '../../components/ExamToggle'
import { MultiCategoryPicker } from '../../components/MultiCategoryPicker'
import { digitsOnly, formatSecs } from '../../lib/format'

/** The side panel: paper name, question number, marks, type, topics and Save. */
export function DetailsPanel(props: {
  prefix: string
  onPrefix: (text: string) => void
  number: string
  onNumber: (text: string) => void
  marks: string
  onMarks: (text: string) => void
  official: boolean
  onOfficial: (official: boolean) => void
  subjectId: string
  subcategoryIds: string[]
  onTopics: (subjectId: string, subcategoryIds: string[]) => void
  label: string
  problems: string[]
  busy: boolean
  onSave: () => void
  hasBoxes: boolean
  onClearBoxes: () => void
  message?: { kind: 'ok' | 'error'; text: string }
}) {
  const { prefix, onPrefix, number, onNumber, marks, onMarks, official, onOfficial, subjectId, subcategoryIds, onTopics, label, problems, busy, onSave, hasBoxes, onClearBoxes, message } = props
  return (
    <aside className="card add-side">
      <h2>Question details</h2>
      <label>
        <span>Paper name</span>
        <input value={prefix} onChange={(e) => onPrefix(e.target.value)} placeholder="e.g. June 2023 Paper 1" />
      </label>
      <div className="row">
        <label>
          <span>Question no.</span>
          <input value={number} onChange={(e) => onNumber(e.target.value)} inputMode="numeric" />
        </label>
        {official && (
          <label>
            <span>Total marks</span>
            <input value={marks} onChange={(e) => onMarks(digitsOnly(e.target.value))} inputMode="numeric" placeholder="e.g. 6" />
          </label>
        )}
      </div>
      {official && Number(marks) > 0 && <p className="muted small">Time allowed: {formatSecs(Number(marks) * 45)}</p>}
      <ExamToggle value={official} onChange={onOfficial} />
      {!official && <p className="muted small">Non official questions have no marks or timer: in Practice you just mark them correct or incorrect.</p>}
      <MultiCategoryPicker
        subjectId={subjectId}
        subcategoryIds={subcategoryIds}
        onChange={onTopics}
      />
      <p className="muted small">Saving as: <strong>{label || 'Untitled question'}</strong> ({official ? 'Exam' : 'Non official'})</p>
      {problems.length > 0 && <p className="muted small">To save: {problems.join(', ')}.</p>}
      <button className="primary block" disabled={busy || problems.length > 0} onClick={onSave}>
        {busy ? 'Saving…' : 'Save question'}
      </button>
      {hasBoxes && (
        <button className="ghost block" onClick={onClearBoxes}>
          Clear boxes
        </button>
      )}
      {message && <p className={message.kind === 'ok' ? 'success' : 'error'}>{message.text}</p>}
    </aside>
  )
}
