import { db, getSettings, live, stamp, type Base, type CalEvent, type Review } from '../db'
import { addDays, today } from './dates'

/** Days between reviews: 3 days, then 1 more week, then 2 more weeks, then every month. */
export const REVIEW_GAPS = [3, 7, 14, 30]
const LAST = REVIEW_GAPS.length - 1

export const DEFAULT_PASS_PCT = 50

export async function addReview(subjectId: string, subcategoryId: string, stopOn?: number) {
  await db.reviews.add(stamp<Omit<Review, keyof Base>>({
    subjectId, subcategoryId, step: 0, due: addDays(today(), REVIEW_GAPS[0]), history: [],
    ...(stopOn ? { stopOn } : {}),
  }))
}

/**
 * A review was done today. `score` (0..1) comes from a practice session; missing = just ticked off.
 * A good review moves on to the next, longer gap; one under the pass mark steps back to the previous, shorter one.
 * The gap counts from today, even if the review was late.
 */
export async function completeReview(review: Review, score?: number) {
  const passPct = (await getSettings()).reviewPassPct ?? DEFAULT_PASS_PCT
  const good = score === undefined || score * 100 >= passPct
  const step = good ? Math.min(review.step + 1, LAST) : Math.max(review.step - 1, 0)
  const due = addDays(today(), REVIEW_GAPS[step])
  const finished = review.stopOn !== undefined && due > review.stopOn ? 1 : 0
  await db.reviews.update(review.id, {
    step, due, finished, updatedAt: Date.now(),
    history: [...review.history, { at: Date.now(), step: review.step, ...(score !== undefined ? { score } : {}) }],
  })
  return { good, due, finished: !!finished }
}

export const isDue = (r: Review) => !r.deleted && !r.finished && r.due <= today()

export const srLine = (topic: string) => `Spaced repetition due: ${topic}`

/**
 * Put each due topic as a note under the subject's event on its due day, or the next event for that subject
 * (never on past days). Only changes events whose note is different; changed Google events are re-sent.
 */
export async function reconcileReviewNotes() {
  const from = today()
  const events = live(await db.events.where('start').aboveOrEqual(from).toArray()).sort((a, b) => a.start - b.start)
  const reviews = live(await db.reviews.toArray()).filter((r) => !r.finished)
  const names = new Map((await db.subcategories.toArray()).map((c) => [c.id, c.name]))
  const notes = new Map<string, string[]>()
  for (const r of reviews.sort((a, b) => a.due - b.due)) {
    const target = Math.max(r.due, from)
    const ev = events.find((e) => e.subjectId === r.subjectId && e.end > target)
    if (!ev) continue
    notes.set(ev.id, [...(notes.get(ev.id) ?? []), srLine(names.get(r.subcategoryId) ?? 'topic')])
  }
  const changes: [string, Partial<CalEvent>][] = []
  for (const e of events) {
    const want = notes.get(e.id)?.join('\n') || undefined
    if ((e.srNote || undefined) !== want) changes.push([e.id, { srNote: want, gDirty: 1, updatedAt: Date.now() }])
  }
  for (const [id, c] of changes) await db.events.update(id, c)
  return changes.length
}
