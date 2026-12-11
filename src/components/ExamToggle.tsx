/** Two-button switch between "Exam" (official exam question) and "Non official". */
export function ExamToggle({ value, onChange, label = 'Type' }: { value: boolean; onChange: (official: boolean) => void; label?: string }) {
  return (
    <div className="seg-field">
      <span>{label}</span>
      <div className="seg" role="group" aria-label={label}>
        <button type="button" className={value ? 'on' : ''} aria-pressed={value} onClick={() => onChange(true)}>Exam</button>
        <button type="button" className={!value ? 'on' : ''} aria-pressed={!value} onClick={() => onChange(false)}>Non official</button>
      </div>
    </div>
  )
}

/** Small badge showing a question's type. */
export function ExamBadge({ official }: { official: boolean }) {
  return <span className={`exam-badge ${official ? 'exam' : 'non'}`}>{official ? 'Exam' : 'Non official'}</span>
}
