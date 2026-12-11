import { isExam, type Attempt, type Question } from '../db'

const DAY = 86_400_000

/** An attempt with its Exam / Non official type settled. */
export type CountedAttempt = Attempt & { official: boolean }

/**
 * Non official questions are only marked correct or incorrect and have no timer. Each one counts as
 * 1 mark (correct = 1/1, incorrect = 0/1) with no time allowed. The question's current type wins, so
 * older attempts (made with marks and a timer) are counted the same way: full marks = correct.
 */
export function countAttempts(attempts: Attempt[], questions: Pick<Question, 'id' | 'official' | 'sourceKey'>[]): CountedAttempt[] {
  const byId = new Map(questions.map((q) => [q.id, q]))
  return attempts.map((attempt) => {
    const question = byId.get(attempt.questionId)
    // A deleted question falls back to the type recorded with the attempt (older attempts: Exam).
    const official = question ? isExam(question) : attempt.official ?? true
    if (official) return { ...attempt, official }
    const correct = attempt.marksAvailable > 0 && attempt.marksScored >= attempt.marksAvailable
    return { ...attempt, official, marksAvailable: 1, marksScored: correct ? 1 : 0, secondsAllowed: 0 }
  })
}

/** Local calendar day, e.g. "2026-12-10". Days end at local midnight. */
export function dayKey(t: number | Date) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function startOfDay(t: number | Date) {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d
}

export function addDays(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export interface DayTotal {
  marks: number
  questions: number
  scored: number
  seconds: number
}

export function dailyTotals(attempts: Attempt[]) {
  const byDay = new Map<string, DayTotal>()
  for (const attempt of attempts) {
    const day = dayKey(attempt.at)
    const totals = byDay.get(day) ?? { marks: 0, questions: 0, scored: 0, seconds: 0 }
    totals.marks += attempt.marksAvailable
    totals.scored += attempt.marksScored
    totals.questions += 1
    totals.seconds += attempt.secondsTaken
    byDay.set(day, totals)
  }
  return byDay
}

/**
 * All-time average marks attempted per day, counting missed days as zero.
 * Runs from your first day to yesterday; today joins once you've done something today.
 */
export function dailyAverage(days: Map<string, DayTotal>, now = Date.now()) {
  if (!days.size) return 0
  const first = [...days.keys()].sort()[0]
  const today = startOfDay(now)
  const todayDone = days.has(dayKey(today))
  let count = 0
  let total = 0
  for (let d = new Date(first + 'T00:00:00'); d < today || (todayDone && dayKey(d) === dayKey(today)); d = addDays(d, 1)) {
    count++
    total += days.get(dayKey(d))?.marks ?? 0
  }
  return count ? total / count : 0
}

/** Current streak (alive until midnight if today isn't done yet) and longest ever. */
export function streaks(days: Map<string, DayTotal>, now = Date.now()) {
  const didSomething = (date: Date) => (days.get(dayKey(date))?.questions ?? 0) > 0
  const today = startOfDay(now)
  // Count back from today (or yesterday, if today isn't done yet).
  let current = 0
  let date = didSomething(today) ? today : addDays(today, -1)
  while (didSomething(date)) {
    current++
    date = addDays(date, -1)
  }
  let longest = 0
  let run = 0
  let previous: Date | undefined
  for (const key of [...days.keys()].sort()) {
    const day = new Date(key + 'T00:00:00')
    run = previous && dayKey(addDays(previous, 1)) === key ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = day
  }
  return { current, longest, doneToday: didSomething(today) }
}

/** The calendar colour scale: white (missed) → black → reds → oranges → yellow → greens → blues. */
export const HEAT_STEPS: { upTo: number; color: string; label: string }[] = [
  { upTo: 0.15, color: '#111111', label: 'under 15%' },
  { upTo: 0.3, color: '#7f1d1d', label: '15–30%' },
  { upTo: 0.45, color: '#dc2626', label: '30–45%' },
  { upTo: 0.6, color: '#c2410c', label: '45–60%' },
  { upTo: 0.75, color: '#fb923c', label: '60–75%' },
  { upTo: 0.9, color: '#facc15', label: '75–90%' },
  { upTo: 1.15, color: '#86efac', label: '90–115%' },
  { upTo: 1.5, color: '#22c55e', label: '115–150%' },
  { upTo: 2, color: '#15803d', label: '150–200%' },
  { upTo: 2.75, color: '#60a5fa', label: '200–275%' },
  { upTo: Infinity, color: '#1d4ed8', label: '275%+' },
]
export const MISSED_COLOR = '#ffffff'

export function heatColor(marks: number, average: number) {
  if (marks <= 0) return MISSED_COLOR
  if (average <= 0) return HEAT_STEPS[6].color
  const ratio = marks / average
  return HEAT_STEPS.find((step) => ratio < step.upTo)!.color
}

/* ---------------- Stats page aggregation ---------------- */

export type Period = '7d' | '30d' | 'all'
export const periodStart = (p: Period, now = Date.now()) =>
  p === '7d' ? now - 7 * DAY : p === '30d' ? now - 30 * DAY : 0

export interface Agg {
  /** Exam questions only, for time per mark (the 45 s target only applies to them). */
  examAttempted: number
  examSeconds: number
  attempted: number
  scored: number
  seconds: number
  questions: number
  /** Marks shared evenly across a question's subcategories, so shares add up to the subject. */
  attemptedShare: number
  lostShare: number
}

const empty = (): Agg => ({ examAttempted: 0, examSeconds: 0, attempted: 0, scored: 0, seconds: 0, questions: 0, attemptedShare: 0, lostShare: 0 })

/**
 * Totals per subject and subcategory. Time always includes every question; with `includeNon` off,
 * non official questions add only their time (not marks or question counts).
 */
export function aggregate(attempts: CountedAttempt[], includeNon = true) {
  const total = empty()
  const bySubject = new Map<string, Agg>()
  const bySub = new Map<string, Agg>()
  const add = (into: Agg, attempt: CountedAttempt, share: number) => {
    if (attempt.official) {
      into.examAttempted += attempt.marksAvailable
      into.examSeconds += attempt.secondsTaken
    }
    into.seconds += attempt.secondsTaken
    if (!attempt.official && !includeNon) return
    into.attempted += attempt.marksAvailable
    into.scored += attempt.marksScored
    into.questions += 1
    into.attemptedShare += attempt.marksAvailable * share
    into.lostShare += (attempt.marksAvailable - attempt.marksScored) * share
  }
  for (const attempt of attempts) {
    add(total, attempt, 1)
    const subjectAgg = bySubject.get(attempt.subjectId) ?? empty()
    add(subjectAgg, attempt, 1)
    bySubject.set(attempt.subjectId, subjectAgg)
    const subcatCount = attempt.subcategoryIds.length || 1
    for (const subcatId of attempt.subcategoryIds) {
      const subcatAgg = bySub.get(subcatId) ?? empty()
      add(subcatAgg, attempt, 1 / subcatCount)
      bySub.set(subcatId, subcatAgg)
    }
  }
  return { total, bySubject, bySub }
}
