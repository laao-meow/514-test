import { useEffect, useState } from 'react'
import { TEST_SITE } from './testSite'
import { db, getSettings, type CalEvent } from '../db'
import { addDays, isoDate, parseDate, today } from './dates'
import { supabase } from './cloud'
import { reconcileReviewNotes } from './reviews'

/*
 * Google sign-in (Google Identity Services, in the browser) and two-way Google Calendar sync.
 * The user makes their own OAuth client ID in Google Cloud and pastes it into Settings.
 * Access tokens last about an hour. With the optional Supabase helper (Edge Function "google-token",
 * see supabase/functions) a long-lasting pass is kept server-side and fresh tokens come automatically,
 * on every device signed in to sync; without it, a tap on "Sync with Google" gets a new token.
 */

// Calendar (read/write) and Drive limited to files this app makes (mistake copies, folders, the Mistakes docs).
const SCOPES = 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/drive.file'
const TOKEN_KEY = 'qb.googleToken'
const CONNECTED_KEY = 'qb.googleConnected'
/** '1' = connected through the Supabase helper (stays connected, all devices). */
const HELPER_KEY = 'qb.googleHelper'
const API = 'https://www.googleapis.com/calendar/v3'

/* ---------------- Status, for the UI ---------------- */

export interface GoogleStatus {
  /** off = not connected on this device; login = needs a tap to sign in again. */
  state: 'off' | 'login' | 'syncing' | 'ok' | 'error'
  lastSynced?: number
  error?: string
}
let status: GoogleStatus = { state: localStorage.getItem(HELPER_KEY) ? 'ok' : localStorage.getItem(CONNECTED_KEY) ? 'login' : 'off' }
const listeners = new Set<(s: GoogleStatus) => void>()
function setStatus(s: Partial<GoogleStatus>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l(status))
}
export function useGoogleStatus() {
  const [s, set] = useState(status)
  useEffect(() => {
    listeners.add(set)
    return () => void listeners.delete(set)
  }, [])
  return s
}

/* ---------------- Tokens ---------------- */

interface Token { value: string; exp: number }
const readToken = (): Token | undefined => {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null
    return t && t.exp > Date.now() + 60_000 ? t : undefined
  } catch {
    return undefined
  }
}
function saveToken(accessToken: string, expiresIn = 3600): Token {
  const t = { value: accessToken, exp: Date.now() + expiresIn * 1000 }
  localStorage.setItem(TOKEN_KEY, JSON.stringify(t))
  return t
}
function forgetConnection() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(CONNECTED_KEY)
  localStorage.removeItem(HELPER_KEY)
}
export const googleConnected = () => !!localStorage.getItem(CONNECTED_KEY)
/** Connected through the Supabase helper: tokens renew by themselves. */
export const stayConnected = () => !!localStorage.getItem(HELPER_KEY)
/** A Google call can go ahead without a tap (a token now, or the helper can get one). */
export const canUseGoogle = () => !TEST_SITE && googleConnected() && (!!readToken() || stayConnected())

/* ---------------- The Supabase helper ---------------- */

class HelperError extends Error {
  readonly code: string
  constructor(message: string, code: string) {
    super(message)
    this.code = code
  }
}

/** Call the "google-token" Edge Function as the signed-in sync user. */
async function helper<T>(action: string, extra: Record<string, string> = {}): Promise<T> {
  const sb = supabase()
  if (!sb) throw new HelperError('Sync isn’t set up.', 'unavailable')
  const { data: { session } } = await sb.auth.getSession()
  if (!session) throw new HelperError('Sign in to sync first.', 'signed_out')
  const { data, error } = await sb.functions.invoke('google-token', { body: { action, ...extra } })
  if (!error) return data as T
  const res = (error as { context?: unknown }).context
  if (res instanceof Response) {
    if (res.status === 404) throw new HelperError('The Google helper isn’t set up in Supabase.', 'unavailable')
    const j = (await res.json().catch(() => undefined)) as { error?: string; message?: string } | undefined
    throw new HelperError(j?.message ?? `The Google helper said ${res.status}.`, j?.error ?? 'server')
  }
  // No answer at all: offline, or no such function (Supabase's "not found" page can't be read from the browser).
  throw new HelperError(navigator.onLine ? 'The Google helper isn’t set up in Supabase.' : 'You’re offline.', navigator.onLine ? 'unavailable' : 'offline')
}

