import Dexie, { type EntityTable } from 'dexie'

/** Fields every synced record carries. `deleted` is a soft-delete flag so deletions can sync. */
export interface Base {
  id: string
  createdAt: number
  updatedAt: number
  deleted?: 0 | 1
  /** 1 = changed on this device and not yet uploaded. Never uploaded itself. */
  _dirty?: 0 | 1
}

export interface Subject extends Base {
  name: string
  color: string
}

export interface Subcategory extends Base {
  subjectId: string
  name: string
}

/** A rectangle on a page of a source document, in 0..1 page coordinates. */
export interface Region {
  sourceId: string
  page: number
  x: number
  y: number
  w: number
  h: number
}

export interface Question extends Base {
  subjectId: string
  /** One or more subcategories of the subject. */
  subcategoryIds: string[]
  label: string
  marks: number
  /** Cropped images (ids in `blobs`), shown top to bottom. */
  questionImageIds: string[]
  schemeImageIds: string[]
  /** Where the crops came from, so already-cropped areas can be shown on the source. */
  questionRegions: Region[]
  schemeRegions: Region[]
  /** Set on questions that came from a question pack, so the pack isn't imported twice. */
  sourceKey?: string
  /** true = official exam question ("Exam"), false = "Non official". Unset: pack questions count as Exam, others Non official. */
  official?: boolean
}

/** Whether a question counts as an official exam question. */
export const isExam = (q: Pick<Question, 'official' | 'sourceKey'>) => q.official ?? !!q.sourceKey

/** Which questions to show: everything, Exam questions only, or Non official only. */
export type KindFilter = 'all' | 'exam' | 'non'
export const KIND_LABELS: Record<KindFilter, string> = { all: 'All questions', exam: 'Exam only', non: 'Non official only' }
export const matchesKind = (q: Pick<Question, 'official' | 'sourceKey'>, kind: KindFilter) => kind === 'all' || isExam(q) === (kind === 'exam')

export interface Attempt extends Base {
  questionId: string
  subjectId: string
  /** The question's subcategories at the time of the attempt. */
  subcategoryIds: string[]
  marksAvailable: number
  marksScored: number
  /** Seconds the timer actually ran (pauses excluded). */
  secondsTaken: number
  secondsAllowed: number
  /** When the attempt finished (ms since epoch). */
  at: number
  /** false = a non official question, marked only correct (1/1) or incorrect (0/1), with no timer. */
  official?: boolean
  /** Mistakes only: picture of the question with the user's Pencil writing (id in `blobs`). */
  workImageId?: string
  /** Mistakes only: 'pending' = still to copy to Google Drive, 'done' = copied, 'off' = Drive upload was turned off. */
  drive?: 'pending' | 'done' | 'off'
}

/** An uploaded PDF or image that questions are cropped from. Kept on this device only. */
export interface SourceDoc {
  id: string
  name: string
  kind: 'pdf' | 'image'
  blobId: string
  pageCount: number
  createdAt: number
}

/** App settings; one row with id 'main'. Synced like other records. */
export interface SettingsRow {
  id: 'main'
  updatedAt: number
  _dirty?: 0 | 1
  /** How much lost marks raise how often a topic comes back. */
  marksWeight: number
  /** How much going over time raises it. */
  timeWeight: number
  /** After this many days an attempt counts half as much. */
  halfLifeDays: number
  /** Copy mistakes to Google Drive (missing = on). */
  driveUpload?: boolean
  /** Spaced repetition: a review scoring under this % steps back to the previous, shorter gap (missing = 50). */
  reviewPassPct?: number
  /** Google OAuth client ID (from the user's Google Cloud project) for Calendar and Drive. */
  googleClientId?: string
  /** Google calendars shown on the Calendar tab (ids; missing = just the main one). */
  googleCalendars?: string[]
}

export const DEFAULT_SETTINGS: Omit<SettingsRow, 'id' | 'updatedAt'> = {
  marksWeight: 1,
  timeWeight: 1,
  halfLifeDays: 14,
}

