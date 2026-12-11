/** Local-time date helpers for the Calendar and Spaced repetition tabs. */
import { useEffect, useState } from 'react'

export const DAY_MS = 86_400_000

/** Local midnight at the start of the day containing `ms`. */
export function startOfDay(ms: number) {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Add whole days in local time (safe across clock changes). */
export function addDays(ms: number, days: number) {
  const d = new Date(ms)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

export const today = () => startOfDay(Date.now())

/** 'YYYY-MM-DD' in local time (for <input type="date"> and Google all-day events). */
export function isoDate(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Local midnight of a 'YYYY-MM-DD' string. */
export function parseDate(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** 'HH:MM' in local time (for <input type="time">). */
export function hhmm(ms: number) {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A day (local midnight) plus an 'HH:MM' time. */
export function atTime(day: number, time: string) {
  const [h, m] = time.split(':').map(Number)
  const d = new Date(day)
  d.setHours(h || 0, m || 0, 0, 0)
  return d.getTime()
}

export const dayLabel = (ms: number, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(ms).toLocaleDateString(undefined, opts)

export const timeLabel = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** "today", "tomorrow", "in 5 days", "3 days ago". */
export function relativeDay(day: number, from = today()) {
  const n = Math.round((startOfDay(day) - from) / DAY_MS)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}

/** The current time, updated every minute (for "now" lines and today's date). */
export function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}