let helperChecked: Promise<boolean> | undefined
/**
 * Whether the helper is set up and can be used (signed in to sync). Problems with its setup are thrown so
 * Settings can show them; "not set up" or "signed out" just means the hour-at-a-time way is used.
 */
function helperUsable(): Promise<boolean> {
  helperChecked ??= helper<{ connected: boolean }>('status').then(
    (r) => {
      if (r.connected && !googleConnected()) adopt()
      return true
    },
    (e) => {
      helperChecked = undefined
      if (e instanceof HelperError && ['unavailable', 'signed_out', 'offline'].includes(e.code)) return false
      throw e
    },
  )
  return helperChecked
}

/** Connected on another device: use it here too. */
function adopt() {
  localStorage.setItem(CONNECTED_KEY, '1')
  localStorage.setItem(HELPER_KEY, '1')
  setStatus({ state: 'ok', error: undefined })
}

/** On load (and now and then): pick up a connection made on another device. */
export async function checkGoogleHelper() {
  if (googleConnected()) return
  helperChecked = undefined
  try {
    await helperUsable()
  } catch {
    /* setup problems are shown in Settings */
  }
}

/** Load Google sign-in and find out about the helper before "Connect Google" is tapped (so its pop-up isn't blocked). */
export function prepareGoogle() {
  void loadGis().catch(() => undefined)
  return helperUsable().catch((e: Error) => e.message)
}

let renewing: Promise<Token | undefined> | undefined
/** A token for the next Google call: the current one, or a fresh one from the helper. */
async function ensureToken(): Promise<Token | undefined> {
  const t = readToken()
  if (t || !stayConnected()) return t
  renewing ??= (async () => {
    try {
      const r = await helper<{ access_token: string; expires_in: number }>('token')
      return saveToken(r.access_token, r.expires_in)
    } catch (e) {
      if (e instanceof HelperError && e.code === 'reconnect') {
        // Disconnected on another device, or access removed in Google.
        forgetConnection()
        setStatus({ state: 'off', error: undefined })
        return undefined
      }
      if (e instanceof HelperError && e.code === 'signed_out') return undefined
      throw e
    } finally {
      renewing = undefined
    }
  })()
  return renewing
}

/* ---------------- Sign-in ---------------- */

interface TokenResponse { access_token?: string; expires_in?: number; error?: string; error_description?: string }
interface CodeResponse { code?: string; error?: string; error_description?: string }
type GisError = { type: string; message?: string }
interface Gis {
  accounts: { oauth2: {
    initTokenClient(cfg: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: GisError) => void }): { requestAccessToken(o?: { prompt?: string }): void }
    initCodeClient(cfg: { client_id: string; scope: string; ux_mode: 'popup'; select_account?: boolean; callback: (r: CodeResponse) => void; error_callback?: (e: GisError) => void }): { requestCode(): void }
    revoke(token: string, done?: () => void): void
  } }
}
const gis = () => (window as unknown as { google?: Gis }).google
const gisError = (e: GisError) => new Error(e.type === 'popup_closed' ? 'The Google window was closed before finishing.' : e.message || e.type)

