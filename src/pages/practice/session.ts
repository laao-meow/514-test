import { db, getSettings, live, matchesKind, stamp, uid, type Attempt, type KindFilter, type Question } from '../../db'
import { readJson } from '../../lib/storage'
import { bySpecOrder } from '../../lib/specPresets'
import { countAttempts } from '../../lib/stats'
import { chooseNext } from '../../lib/weighting'
import type { ScratchHandle } from '../../components/Scratchpad'
import { scheduleDriveUpload } from '../../lib/drive'

export interface SessionTotals {
  count: number
  scored: number
  available: number
  seconds: number
  /** Non official questions: how many done and how many correct (missing in older saved sessions). */
  nonCount?: number
  correct?: number
}

/** Everything about the session in progress; saved so a reload or app switch doesn't lose it. */
export interface Active {
  subjectId: string
  /** What the user picked; empty means every subcategory of the subject. */
  picked: string[]
  /** Exam only / Non official only / all (missing in sessions saved before this existed = all). */
  kind?: KindFilter
  questionId: string
  phase: 'question' | 'marking'
  /** Timer time banked before the current run (ms). */
  elapsedMs: number
  /** When the timer last started, or null while paused/stopped. */
  runningSince: number | null
  recent: string[]
  totals: SessionTotals
  /** Counts questions shown, so the writing area starts fresh even if the same question comes again. */
  seq?: number
  /** A spaced repetition review (review id): ending the session records the review with the session's score. */
  review?: string
}

const KEY = 'qb.activeSession'
export const loadActive = () => readJson<Active>(KEY)
export function saveActive(active: Active | undefined) {
  if (active) localStorage.setItem(KEY, JSON.stringify(active))
  else localStorage.removeItem(KEY)
}

/** Milliseconds on the timer so far (banked time plus the current run). */
export const elapsedOf = (active: Active, now = Date.now()) => active.elapsedMs + (active.runningSince ? now - active.runningSince : 0)

/** The subject's subcategories, the questions in play and the attempts that weight them. */
export async function loadPool(subjectId: string, picked: string[], kind: KindFilter = 'all') {
  const subcats = live(await db.subcategories.where('subjectId').equals(subjectId).toArray()).sort(bySpecOrder)
  const subcategoryIds = picked.length ? picked : subcats.map((s) => s.id)
  const allQuestions = live(await db.questions.where('subjectId').equals(subjectId).toArray())
  const questions = allQuestions.filter((q) => q.subcategoryIds.some((id) => subcategoryIds.includes(id)) && matchesKind(q, kind))
  // Non official attempts count as correct (1/1) or incorrect (0/1) with no time limit.
  const attempts = countAttempts(live(await db.attempts.where('subjectId').equals(subjectId).toArray()), allQuestions)
  return { subcats, subcategoryIds, questions, attempts, settings: await getSettings() }
}

export async function pickNext(subjectId: string, picked: string[], recent: string[], kind?: KindFilter): Promise<Question | undefined> {
  const { subcategoryIds, questions, attempts, settings } = await loadPool(subjectId, picked, kind)
  // Avoid repeating the last few, scaled to how many questions there are.
  const avoid = recent.slice(-Math.min(5, Math.floor(questions.length / 2)))
  return chooseNext({ questions, attempts, subcategoryIds, weights: settings, avoid })
}

/**
 * Save the answer to a question and return the updated session totals.
 * Mistakes keep a picture of any Pencil writing and are queued for Google Drive (unless that's turned off).
 */
export async function recordAttempt(opts: {
  question: Question
  exam: boolean
  score: number
  secondsTaken: number
  secondsAllowed: number
  scratch: ScratchHandle | null
  totals: SessionTotals
}): Promise<SessionTotals> {
  const { question, exam, score, secondsTaken, secondsAllowed, scratch, totals } = opts
  const marksAvailable = exam ? question.marks : 1
  const mistake = score < marksAvailable
  let workImageId: string | undefined
  if (mistake && scratch?.hasWriting()) {
    const blob = await scratch.exportImage().catch(() => null)
    if (blob) {
      workImageId = uid()
      await db.blobs.put({ id: workImageId, blob })
    }
  }
  const driveOn = (await getSettings()).driveUpload !== false
  const attempt: Attempt = stamp({
    questionId: question.id,
    subjectId: question.subjectId,
    subcategoryIds: question.subcategoryIds,
    marksAvailable,
    marksScored: score,
    secondsTaken,
    secondsAllowed,
    at: Date.now(),
    official: exam,
    ...(mistake ? { drive: driveOn ? 'pending' as const : 'off' as const, ...(workImageId ? { workImageId } : {}) } : {}),
  })
  await db.attempts.add(attempt)
  if (attempt.drive === 'pending') scheduleDriveUpload()
  return exam
    ? { ...totals, count: totals.count + 1, scored: totals.scored + score, available: totals.available + marksAvailable, seconds: totals.seconds + secondsTaken }
    : { ...totals, count: totals.count + 1, nonCount: (totals.nonCount ?? 0) + 1, correct: (totals.correct ?? 0) + score, seconds: totals.seconds + secondsTaken }
}
