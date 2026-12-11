import { useState } from 'react'
import { updateRecord, type Question } from '../../db'
import { digitsOnly, formatSecs, isValidMarks } from '../../lib/format'

/** The card under the mark scheme where the user scores themselves, then saves. */
export function MarkingCard({ question, exam, timed, allowed, secondsTaken, score, onScore, busy, onSave, aiNote }: {
  question: Question
  exam: boolean
  timed: boolean
  allowed: number
  secondsTaken: number
  score?: number
  onScore: (score: number) => void
  busy: boolean
  onSave: () => void
  aiNote?: string
}) {
  return (
    <div className="card stack tight sticky-actions">
      {aiNote && <p className="small ai-note">{aiNote}</p>}
      {!exam ? (
        <>
          <h2>Did you get it right?</h2>
          <div className="mark-buttons correct-buttons">
            <button className={score === 1 ? 'on' : ''} aria-pressed={score === 1} onClick={() => onScore(1)}>✓ Correct</button>
            <button className={score === 0 ? 'on' : ''} aria-pressed={score === 0} onClick={() => onScore(0)}>✗ Incorrect</button>
          </div>
        </>
      ) : !timed ? (
        <MarksNeeded question={question} />
      ) : (
        <>
          <div className="row-buttons">
            <h2>How many marks did you get?</h2>
            <span className="spacer" />
            <span className="muted small">
              Time: {formatSecs(secondsTaken)}
              {secondsTaken > allowed && ` (${formatSecs(secondsTaken - allowed)} over)`}
            </span>
          </div>
          <MarkInput max={question.marks} value={score} onChange={onScore} />
        </>
      )}
      <button className="primary block big" disabled={score === undefined || busy} onClick={onSave}>
        Save & next question
      </button>
    </div>
  )
}

/** An Exam question with no marks yet (it was added as Non official): ask for them before it can be marked. */
function MarksNeeded({ question }: { question: Question }) {
  const [marks, setMarks] = useState('')
  const total = Number(marks)
  return (
    <>
      <h2>This question has no marks yet</h2>
      <p className="muted small">Enter its total marks to save it as an Exam question, or switch it back to Non official above.</p>
      <div className="row-buttons">
        <input aria-label="Total marks" value={marks} inputMode="numeric" placeholder="e.g. 6" onChange={(e) => setMarks(digitsOnly(e.target.value))} />
        <button disabled={!isValidMarks(total)} onClick={() => updateRecord('questions', question.id, { marks: total })}>Save marks</button>
      </div>
    </>
  )
}

/** One button per possible score (0..max), or a number box for questions worth more than 20 marks. */
function MarkInput({ max, value, onChange }: { max: number; value?: number; onChange: (score: number) => void }) {
  if (max <= 20) {
    return (
      <div className="mark-buttons">
        {Array.from({ length: max + 1 }, (_, mark) => (
          <button key={mark} className={value === mark ? 'on' : ''} aria-pressed={value === mark} onClick={() => onChange(mark)}>
            {mark}
          </button>
        ))}
      </div>
    )
  }
  return (
    <label>
      <span>Marks (0–{max})</span>
      <input
        inputMode="numeric"
        value={value ?? ''}
        onChange={(e) => {
          const typed = Number(digitsOnly(e.target.value))
          if (e.target.value === '') return
          onChange(Math.min(max, typed))
        }}
      />
    </label>
  )
}
