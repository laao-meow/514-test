import { useEffect, useState } from 'react'
import { REMOTE, SYNCED_TABLES, db, setLocalChangeListener, type SyncedTable } from '../db'
import { supabase } from './cloud'

/* ---------------- What the sync engine needs from the cloud ---------------- */

export interface RemoteRow {
  kind: SyncedTable
  id: string
  data: Record<string, unknown>
  updated_at: number
  deleted: boolean
  seq: number
}

export interface Remote {
  userId: string
  pull(afterSeq: number, limit: number): Promise<RemoteRow[]>
  push(rows: Omit<RemoteRow, 'seq'>[]): Promise<void>
  upload(id: string, blob: Blob): Promise<void>
  download(id: string): Promise<Blob | null>
}

async function supabaseRemote(): Promise<Remote | undefined> {
  const sb = supabase()
  if (!sb) return undefined
  const { data } = await sb.auth.getSession()
  const userId = data.session?.user.id
  if (!userId) return undefined
  const bucket = () => sb.storage.from('images')
  return {
    userId,
    async pull(after, limit) {
      const { data, error } = await sb
        .from('records')
        .select('kind,id,data,updated_at,deleted,seq')
        .gt('seq', after)
        .order('seq')
        .limit(limit)
      if (error) throw new Error(error.message)
      return data as RemoteRow[]
    },
    async push(rows) {
      const { error } = await sb
        .from('records')
        .upsert(rows.map((r) => ({ ...r, user_id: userId })), { onConflict: 'user_id,kind,id' })
      if (error) throw new Error(error.message)
    },
    async upload(id, blob) {
      const { error } = await bucket().upload(`${userId}/${id}`, blob, { upsert: true, contentType: blob.type || 'image/webp' })
      if (error) throw new Error(error.message)
    },
    async download(id) {
      const { data, error } = await bucket().download(`${userId}/${id}`)
      if (error) return null
      return data
    },
  }
}

/* ---------------- Status, for the UI ---------------- */

export type SyncState = 'off' | 'offline' | 'syncing' | 'synced' | 'error'
export interface SyncStatus {
  state: SyncState
  lastSynced?: number
  error?: string
  /** Images still downloading/uploading. */
  pendingImages?: number
  /** The cloud database is older than the app: Calendar events / reviews can't sync until the SQL update is run. */
  needsSqlUpdate?: boolean
}

let status: SyncStatus = { state: 'off', lastSynced: Number(localStorage.getItem('qb.lastSynced')) || undefined }
const listeners = new Set<(s: SyncStatus) => void>()
function setStatus(s: Partial<SyncStatus>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l(status))
}
export function useSyncStatus() {
  const [s, set] = useState(status)
  useEffect(() => {
    listeners.add(set)
    return () => void listeners.delete(set)
  }, [])
  return s
}

/* ---------------- The engine ---------------- */

const CURSOR_KEY = 'qb.syncCursor'
/** Re-read a few rows each time, in case two devices wrote at the same moment. Harmless duplicates. */
const OVERLAP = 50
const PAGE = 500

let running: Promise<void> | undefined
let again = false
let timer: ReturnType<typeof setTimeout> | undefined

/** Sync soon (debounced), e.g. after a local change. */
function scheduleSync(delayMs = 2000) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delayMs)
}

export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    try {
      do {
        again = false
        await syncOnce()
      } while (again)
    } finally {
      running = undefined
    }
  })()
  return running
}

async function syncOnce() {
  const remote = await supabaseRemote().catch(() => undefined)
  if (!remote) return setStatus({ state: 'off', error: undefined })
  if (!navigator.onLine) return setStatus({ state: 'offline' })
  // A different account signed in on this device: start the download from scratch.
  if (localStorage.getItem('qb.syncUser') !== remote.userId) {
    localStorage.setItem('qb.syncUser', remote.userId)
    localStorage.setItem(CURSOR_KEY, '0')
  }
  setStatus({ state: 'syncing', error: undefined })
  try {
    await push(remote)
    await pull(remote)
    const now = Date.now()
    localStorage.setItem('qb.lastSynced', String(now))
    setStatus({ state: 'synced', lastSynced: now, needsSqlUpdate: status.needsSqlUpdate && (await anyDirty(NEWER_KINDS)) })
    void fetchMissingImages(remote)
  } catch (e) {
    const msg = (e as Error).message ?? String(e)
    setStatus({ state: navigator.onLine ? 'error' : 'offline', error: msg })
  }
}

async function anyDirty(kinds: SyncedTable[]) {
  for (const k of kinds) if (await db.table(k).where('_dirty').equals(1).count()) return true
  return false
}

async function push(remote: Remote) {
  // Images first, so a question never arrives on another device before its pictures.
  await uploadImages(remote)
  for (const kind of SYNCED_TABLES) {
    try {
      await pushTable(remote, kind)
    } catch (e) {
      // Databases set up before Calendar / Spaced repetition / Flashcards existed refuse these kinds until the SQL update is run.
      // Keep everything else syncing meanwhile.
      if (!NEWER_KINDS.includes(kind)) throw e
      setStatus({ needsSqlUpdate: true })
    }
  }
}