let loading: Promise<void> | undefined
function loadGis() {
  if (gis()?.accounts) return Promise.resolve()
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      loading = undefined
      reject(new Error('Could not load Google sign-in. Check your internet connection.'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** Sign in to Google (opens Google's own pop-up). Call from a button tap so the pop-up isn't blocked. */
export async function connectGoogle(): Promise<void> {
  if (TEST_SITE) throw new Error('Google is turned off on the test site.')
  const clientId = (await getSettings()).googleClientId?.trim()
  if (!clientId) throw new Error('Paste your Google client ID first (see the steps above).')
  await loadGis()
  if (await helperUsable()) {
    // Stay connected: Google gives a one-time code, the helper swaps it for a long-lasting pass.
    const code = await new Promise<string>((resolve, reject) => {
      gis()!.accounts.oauth2.initCodeClient({
        client_id: clientId,
        scope: SCOPES,
        ux_mode: 'popup',
        select_account: true,
        callback: (r) => (r.code ? resolve(r.code) : reject(new Error(r.error_description || r.error || 'Google did not allow access.'))),
        error_callback: (e) => reject(gisError(e)),
      }).requestCode()
    })
    const r = await helper<{ access_token: string; expires_in: number }>('exchange', { code, clientId })
    saveToken(r.access_token, r.expires_in)
    adopt()
    return
  }
  const first = !googleConnected()
  const resp = await new Promise<TokenResponse>((resolve, reject) => {
    gis()!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: resolve,
      error_callback: (e) => reject(gisError(e)),
    }).requestAccessToken({ prompt: first ? 'consent' : '' })
  })
  if (!resp.access_token) throw new Error(resp.error_description || resp.error || 'Google did not allow access.')
  saveToken(resp.access_token, resp.expires_in)
  localStorage.setItem(CONNECTED_KEY, '1')
  setStatus({ state: 'ok', error: undefined })
}

/** Disconnect Google: on every device when connected through the helper, else on this device. */
export async function disconnectGoogle() {
  if (stayConnected()) await helper('disconnect')
  else {
    const t = readToken()
    if (t) gis()?.accounts.oauth2.revoke(t.value)
  }
  forgetConnection()
  setStatus({ state: 'off', error: undefined })
}

export class NeedsLogin extends Error {}

/** Call a Google API with the signed-in token. Paths starting with '/' are Calendar API paths. */
export async function gfetch<T>(path: string, init: RequestInit = {}, okStatuses: number[] = [], retried = false): Promise<T | undefined> {
  const t = await ensureToken()
  if (!t) throw new NeedsLogin('Sign in to Google again.')
  const res = await fetch(path.startsWith('http') ? path : API + path, {
    ...init,
    headers: { Authorization: `Bearer ${t.value}`, ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  })
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    // With the helper, get a fresh token and try once more.
    if (stayConnected() && !retried) return gfetch<T>(path, init, okStatuses, true)
    throw new NeedsLogin('Sign in to Google again.')
  }
  if (okStatuses.includes(res.status)) return undefined
  if (!res.ok) {
    let msg = `Google said ${res.status}`
    try { msg = (await res.json()).error?.message ?? msg } catch { /* not JSON */ }
    throw Object.assign(new Error(msg), { status: res.status })
  }
  return res.status === 204 ? undefined : (await res.json()) as T
}

/* ---------------- Calendars ---------------- */

export interface GoogleCalendar { id: string; name: string; color?: string; primary: boolean }

/** The user's Google calendars. The main one always has the id 'primary'. */
export async function listCalendars(): Promise<GoogleCalendar[]> {
  const r = await gfetch<{ items: { id: string; summary: string; summaryOverride?: string; primary?: boolean; backgroundColor?: string }[] }>('/users/me/calendarList')
  return (r?.items ?? []).map((c) => ({
    id: c.primary ? 'primary' : c.id, name: c.summaryOverride ?? c.summary, color: c.backgroundColor, primary: !!c.primary,
  })).sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name))
}

const selectedCalendars = async () => (await getSettings()).googleCalendars ?? ['primary']

/* ---------------- Events: app <-> Google ---------------- */

/** Google's event colours (colorId -> name, colour), as shown in Google Calendar. */
export const EVENT_COLORS: Record<string, [string, string]> = {
  1: ['Lavender', '#7986cb'], 2: ['Sage', '#33b679'], 3: ['Grape', '#8e24aa'], 4: ['Flamingo', '#e67c73'],
  5: ['Banana', '#f6bf26'], 6: ['Tangerine', '#f4511e'], 7: ['Peacock', '#039be5'], 8: ['Graphite', '#616161'],
  9: ['Blueberry', '#3f51b5'], 10: ['Basil', '#0b8043'], 11: ['Tomato', '#d50000'],
}

