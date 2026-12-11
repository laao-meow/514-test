import { useEffect, useState } from 'react'
import { db, live, type Attempt, type Question } from '../db'
import { formatSecs } from './format'
import { NeedsLogin, canUseGoogle, gfetch, googleConnected } from './google'

/*
 * Copies of mistakes in Google Drive. For each attempt with `drive: 'pending'`:
 *  - Mistakes/<Subject>/<date> <question>.jpg: the question (with any Pencil writing) and its mark scheme in one picture
 *  - the same name .txt: date, score, time taken, topics
 *  - a new entry at the end of the Google Doc "Mistakes/<Subject>/<Subject> – Mistakes", linking to the picture
 * Then the attempt is marked 'done' (synced, so other devices don't copy it again). Waits while offline or signed out.
 * Each file carries the attempt id (appProperties), so a retry never makes a second copy.
 */

const DRIVE = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink'
const DOCS = 'https://docs.googleapis.com/v1/documents'
const FOLDER = 'application/vnd.google-apps.folder'
const DOC = 'application/vnd.google-apps.document'

export interface DriveStatus { state: 'idle' | 'uploading' | 'error' | 'login'; error?: string; done?: number }
let status: DriveStatus = { state: 'idle' }
const listeners = new Set<(s: DriveStatus) => void>()
function setStatus(s: Partial<DriveStatus>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l(status))
}
export function useDriveStatus() {
  const [s, set] = useState(status)
  useEffect(() => {
    listeners.add(set)
    return () => void listeners.delete(set)
  }, [])
  return s
}

/** Mistakes still waiting to be copied. */
export const pendingDrive = async () => live(await db.attempts.toArray()).filter((a) => a.drive === 'pending')

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
const enc = encodeURIComponent

async function findFile(query: string) {
  const r = await gfetch<{ files: { id: string; webViewLink?: string }[] }>(`${DRIVE}/files?q=${enc(query + ' and trashed=false')}&fields=files(id,webViewLink)&pageSize=1`)
  return r?.files[0]
}

const folderCache = new Map<string, string>()
async function folder(name: string, parent?: string) {
  const key = `${parent ?? 'root'}/${name}`
  const cached = folderCache.get(key)
  if (cached) return cached
  const found = await findFile(`name='${q(name)}' and mimeType='${FOLDER}' and '${parent ?? 'root'}' in parents`)
  const id = found?.id ?? (await gfetch<{ id: string }>(`${DRIVE}/files?fields=id`, {
    method: 'POST', body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }),
  }))!.id
  folderCache.set(key, id)
  return id
}

async function upload(meta: Record<string, unknown>, blob: Blob) {
  const boundary = 'qb' + crypto.randomUUID()
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${boundary}--`,
  ])
  return (await gfetch<{ id: string; webViewLink: string }>(UPLOAD, { method: 'POST', body, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` } }))!
}

/** One picture: a heading, the question (or the saved picture with writing), then the mark scheme. */
async function composeImage(title: string, question: Question, attempt: Attempt): Promise<Blob | undefined> {
  const qIds = attempt.workImageId ? [attempt.workImageId] : question.questionImageIds
  const blobs = await db.blobs.bulkGet([...qIds, ...question.schemeImageIds])
  if (blobs.some((b) => !b)) return undefined // pictures not downloaded to this device yet
  const imgs = await Promise.all(blobs.map((b) => createImageBitmap(b!.blob)))
  const qImgs = imgs.slice(0, qIds.length)
  const sImgs = imgs.slice(qIds.length)
  const width = Math.min(1600, Math.max(800, ...imgs.map((i) => i.width)))
  const scaled = (i: ImageBitmap) => (i.width > width ? i.height * (width / i.width) : i.height)
  const head = 70, label = 44, gap = 16
  const height = head + qImgs.reduce((h, i) => h + scaled(i) + gap, 0) + (sImgs.length ? label : 0) + sImgs.reduce((h, i) => h + scaled(i) + gap, 0)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.ceil(height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, canvas.height)
  ctx.fillStyle = '#111'
  ctx.font = 'bold 26px system-ui, sans-serif'
  ctx.fillText(title, 16, 44, width - 32)
  let y = head
  const draw = (i: ImageBitmap) => {
    const w = Math.min(i.width, width)
    const h = scaled(i)
    ctx.drawImage(i, 0, y, w, h)
    y += h + gap
  }
  qImgs.forEach(draw)
  if (sImgs.length) {
    ctx.fillStyle = '#16a34a'
    ctx.font = 'bold 24px system-ui, sans-serif'
    ctx.fillText('Mark scheme', 16, y + 28)
    y += label
    sImgs.forEach(draw)
  }
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? undefined), 'image/jpeg', 0.85))
}

function noteFor(a: Attempt, question: Question, subject: string, topics: string[]) {
  const exam = a.official !== false
  return [
    `Question: ${question.label}`,
    `Subject: ${subject}`,
    `Topics: ${topics.join(', ') || '—'}`,
    `Date: ${new Date(a.at).toLocaleString()}`,
    exam ? `Score: ${a.marksScored}/${a.marksAvailable} marks` : 'Result: Incorrect (non official question)',
    `Time taken: ${formatSecs(a.secondsTaken)}${exam && a.secondsAllowed ? ` (allowed ${formatSecs(a.secondsAllowed)})` : ''}`,
  ]
}

