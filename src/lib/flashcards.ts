/**
 * Flashcards, scheduled with SuperMemo's SM-2 algorithm. Cards and reviews live in the synced `cards` /
 * `cardReviews` tables; pictures in `blobs` (uploaded like question images).
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { db, live, stamp, uid, type Card, type CardReview } from '../db'
import { addDays, startOfDay } from './dates'
import type { CountedAttempt } from './stats'

export type { Card, CardReview }
export type Grade = CardReview['grade']

/** In button order: keys 1–4. */
export const GRADES: { id: Grade; label: string; q: number; marks: number }[] = [
  { id: 'easy', label: 'Easy', q: 5, marks: 1 },
  { id: 'ok', label: 'OK', q: 4, marks: 0.5 },
  { id: 'hard', label: 'Hard', q: 3, marks: 0 },
  { id: 'again', label: 'Again', q: 1, marks: 0 },
]
export const gradeInfo = (g: Grade) => GRADES.find((x) => x.id === g)!

export const MIN_EF = 1.3
export const START_EF = 2.5

/** SM-2 step 5: EF' = EF + (0.1 − (5−q)(0.08 + (5−q)·0.02)), never below 1.3. */
export function nextEf(ef: number, q: number) {
  return Math.max(MIN_EF, ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
}

/**
 * The card's schedule after answering with quality q (0–5), following SM-2:
 * I(1) = 1, I(2) = 6, I(n) = I(n−1) × EF rounded up; q < 3 starts the repetitions again
 * (the E-Factor still changes as step 5 says, it isn't reset to 2.5).
 */
export function schedule(card: Pick<Card, 'ef' | 'reps' | 'interval'>, q: number, now = Date.now()) {
  const ef = nextEf(card.ef, q)
  const reps = q < 3 ? 1 : card.reps + 1
  const interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.ceil(card.interval * ef)
  return { ef, reps, interval, due: addDays(startOfDay(now), interval) }
}

/** Due today or earlier (new cards are due straight away). */
export const isCardDue = (card: Card, now = Date.now()) => card.due <= startOfDay(now)

export function intervalText(days: number) {
  if (days === 1) return '1 day'
  if (days < 30) return `${days} days`
  if (days < 365) return `${Math.round(days / 30.4)} mo`
  return `${(days / 365).toFixed(1)} yr`
}

export const liveCards = async () => live(await db.cards.toArray())
export const liveCardReviews = async () => live(await db.cardReviews.toArray())

/** A new card, due straight away. */
export const newCard = (data: Pick<Card, 'subjectId' | 'subcategoryIds' | 'front' | 'frontImage' | 'back' | 'backImage'>) =>
  db.cards.add(stamp({ ...data, ef: START_EF, reps: 0, interval: 0, due: 0 }))

/** Saves the first answer of the day for a card: new schedule + a counted review. */
export async function answerCard(card: Card, grade: Grade, seconds: number) {
  const now = Date.now()
  const g = gradeInfo(grade)
  const next = schedule(card, g.q, now)
  await db.transaction('rw', db.cards, db.cardReviews, async () => {
    await db.cards.update(card.id, { ...next, lastReviewed: now, updatedAt: now })
    await db.cardReviews.add({
      id: uid(), createdAt: now, updatedAt: now,
      cardId: card.id, subjectId: card.subjectId, subcategoryIds: card.subcategoryIds,
      grade, marks: g.marks, seconds: Math.round(seconds), at: now,
    })
  })
}

/** Shrinks a picture (longest side 1600 px) and keeps it in `blobs`. */
export async function saveImage(file: Blob) {
  let blob = file
  let size: { width: number; height: number } | undefined
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    size = { width: canvas.width, height: canvas.height }
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.88))
    if (out && (out.size < file.size || file.type !== 'image/webp')) blob = out
  } catch {
    // Not decodable here: keep the original file.
  }
  const id = uid()
  await db.blobs.add({ id, blob, ...size })
  return id
}

/** Deletes a picture that was never saved on a card (so it was never uploaded either). */
export const dropUnsavedImage = (id: string) => db.blobs.delete(id)

/** Deleted on every device (its past reviews stay in Stats). */
export const deleteCard = (card: Card) => db.cards.update(card.id, { deleted: 1, updatedAt: Date.now() })

/** Flashcard reviews shaped like attempts (each card out of 1 mark), for the brain and the streak. */
export function reviewsAsAttempts(reviews: CardReview[]): CountedAttempt[] {
  return reviews.map((r) => ({
    id: r.id, createdAt: r.at, updatedAt: r.at,
    questionId: `card:${r.cardId}`, subjectId: r.subjectId, subcategoryIds: r.subcategoryIds,
    marksAvailable: 1, marksScored: r.marks, secondsTaken: r.seconds, secondsAllowed: 0, at: r.at, official: true,
  }))
}

let lastFlash: CountedAttempt[] | undefined
/** Every flashcard review as an attempt (kept between visits so pages show straight away). */
export function useFlashAttempts() {
  return useLiveQuery(async () => (lastFlash = reviewsAsAttempts(await liveCardReviews())), [], lastFlash)
}
