import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { Brain } from '../components/Brain'
import { db, getSettings, live } from '../db'
import { useCountedAttempts } from '../lib/attempts'
import { buildBrain, readGrowthSettings } from '../lib/brain'
import { useFlashAttempts } from '../lib/flashcards'
import { go } from '../lib/router'
import { formatDuration, percent } from '../lib/format'
import { aggregate, dailyTotals, periodStart, streaks } from '../lib/stats'

/** The last Home figures, so coming back to Home shows them straight away while they're re-checked. */
let lastBank: { questions: number; subjects: number } | undefined

export function Home() {
  const attempts = useCountedAttempts()
  // Flashcard reviews (each out of 1 mark) also grow the brain and keep the streak going.
  const flash = useFlashAttempts()
  const growth = useMemo(() => attempts && flash ? [...attempts, ...flash] : undefined, [attempts, flash])
  // Subjects, topics and the fading half-life are small: read together for the nervous system.
  const setup = useLiveQuery(async () => ({
    subjects: live(await db.subjects.toArray()),
    subcategories: live(await db.subcategories.toArray()),
    halfLifeDays: (await getSettings()).halfLifeDays,
  }), [])
  // Counting the bank reads every question: done separately so it never holds up the rest.
  const bank = useLiveQuery(async () => {
    if (!lastBank) await new Promise((r) => setTimeout(r, 300))
    lastBank = {
      questions: live(await db.questions.toArray()).length,
      subjects: live(await db.subjects.toArray()).length,
    }
    return lastBank
  }, [], lastBank)

  const brain = useMemo(
    () => growth && setup ? buildBrain(growth, setup.subjects, setup.subcategories, setup.halfLifeDays, readGrowthSettings()) : undefined,
    [growth, setup],
  )
  const streak = useMemo(() => growth ? streaks(dailyTotals(growth)) : undefined, [growth])

  const weekAttempts = attempts?.filter((a) => a.at >= periodStart('7d')) ?? []
  const week = attempts ? aggregate(weekAttempts).total : undefined
  // The % tile uses Exam questions only, like the Stats page by default.
  const weekExam = aggregate(weekAttempts, false).total

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Revision</h1>
        {streak && (
          <span className="home-streak" title={`Longest: ${streak.longest} days`}>
            🔥 <strong>{streak.current}</strong> day streak
            {streak.current > 0 && !streak.doneToday && <span className="muted"> · do a question today to keep it</span>}
          </span>
        )}
        <span className="spacer" />
        <button className="primary big" onClick={() => go('practice')}>▶ Practise</button>
      </div>
      {brain
        ? <Brain data={brain} />
        : <div className="card brain-card brain-loading">Growing your nervous system…</div>}
      {week && (
        <div className="tiles">
          <div className="card tile"><strong>{week.questions}</strong><span>questions this week</span></div>
          <div className="card tile"><strong>{percent(weekExam.scored, weekExam.attempted)}%</strong><span>marks scored this week (Exam)</span></div>
          <div className="card tile"><strong>{formatDuration(week.seconds)}</strong><span>time this week</span></div>
          <div className="card tile"><strong>{bank?.questions ?? '…'}</strong><span>questions in your bank ({bank?.subjects ?? '…'} subjects)</span></div>
        </div>
      )}
      <div className="row-buttons">
        <button onClick={() => go('stats')}>% Stats & streak calendar</button>
        <button onClick={() => go('add')}>＋ Add questions</button>
        <button className="ghost" onClick={() => go('categories')}>◫ Subjects & subcategories</button>
        <button className="ghost" onClick={() => go('settings')}>⚙ Settings</button>
      </div>
    </div>
  )
}