/** An event on the Calendar tab: added in the app or copied from Google Calendar (two-way). */
export interface CalEvent extends Base {
  title: string
  allDay: boolean
  /** ms since epoch. All-day events: local midnight of the first day; `end` = midnight after the last day. */
  start: number
  end: number
  notes: string
  /** Google event colour id '1'..'11', or '' for the default (subject colour). */
  color: string
  subjectId?: string
  subcategoryIds?: string[]
  /** Starred as important: only these show in the month grid (the day view shows everything). */
  important?: boolean
  /** Spaced repetition lines the app adds under the event (not typed by the user). */
  srNote?: string
  /** The Google Calendar copy, once there is one. `updated` is Google's last-change time, to spot changes made there. */
  google?: { calendarId: string; eventId: string; updated: string }
  /** 1 = changed in the app and not yet sent to Google Calendar. */
  gDirty?: 0 | 1
}

/** A topic on spaced repetition. */
export interface Review extends Base {
  subjectId: string
  subcategoryId: string
  /** Which gap (index into REVIEW_GAPS in lib/reviews.ts) leads up to `due`. */
  step: number
  /** Local midnight of the day the next review is due. */
  due: number
  /** Optional last day (local midnight); no reviews are scheduled after it. */
  stopOn?: number
  /** 1 = past its stop date, no more reviews. */
  finished?: 0 | 1
  history: { at: number; step: number; /** 0..1, or missing when just ticked off. */ score?: number }[]
}

/** A flashcard, scheduled with SM-2 (see `lib/flashcards.ts`). Pictures are kept in `blobs`. */
export interface Card extends Base {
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
}

/** One counted flashcard review (the first answer of the day for a card). */
export interface CardReview extends Base {
  cardId: string
  subjectId: string
  subcategoryIds: string[]
  grade: 'easy' | 'ok' | 'hard' | 'again'
  /** Marks out of 1: Easy 1, OK ½, Hard 0, Again 0. */
  marks: number
  seconds: number
  at: number
}

export interface StoredBlob {
  id: string
  blob: Blob
  width?: number
  height?: number
  /** 1 = this image is in cloud storage. */
  uploaded?: 0 | 1
}

export const db = new Dexie('question-bank') as Dexie & {
  subjects: EntityTable<Subject, 'id'>
  subcategories: EntityTable<Subcategory, 'id'>
  questions: EntityTable<Question, 'id'>
  attempts: EntityTable<Attempt, 'id'>
  sources: EntityTable<SourceDoc, 'id'>
  blobs: EntityTable<StoredBlob, 'id'>
  settings: EntityTable<SettingsRow, 'id'>
  events: EntityTable<CalEvent, 'id'>
  reviews: EntityTable<Review, 'id'>
  cards: EntityTable<Card, 'id'>
  cardReviews: EntityTable<CardReview, 'id'>
}

db.version(1).stores({
  subjects: 'id, updatedAt',
  subcategories: 'id, subjectId, updatedAt',
  questions: 'id, subjectId, subcategoryId, updatedAt',
  attempts: 'id, questionId, subjectId, subcategoryId, at, updatedAt',
  sources: 'id, createdAt',
  blobs: 'id',
})

// v2: questions and attempts can belong to several subcategories.
db.version(2)
  .stores({
    questions: 'id, subjectId, *subcategoryIds, updatedAt',
    attempts: 'id, questionId, subjectId, *subcategoryIds, at, updatedAt',
    settings: 'id',
  })
  .upgrade(async (tx) => {
    for (const table of ['questions', 'attempts']) {
      await tx.table(table).toCollection().modify((row: Record<string, unknown>) => {
        if (!row.subcategoryIds) row.subcategoryIds = row.subcategoryId ? [row.subcategoryId] : []
        delete row.subcategoryId
      })
    }
  })

// v3: track which records still need uploading.
export const SYNCED_TABLES = ['subjects', 'subcategories', 'questions', 'attempts', 'settings', 'events', 'reviews', 'cards', 'cardReviews'] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

db.version(3)
  .stores({
    subjects: 'id, updatedAt, _dirty',
    subcategories: 'id, subjectId, updatedAt, _dirty',
    questions: 'id, subjectId, *subcategoryIds, updatedAt, _dirty',
    attempts: 'id, questionId, subjectId, *subcategoryIds, at, updatedAt, _dirty',
    settings: 'id, _dirty',
  })
  .upgrade(async (tx) => {
    for (const t of SYNCED_TABLES) await tx.table(t).toCollection().modify({ _dirty: 1 })
  })

