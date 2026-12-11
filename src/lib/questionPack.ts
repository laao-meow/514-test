import { addSubcategory, addSubject, db, live, stamp, uid, updateRecord, type Question, type StoredBlob } from '../db'

/**
 * A question pack is one file holding many ready-cropped questions:
 *   line 1: "QBPACK1"
 *   line 2: length in bytes of the JSON index (decimal)
 *   then the JSON index (UTF-8), then every image's bytes back to back.
 * Images are read with Blob.slice, so even a large pack never has to fit in memory at once.
 */
export interface PackIndex {
  version: 1
  name: string
  subject: string
  /** Topic (subcategory) names, in spec order. */
  topics: string[]
  /** Exam questions (the default) or Non official ones (marked correct/incorrect only). */
  official?: boolean
  /** Byte offset (from the start of the image section), length, size in pixels. */
  images: { o: number; l: number; w: number; h: number }[]
  questions: PackQuestion[]
}

export interface PackQuestion {
  /** Stable id, so importing the same pack twice never makes duplicates. */
  key: string
  label: string
  marks: number
  /** Indexes into `topics`. */
  topics: number[]
  /** Indexes into `images`. */
  q: number[]
  ms: number[]
}

export interface OpenPack {
  index: PackIndex
  file: Blob
  dataStart: number
}

const MAGIC = 'QBPACK1'

export async function openPack(file: Blob): Promise<OpenPack> {
  const head = new TextDecoder().decode(await file.slice(0, 64).arrayBuffer())
  const lines = head.split('\n')
  if (lines[0] !== MAGIC || !/^\d+$/.test(lines[1] ?? '')) throw new Error('This file is not a question pack.')
  const jsonStart = lines[0].length + lines[1].length + 2
  const jsonLen = Number(lines[1])
  const index = JSON.parse(await file.slice(jsonStart, jsonStart + jsonLen).text()) as PackIndex
  if (index.version !== 1 || !Array.isArray(index.questions)) throw new Error('This question pack is from a newer version of the app.')
  return { index, file, dataStart: jsonStart + jsonLen }
}

/** Questions already in the bank (not deleted) that came from a pack, by their pack key. */
export async function importedQuestions(): Promise<Map<string, Question>> {
  return new Map(live(await db.questions.toArray()).filter((q) => q.sourceKey).map((q) => [q.sourceKey!, q]))
}

/** What importing would do: questions to add, and questions already in the bank. */
export async function packStatus(pack: OpenPack): Promise<{ toAdd: number; already: number }> {
  const have = await importedQuestions()
  const already = pack.index.questions.filter((q) => have.has(q.key)).length
  return { toAdd: pack.index.questions.length - already, already }
}

const codeOf = (name: string) => /^\d+(\.\d+)+/.exec(name.trim())?.[0]

/** Find each pack topic among the subject's subcategories (same name, or same spec code), creating missing ones. */
async function topicIds(subjectId: string, topics: string[]): Promise<string[]> {
  const existing = live(await db.subcategories.where('subjectId').equals(subjectId).toArray())
  const out: string[] = []
  for (const topic of topics) {
    // Match an existing topic by name, or by its spec code (e.g. "2.1.3").
    const byName = existing.find((c) => c.name.trim().toLowerCase() === topic.toLowerCase())
    const code = codeOf(topic)
    const byCode = code ? existing.find((c) => codeOf(c.name) === code) : undefined
    const found = byName ?? byCode
    if (found) out.push(found.id)
    else {
      const created = await addSubcategory(subjectId, topic)
      existing.push(created)
      out.push(created.id)
    }
  }
  return out
}

/**
 * Add every question of the pack that isn't in the bank yet.
 * Each question is saved with its pictures in one step, so stopping halfway leaves no broken questions,
 * and running it again carries on where it stopped.
 */
export async function importPack(
  pack: OpenPack,
  target: { subjectId?: string; newSubjectName?: string },
  onProgress: (done: number, total: number) => void,
): Promise<{ added: number; skipped: number; retagged: number; subjectId: string }> {
  const subjectId = target.subjectId || (await addSubject(target.newSubjectName || pack.index.subject)).id
  const ids = await topicIds(subjectId, pack.index.topics)
  const have = await importedQuestions()
  const todo = pack.index.questions.filter((q) => !have.has(q.key))

  // Questions already in the bank get any of the pack's topics they're missing (none are ever removed).
  let retagged = 0
  for (const pq of pack.index.questions) {
    const existing = have.get(pq.key)
    if (!existing || existing.subjectId !== subjectId) continue
    const missing = [...new Set(pq.topics.map((t) => ids[t]))].filter((id) => !existing.subcategoryIds.includes(id))
    if (!missing.length) continue
    await updateRecord('questions', existing.id, { subcategoryIds: [...existing.subcategoryIds, ...missing] })
    retagged++
  }
  const official = pack.index.official !== false
  const imageBlob = (i: number) => {
    const entry = pack.index.images[i]
    const start = pack.dataStart + entry.o
    return pack.file.slice(start, start + entry.l, 'image/webp')
  }
  let added = 0
  onProgress(0, todo.length)
  for (const pq of todo) {
    const blobs: StoredBlob[] = []
    const make = async (i: number) => {
      const entry = pack.index.images[i]
      // Copy the bytes out of the file: IndexedDB can't keep a reference to a file the user picked.
      const blob = new Blob([await imageBlob(i).arrayBuffer()], { type: 'image/webp' })
      const stored: StoredBlob = { id: uid(), blob, width: entry.w, height: entry.h }
      blobs.push(stored)
      return stored.id
    }
    const questionImageIds: string[] = []
    for (const i of pq.q) questionImageIds.push(await make(i))
    const schemeImageIds: string[] = []
    for (const i of pq.ms) schemeImageIds.push(await make(i))
    const question: Question = stamp({
      subjectId,
      subcategoryIds: [...new Set(pq.topics.map((t) => ids[t]))],
      label: pq.label,
      marks: official ? pq.marks : 0,
      questionImageIds,
      schemeImageIds,
      questionRegions: [],
      schemeRegions: [],
      sourceKey: pq.key,
      official,
    })
    await db.transaction('rw', db.blobs, db.questions, async () => {
      await db.blobs.bulkAdd(blobs)
      await db.questions.add(question)
    })
    added++
    onProgress(added, todo.length)
  }
  return { added, skipped: pack.index.questions.length - todo.length, retagged, subjectId }
}