const NEWER_KINDS: SyncedTable[] = ['events', 'reviews', 'cards', 'cardReviews']

async function pushTable(remote: Remote, kind: SyncedTable) {
  const dirty = await db.table(kind).where('_dirty').equals(1).toArray()
  for (let i = 0; i < dirty.length; i += 200) {
    const batch = dirty.slice(i, i + 200)
    await remote.push(batch.map((r) => {
      const { _dirty, ...data } = r
      void _dirty
      return { kind, id: r.id, data, updated_at: r.updatedAt ?? 0, deleted: !!r.deleted }
    }))
    // Mark uploaded, unless it was edited again while uploading.
    await db.transaction('rw', db.table(kind), async (tx) => {
      ;(tx as unknown as Record<symbol, boolean>)[REMOTE] = true
      for (const r of batch) {
        const cur = await db.table(kind).get(r.id)
        if (cur && cur.updatedAt === r.updatedAt) await db.table(kind).update(r.id, { _dirty: 0 })
      }
    })
  }
}

/** Every image the bank uses: question and mark scheme crops, pictures of Pencil writing saved with mistakes, flashcard pictures. */
async function referencedImageIds() {
  const ids = new Set<string>()
  for (const q of await db.questions.toArray()) {
    if (q.deleted) continue
    q.questionImageIds.forEach((id) => ids.add(id))
    q.schemeImageIds.forEach((id) => ids.add(id))
  }
  for (const a of await db.attempts.toArray()) if (!a.deleted && a.workImageId) ids.add(a.workImageId)
  for (const c of await db.cards.toArray()) {
    if (c.deleted) continue
    if (c.frontImage) ids.add(c.frontImage)
    if (c.backImage) ids.add(c.backImage)
  }
  return ids
}

async function uploadImages(remote: Remote) {
  const ids = await referencedImageIds()
  const todo = (await db.blobs.bulkGet([...ids])).filter((b) => b && !b.uploaded)
  setStatus({ pendingImages: todo.length })
  await runLimited(todo, 4, async (b) => {
    await remote.upload(b!.id, b!.blob)
    await db.blobs.update(b!.id, { uploaded: 1 })
    setStatus({ pendingImages: Math.max(0, (status.pendingImages ?? 1) - 1) })
  })
}

async function pull(remote: Remote) {
  let cursor = Number(localStorage.getItem(CURSOR_KEY) ?? 0)
  for (;;) {
    const rows = await remote.pull(Math.max(0, cursor - OVERLAP), PAGE)
    const fresh = rows.filter((r) => r.seq > cursor - OVERLAP)
    await applyRemote(fresh)
    const max = rows.reduce((m, r) => Math.max(m, r.seq), cursor)
    const advanced = max > cursor
    cursor = max
    localStorage.setItem(CURSOR_KEY, String(cursor))
    if (rows.length < PAGE || !advanced) break
  }
}

async function applyRemote(rows: RemoteRow[]) {
  if (!rows.length) return
  const tables = SYNCED_TABLES.map((t) => db.table(t))
  await db.transaction('rw', tables, async (tx) => {
    ;(tx as unknown as Record<symbol, boolean>)[REMOTE] = true
    for (const r of rows) {
      if (!SYNCED_TABLES.includes(r.kind)) continue
      const table = db.table(r.kind)
      const local = await table.get(r.id)
      // Keep a newer local edit; it will be uploaded next time.
      if (local && local.updatedAt > r.updated_at) continue
      if (local && local.updatedAt === r.updated_at && !local._dirty) continue
      await table.put({ ...r.data, _dirty: 0 })
    }
  })
}

/** Download images this device doesn't have yet, so everything works offline later. */
async function fetchMissingImages(remote: Remote) {
  const ids = await referencedImageIds()
  const have = await db.blobs.bulkGet([...ids])
  const missing = [...ids].filter((_, i) => !have[i])
  if (!missing.length) return
  setStatus({ pendingImages: missing.length })
  await runLimited(missing, 4, async (id) => {
    const blob = await remote.download(id).catch(() => null)
    if (blob) await db.blobs.put({ id, blob, uploaded: 1 })
    setStatus({ pendingImages: Math.max(0, (status.pendingImages ?? 1) - 1) })
  })
  setStatus({ pendingImages: 0 })
}

async function runLimited<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++])
  }))
}

/* ---------------- Start-up ---------------- */

let started = false
export function startSync() {
  if (started) return
  started = true
  setLocalChangeListener(() => scheduleSync())
  window.addEventListener('online', () => scheduleSync(500))
  window.addEventListener('offline', () => status.state !== 'off' && setStatus({ state: 'offline' }))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && scheduleSync(300))
  setInterval(() => document.visibilityState === 'visible' && scheduleSync(0), 60_000)
  supabase()?.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') scheduleSync(0)
  })
  scheduleSync(0)
}

/** Forget sync progress for this device (used on sign-out). Local data is kept. */
export function resetSyncCursor() {
  localStorage.removeItem(CURSOR_KEY)
  localStorage.removeItem('qb.syncUser')
  localStorage.removeItem('qb.lastSynced')
  setStatus({ state: 'off', lastSynced: undefined })
}