// v4: Calendar events and spaced repetition reviews.
db.version(4).stores({
  events: 'id, start, updatedAt, _dirty, gDirty',
  reviews: 'id, subjectId, subcategoryId, due, updatedAt, _dirty',
})

// v5: Flashcards (SM-2) and their reviews.
db.version(5).stores({
  cards: 'id, subjectId, due, updatedAt, _dirty',
  cardReviews: 'id, cardId, subjectId, at, updatedAt, _dirty',
})

/** Transactions marked like this are applying data from the cloud, so their writes aren't re-uploaded. */
export const REMOTE = Symbol('remote')
type MaybeRemote = { [REMOTE]?: boolean }

let onLocalChange = () => {}
export const setLocalChangeListener = (fn: () => void) => {
  onLocalChange = fn
}

for (const t of SYNCED_TABLES) {
  db.table(t).hook('creating', function (_key, obj, tx) {
    if ((tx as MaybeRemote)[REMOTE]) return
    obj._dirty = 1
    setTimeout(onLocalChange)
  })
  db.table(t).hook('updating', function (mods, _key, _obj, tx) {
    if ((tx as MaybeRemote)[REMOTE] || '_dirty' in (mods as object)) return
    setTimeout(onLocalChange)
    return { _dirty: 1 }
  })
}

export const uid = () => crypto.randomUUID()

export function stamp<T extends object>(data: T): T & Base {
  const now = Date.now()
  return { id: uid(), createdAt: now, updatedAt: now, ...data }
}

export const live = <T extends { deleted?: 0 | 1 }>(rows: T[]) => rows.filter((r) => !r.deleted)

export const SUBJECT_COLORS = [
  '#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c',
  '#0891b2', '#ca8a04', '#db2777', '#4f46e5', '#65a30d',
]

/* ---------- Subjects & subcategories ---------- */

export async function addSubject(name: string) {
  const count = (await db.subjects.toArray()).length
  const s = stamp({ name: name.trim(), color: SUBJECT_COLORS[count % SUBJECT_COLORS.length] })
  await db.subjects.add(s)
  return s
}

export async function addSubcategory(subjectId: string, name: string) {
  const s = stamp({ subjectId, name: name.trim() })
  await db.subcategories.add(s)
  return s
}

export async function updateRecord(
  table: 'subjects' | 'subcategories' | 'questions',
  id: string,
  changes: Record<string, unknown>,
) {
  await db.table(table).update(id, { ...changes, updatedAt: Date.now() })
}

export async function countQuestions(where: { subjectId?: string; subcategoryId?: string }) {
  const [key, value] = where.subcategoryId
    ? ['subcategoryIds', where.subcategoryId]
    : ['subjectId', where.subjectId!]
  const rows = await db.questions.where(key).equals(value).toArray()
  return live(rows).length
}

/* ---------- Questions ---------- */

export async function saveBlob(blob: Blob, width?: number, height?: number) {
  const id = uid()
  await db.blobs.add({ id, blob, width, height })
  return id
}

export async function deleteQuestion(id: string) {
  await updateRecord('questions', id, { deleted: 1 })
}

/* ---------- Sources ---------- */

export async function deleteSource(src: SourceDoc) {
  await db.transaction('rw', db.sources, db.blobs, async () => {
    await db.sources.delete(src.id)
    await db.blobs.delete(src.blobId)
  })
}

/** Ask the browser not to evict our data when storage is low. */
export function requestPersistentStorage() {
  navigator.storage?.persist?.().catch(() => {})
}

/* ---------- Settings ---------- */

export async function getSettings(): Promise<SettingsRow> {
  return (await db.settings.get('main')) ?? { id: 'main', updatedAt: 0, ...DEFAULT_SETTINGS }
}

export async function saveSettings(changes: Partial<Omit<SettingsRow, 'id'>>) {
  const cur = await getSettings()
  await db.settings.put({ ...cur, ...changes, updatedAt: Date.now() })
}