const SR_MARK = '\n\n— Spaced repetition (added by Question Bank) —\n'

interface GEvent {
  id: string
  status?: string
  updated: string
  summary?: string
  description?: string
  colorId?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
  extendedProperties?: { private?: Record<string, string> }
}

/** App event ids are UUIDs; as hex they are valid Google event ids, so creating the same event twice can't duplicate it. */
const googleIdFor = (id: string) => id.replace(/-/g, '').toLowerCase()

function toGoogle(e: CalEvent) {
  const when = (ms: number) => e.allDay ? { date: isoDate(ms), dateTime: null } : { date: null, dateTime: new Date(ms).toISOString() }
  return {
    summary: e.title,
    description: (e.notes || '') + (e.srNote ? SR_MARK + e.srNote : ''),
    colorId: e.color || null,
    start: when(e.start),
    end: when(e.end),
    extendedProperties: { private: { qbId: e.id, qbSubject: e.subjectId ?? '', qbTopics: (e.subcategoryIds ?? []).join(','), qbImportant: e.important ? '1' : '0' } },
  }
}

function fromGoogle(g: GEvent): Pick<CalEvent, 'title' | 'allDay' | 'start' | 'end' | 'notes' | 'color' | 'subjectId' | 'subcategoryIds' | 'srNote' | 'important'> {
  const allDay = !!g.start?.date
  const start = allDay ? parseDate(g.start!.date!) : Date.parse(g.start?.dateTime ?? '')
  const end = allDay ? parseDate(g.end?.date ?? g.start!.date!) : Date.parse(g.end?.dateTime ?? g.start?.dateTime ?? '')
  const desc = g.description ?? ''
  const cut = desc.indexOf(SR_MARK)
  const p = g.extendedProperties?.private ?? {}
  return {
    title: g.summary ?? '(No title)',
    allDay,
    start,
    end: Math.max(end, start),
    notes: cut >= 0 ? desc.slice(0, cut) : desc,
    color: g.colorId ?? '',
    subjectId: p.qbSubject || undefined,
    subcategoryIds: p.qbTopics ? p.qbTopics.split(',') : undefined,
    srNote: cut >= 0 ? desc.slice(cut + SR_MARK.length) : undefined,
    // Events the app never changed have no star setting in Google: keep the app's own.
    ...(p.qbImportant !== undefined ? { important: p.qbImportant === '1' } : {}),
  }
}

const enc = encodeURIComponent

/** Send app changes (new, edited, deleted events) to Google Calendar. */
async function pushEvents() {
  for (const e of await db.events.where('gDirty').equals(1).toArray()) {
    let google = e.google
    if (e.deleted) {
      if (google) await gfetch(`/calendars/${enc(google.calendarId)}/events/${enc(google.eventId)}`, { method: 'DELETE' }, [404, 410])
    } else if (google) {
      let r: GEvent | undefined
      try {
        r = await gfetch<GEvent>(`/calendars/${enc(google.calendarId)}/events/${enc(google.eventId)}`, { method: 'PATCH', body: JSON.stringify(toGoogle(e)) }, [404, 410])
      } catch (err) {
        // A calendar you can only read (e.g. shared by school): keep the change (such as a star) in the app only.
        if ((err as { status?: number }).status !== 403 || /rate ?limit|quota/i.test((err as Error).message)) throw err
        await markSent(e)
        continue
      }
      google = r ? { ...google, updated: r.updated } : undefined
      if (!r) { await db.events.update(e.id, { deleted: 1, gDirty: 0, updatedAt: Date.now() }); continue } // deleted in Google meanwhile
    } else {
      const eventId = googleIdFor(e.id)
      let r: GEvent | undefined
      try {
        r = await gfetch<GEvent>('/calendars/primary/events', { method: 'POST', body: JSON.stringify({ id: eventId, ...toGoogle(e) }) })
      } catch (err) {
        // Already created (e.g. by another device): update it instead.
        if ((err as { status?: number }).status !== 409) throw err
        r = await gfetch<GEvent>(`/calendars/primary/events/${eventId}`, { method: 'PATCH', body: JSON.stringify({ status: 'confirmed', ...toGoogle(e) }) })
      }
      google = { calendarId: 'primary', eventId, updated: r!.updated }
    }
    await markSent(e, google)
  }
}

