/**
 * Flashcards, scheduled with SuperMemo's SM-2 algorithm.
 *
 * TEST COPY: cards live in their own IndexedDB database ('514-flashcards'), separate from the app's
 * 'question-bank' database (shared with the real site), so the real site's data is never touched.
 * They stay on this device (no sync yet).
 */
import Dexie, { type EntityTable } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { uid } from '../db'
import { addDays, startOfDay } from './dates'
import type { CountedAttempt } from './stats'

export interface Card {
  id: string
  subjectId: string
  subcategoryIds: string[]
  front: string
  frontImage?: string
  back: string
  backImage?: string
  /** SM-2 E-Factor: 2.5 for a new card, never below 1.3. */
  ef: number
  /** Successful repetitions in a row (n). 0 = new, or restarted after "Again". */
  reps: number
  /** Last inter-repetition interval, in days. */
  interval: number
  /** Local midnight of the day it's next due (0 = new, due straight away). */
  due: number
  /** When it was last reviewed (counted), if ever. */
  lastReviewed?: number
  createdAt: number
  updatedAt: number
}

export type Grade = 'easy' | 'ok' | 'hard' | 'again'

/** One counted review (the first answer of the day for a card). */
export interface CardReview {
  id: string
  cardId: string
  subjectId: string
  subcategoryIds: string[]
  grade: Grade
  /** Marks out of 1: Easy 1, OK ½, Hard 0, Again 0. */
  marks: number
  seconds: number
  at: number
}

export interface CardImage {
  id: string
  blob: Blob
}

export const fdb = new Dexie('514-flashcards') as Dexie & {
  cards: EntityTable<Card, 'id'>
  reviews: EntityTable<CardReview, 'id'>
  images: EntityTable<CardImage, 'id'>
}
fdb.version(1).stores({
  cards: 'id, subjectId, due',
  reviews: 'id, cardId, subjectId, at',
  images: 'id',
})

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

/** Saves the first answer of the day for a card: new schedule + a counted review. */
export async function answerCard(card: Card, grade: Grade, seconds: number) {
  const now = Date.now()
  const g = gradeInfo(grade)
  const next = schedule(card, g.q, now)
  await fdb.transaction('rw', fdb.cards, fdb.reviews, async () => {
    await fdb.cards.update(card.id, { ...next, lastReviewed: now, updatedAt: now })
    await fdb.reviews.add({
      id: uid(), cardId: card.id, subjectId: card.subjectId, subcategoryIds: card.subcategoryIds,
      grade, marks: g.marks, seconds: Math.round(seconds), at: now,
    })
  })
}

/** Shrinks a picture (longest side 1600 px) before keeping it. */
export async function saveImage(file: Blob) {
  let blob = file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.88))
    if (out && (out.size < file.size || file.type !== 'image/webp')) blob = out
  } catch {
    // Not decodable here: keep the original file.
  }
  const id = uid()
  await fdb.images.add({ id, blob })
  return id
}

export async function deleteCard(card: Card) {
  await fdb.transaction('rw', fdb.cards, fdb.images, async () => {
    await fdb.cards.delete(card.id)
    const imgs = [card.frontImage, card.backImage].filter((x): x is string => !!x)
    if (imgs.length) await fdb.images.bulkDelete(imgs)
  })
}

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
  return useLiveQuery(async () => (lastFlash = reviewsAsAttempts(await fdb.reviews.toArray())), [], lastFlash)
}
