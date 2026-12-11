import { useState } from 'react'
import { db } from '../db'
import { dayLabel, relativeDay } from '../lib/dates'
import { scheduleGoogleSync } from '../lib/google'
import { completeReview, reconcileReviewNotes } from '../lib/reviews'
import { Session } from './practice/Session'
import { Setup } from './practice/Setup'
import { Summary } from './practice/Summary'
import { loadActive, saveActive, type Active, type SessionTotals } from './practice/session'

/** Practice: the start screen, a session in progress (kept across reloads), or the end-of-session summary. */
export function Practice() {
  const [active, setActiveState] = useState<Active | undefined>(loadActive)
  const [summary, setSummary] = useState<SessionTotals>()
  const [note, setNote] = useState<string>()
  const setActive = (next: Active | undefined) => {
    saveActive(next)
    setActiveState(next)
  }

  if (summary) return <Summary totals={summary} note={note} onDone={() => { setSummary(undefined); setNote(undefined) }} />
  if (active) {
    return (
      <Session
        active={active}
        setActive={setActive}
        onEnd={async (totals) => {
          setActive(undefined)
          setNote(active.review ? await finishReview(active.review, totals) : undefined)
          setSummary(totals)
        }}
      />
    )
  }
  return <Setup onStart={setActive} />
}

/** Record a spaced repetition review from the session's score (Exam marks plus non official correct answers). */
async function finishReview(reviewId: string, t: SessionTotals) {
  const review = await db.reviews.get(reviewId)
  if (!review || review.deleted) return undefined
  const done = t.available + (t.nonCount ?? 0)
  if (!t.count || !done) return 'No questions were answered, so the review wasn’t recorded. It’s still due.'
  const score = (t.scored + (t.correct ?? 0)) / done
  const { good, due, finished } = await completeReview(review, score)
  await reconcileReviewNotes()
  scheduleGoogleSync()
  const pct = Math.round(score * 100)
  if (finished) return `Review recorded (${pct}%). That was the last one before its stop date.`
  return `Review recorded (${pct}%${good ? '' : ', so the next gap steps back'}). Next review ${dayLabel(due)} (${relativeDay(due)}).`
}
