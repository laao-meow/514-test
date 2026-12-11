import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Scratchpad, type ScratchHandle } from '../../components/Scratchpad'
import { clearScratch } from '../../lib/ink'
import { ImageStack } from '../../components/StoredImage'
import { db, isExam } from '../../db'
import { useStoredFlag } from '../../lib/storage'
import { allowedSeconds } from '../../lib/weighting'
import { AiMarkPanel } from './AiMarkPanel'
import { MarkingCard } from './MarkingCard'
import { SessionBar } from './SessionBar'
import { TopicEditor } from './TopicEditor'
import { elapsedOf, pickNext, recordAttempt, type Active, type SessionTotals } from './session'

/** One question at a time: answer (timer running), show the mark scheme, score yourself, next. */
export function Session({ active, setActive, onEnd }: {
  active: Active
  setActive: (active: Active) => void
  onEnd: (totals: SessionTotals) => void
}) {
  const reviewTopic = useLiveQuery(async () => {
    const r = active.review ? await db.reviews.get(active.review) : undefined
    return r && (await db.subcategories.get(r.subcategoryId))?.name
  }, [active.review])
  const question = useLiveQuery(() => db.questions.get(active.questionId), [active.questionId])
  const subcats = useLiveQuery(() => db.subcategories.toArray(), []) ?? []
  const [, rerender] = useState(0)
  const [score, setScore] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [aiNote, setAiNote] = useState<string>()
  const scratch = useRef<ScratchHandle | null>(null)
  // Pencil writing on/off, remembered between questions and visits.
  const [writing, setWriting] = useStoredFlag('qb.writing', false)

  // Redraw the timer a few times a second while it runs.
  useEffect(() => {
    if (!active.runningSince) return
    const interval = setInterval(() => rerender((n) => n + 1), 250)
    return () => clearInterval(interval)
  }, [active.runningSince])

  // The question vanished (deleted on another device): move on.
  useEffect(() => {
    if (question?.deleted) void next(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question])

  // Switching the question between Exam and Non official changes how it's marked: start the marking over.
  const markingKind = question ? `${isExam(question)}:${question.marks}` : ''
  const [kindShown, setKindShown] = useState(markingKind)
  if (kindShown !== markingKind) {
    setKindShown(markingKind)
    setScore(undefined)
  }

  if (!question) return <p className="muted pad">Loading…</p>

  const exam = isExam(question)
  // Non official questions (and Exam ones still waiting for their marks) have no countdown;
  // the time is still recorded for the Stats total.
  const timed = exam && question.marks >= 1
  const allowed = timed ? allowedSeconds(question.marks) : 0
  const paused = active.phase === 'question' && !active.runningSince

  const pause = () => setActive({ ...active, elapsedMs: elapsedOf(active), runningSince: null })
  const resume = () => setActive({ ...active, runningSince: Date.now() })
  const reveal = () => {
    setScore(undefined)
    setActive({ ...active, phase: 'marking', elapsedMs: elapsedOf(active), runningSince: null })
  }
  const end = () => {
    clearScratch()
    onEnd(active.totals)
  }

  /** Save the answer (unless skipping) and move to the next question, or end if there are none. */
  async function next(record: boolean) {
    if (busy) return
    setBusy(true)
    try {
      let totals = active.totals
      if (record && question && score !== undefined && (!exam || timed)) {
        totals = await recordAttempt({
          question, exam, score, totals,
          secondsTaken: Math.round(active.elapsedMs / 1000),
          secondsAllowed: allowed,
          scratch: scratch.current,
        })
      }
      const nextQuestion = await pickNext(active.subjectId, active.picked, active.recent, active.kind)
      clearScratch()
      setAiNote(undefined)
      if (!nextQuestion) return onEnd(totals)
      setScore(undefined)
      setActive({
        ...active,
        seq: (active.seq ?? 0) + 1,
        questionId: nextQuestion.id,
        phase: 'question',
        elapsedMs: 0,
        runningSince: Date.now(),
        recent: [...active.recent, nextQuestion.id].slice(-20),
        totals,
      })
      window.scrollTo({ top: 0 })
    } finally {
      setBusy(false)
    }
  }

  const topics = question.subcategoryIds.map((id) => subcats.find((s) => s.id === id)?.name).filter(Boolean).join(', ')

  return (
    <div className="stack session">
      <SessionBar
        label={question.label}
        detail={active.phase === 'marking' ? topics : ''}
        marks={question.marks}
        timed={timed}
        exam={exam}
        allowed={allowed}
        elapsed={elapsedOf(active) / 1000}
        paused={paused}
        showPause={active.phase === 'question'}
        onPause={pause}
        onResume={resume}
        onEnd={end}
        endLabel={active.review ? 'Finish review' : 'End'}
      />

      {reviewTopic && <p className="notice small">🔁 Spaced repetition review: {reviewTopic}. Keep going as long as you like, then tap “Finish review”.</p>}
      <div className={`card question-body ${paused ? 'blurred' : ''}`}>
        <Scratchpad
          key={active.seq ?? 0}
          questionId={question.id}
          imageIds={question.questionImageIds}
          writing={writing && !paused}
          onWritingChange={setWriting}
          handle={scratch}
        />
        {paused && <div className="paused-cover"><button className="primary big" onClick={resume}>▶ Resume</button></div>}
      </div>

      {active.phase === 'question' ? (
        <div className="row-buttons sticky-actions">
          <button className="ghost" disabled={busy} onClick={() => next(false)} title="Skip without recording">Skip</button>
          <span className="spacer" />
          <button className="primary big" onClick={reveal}>Show answer</button>
        </div>
      ) : (
        <>
          <div className="card scheme">
            <h2>Mark scheme</h2>
            <ImageStack ids={question.schemeImageIds} label="Mark scheme" />
          </div>
          <TopicEditor question={question} subcats={subcats} />
          <AiMarkPanel key={active.seq ?? 0} question={question} exam={exam} scratch={scratch} onScore={setScore} onNote={setAiNote} />
          <MarkingCard
            question={question}
            exam={exam}
            timed={timed}
            allowed={allowed}
            secondsTaken={active.elapsedMs / 1000}
            score={score}
            onScore={setScore}
            busy={busy}
            onSave={() => next(true)}
            aiNote={aiNote}
          />
        </>
      )}
      <p className="muted small center">
        This session: {active.totals.count} done · {active.totals.scored}/{active.totals.available} marks
        {!!active.totals.nonCount && ` · ${active.totals.correct ?? 0}/${active.totals.nonCount} non official correct`}
      </p>
    </div>
  )
}