/** Add an entry to the end of the subject's Mistakes doc, with a link to the picture. */
async function appendToDoc(subjectFolder: string, subject: string, heading: string, lines: string[], link: string) {
  const name = `${subject} – Mistakes`
  let doc = await findFile(`name='${q(name)}' and mimeType='${DOC}' and '${subjectFolder}' in parents`)
  doc ??= await gfetch<{ id: string }>(`${DRIVE}/files?fields=id`, { method: 'POST', body: JSON.stringify({ name, mimeType: DOC, parents: [subjectFolder] }) })
  const cur = await gfetch<{ body: { content: { endIndex: number }[] } }>(`${DOCS}/${doc!.id}?fields=body.content(endIndex)`)
  const at = Math.max(1, (cur?.body.content.at(-1)?.endIndex ?? 2) - 1)
  const linkText = 'Open the picture'
  const text = `${heading}\n${lines.join('\n')}\n${linkText}\n\n`
  const headEnd = at + heading.length
  const linkStart = at + heading.length + 1 + lines.join('\n').length + 1
  await gfetch(`${DOCS}/${doc!.id}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: [
      { insertText: { location: { index: at }, text } },
      { updateParagraphStyle: { range: { startIndex: at, endIndex: headEnd + 1 }, paragraphStyle: { namedStyleType: 'HEADING_2' }, fields: 'namedStyleType' } },
      { updateParagraphStyle: { range: { startIndex: headEnd + 1, endIndex: at + text.length }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } },
      { updateTextStyle: { range: { startIndex: linkStart, endIndex: linkStart + linkText.length }, textStyle: { link: { url: link } }, fields: 'link' } },
    ] }),
  })
}

async function copyOne(a: Attempt) {
  const question = await db.questions.get(a.questionId)
  const subject = (await db.subjects.get(a.subjectId))?.name ?? 'Other'
  if (!question) return false
  const topics = (await db.subcategories.bulkGet(a.subcategoryIds)).map((c) => c?.name).filter((n): n is string => !!n)
  const when = new Date(a.at)
  const stampText = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}${String(when.getMinutes()).padStart(2, '0')}`
  const base = `${stampText} ${question.label}`.replace(/[\\/:*?"<>|]/g, '-').slice(0, 150)
  const lines = noteFor(a, question, subject, topics)

  const subjectFolder = await folder(subject, await folder('Mistakes'))
  // Already copied (e.g. the app closed before it could note that)? Then just finish.
  let image = await findFile(`appProperties has { key='qbAttempt' and value='${a.id}' } and mimeType='image/jpeg'`)
  if (!image) {
    const pic = await composeImage(`${question.label} · ${lines[4].replace(/^(Score|Result): /, '')}`, question, a)
    if (!pic) return false
    image = await upload({ name: `${base}.jpg`, parents: [subjectFolder], description: lines.join('\n'), appProperties: { qbAttempt: a.id } }, pic)
    await upload({ name: `${base}.txt`, parents: [subjectFolder], appProperties: { qbAttemptNote: a.id } }, new Blob([lines.join('\n') + '\n'], { type: 'text/plain' }))
    await appendToDoc(subjectFolder, subject, `${when.toLocaleDateString()} – ${question.label}`, lines.slice(1), image.webViewLink ?? `https://drive.google.com/file/d/${image.id}/view`)
  }
  await db.attempts.update(a.id, { drive: 'done', updatedAt: Date.now() })
  return true
}

let running: Promise<void> | undefined
let again = false

/** Copy every waiting mistake to Google Drive. Quietly does nothing if Google isn't connected or signed in on this device. */
export function uploadMistakes(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  if (!googleConnected()) return Promise.resolve()
  if (!canUseGoogle()) {
    setStatus({ state: 'login' })
    return Promise.resolve()
  }
  if (!navigator.onLine) return Promise.resolve()
  running = (async () => {
    setStatus({ state: 'uploading', error: undefined, done: 0 })
    try {
      let done = 0
      do {
        again = false
        for (const a of await pendingDrive()) {
          if (await copyOne(a)) setStatus({ done: ++done })
        }
      } while (again)
      setStatus({ state: 'idle' })
    } catch (e) {
      const msg = (e as Error).message
      // Signed in before Drive was added: Google needs a fresh sign-in to allow Drive too.
      if (e instanceof NeedsLogin || /insufficient.*scope/i.test(msg)) setStatus({ state: 'login' })
      else setStatus({ state: 'error', error: /has not been used|is disabled/i.test(msg)
        ? 'Google Drive API or Google Docs API isn’t switched on in your Google Cloud project (step 3 of the Google account setup).'
        : msg })
    } finally {
      running = undefined
      again = false
    }
  })()
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
export function scheduleDriveUpload(delayMs = 3000) {
  clearTimeout(timer)
  timer = setTimeout(() => void uploadMistakes(), delayMs)
}