/** Done sending, unless it was edited again meanwhile. */
async function markSent(e: CalEvent, google?: CalEvent['google']) {
  const cur = await db.events.get(e.id)
  if (cur && cur.updatedAt === e.updatedAt) await db.events.update(e.id, { gDirty: 0, ...(google ? { google } : {}) })
}

/** Copy Google Calendar events between `from` and `to` into the app (new, changed and deleted ones). */
async function pullEvents(from: number, to: number) {
  for (const cal of await selectedCalendars()) {
    let pageToken = ''
    do {
      const q = `timeMin=${enc(new Date(from).toISOString())}&timeMax=${enc(new Date(to).toISOString())}&singleEvents=true&showDeleted=true&maxResults=2500${pageToken ? `&pageToken=${enc(pageToken)}` : ''}`
      const r = await gfetch<{ items: GEvent[]; nextPageToken?: string }>(`/calendars/${enc(cal)}/events?${q}`, {}, [404])
      if (!r) break // calendar removed or no longer shared
      for (const g of r.items) {
        const id = g.extendedProperties?.private?.qbId ?? `g:${cal}:${g.id}`
        const local = await db.events.get(id)
        if (local?.gDirty) continue // changed in the app; ours is sent first
        if (g.status === 'cancelled') {
          if (local && !local.deleted) await db.events.update(id, { deleted: 1, updatedAt: Date.now() })
          continue
        }
        if (local && !local.deleted && local.google?.updated === g.updated) continue
        const now = Date.now()
        await db.events.put({
          ...local, ...fromGoogle(g), id, createdAt: local?.createdAt ?? now, updatedAt: now, deleted: 0, gDirty: 0,
          google: { calendarId: cal, eventId: g.id, updated: g.updated },
        })
      }
      pageToken = r.nextPageToken ?? ''
    } while (pageToken)
  }
}

let running: Promise<void> | undefined
let again = false
let wanted = { from: 0, to: 0 }

/**
 * Two-way sync with Google Calendar, covering 3 months back to a year ahead (plus any range asked for).
 * Does nothing if Google isn't connected on this device; without the helper, asks for a tap when the hour-long token ran out.
 */
export function syncGoogle(range?: { from: number; to: number }): Promise<void> {
  const from = Math.min(addDays(today(), -92), range?.from ?? Infinity)
  const to = Math.max(addDays(today(), 366), range?.to ?? 0)
  wanted = { from: Math.min(wanted.from || from, from), to: Math.max(wanted.to, to) }
  if (!googleConnected()) return Promise.resolve()
  if (!canUseGoogle()) {
    setStatus({ state: 'login' })
    return Promise.resolve()
  }
  // Already syncing: go round once more afterwards so changes made meanwhile are sent too.
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    setStatus({ state: 'syncing', error: undefined })
    try {
      do {
        again = false
        const { from, to } = wanted
        await pushEvents()
        await pullEvents(from, to)
        if (await reconcileReviewNotes()) await pushEvents()
      } while (again)
      setStatus({ state: 'ok', lastSynced: Date.now() })
    } catch (e) {
      if (!googleConnected()) setStatus({ state: 'off' })
      else if (e instanceof NeedsLogin) setStatus({ state: 'login' })
      else setStatus({ state: 'error', error: (e as Error).message })
    } finally {
      running = undefined
      again = false
      wanted = { from: 0, to: 0 }
    }
  })()
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Sync with Google soon (after an edit in the app). */
export function scheduleGoogleSync() {
  clearTimeout(timer)
  timer = setTimeout(() => void syncGoogle(), 1500)
}
