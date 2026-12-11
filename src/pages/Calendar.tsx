import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EventEditor, type NewEvent } from '../components/EventEditor'
import { db, live, type CalEvent, type Subject } from '../db'
import { addDays, dayLabel, startOfDay, timeLabel, today, useNow } from '../lib/dates'
import { EVENT_COLORS, connectGoogle, prepareGoogle, syncGoogle, useGoogleStatus } from '../lib/google'
import { toggleImportant } from '../lib/events'
import { go } from '../lib/router'

const HOUR_PX = 48
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** The colour an event is drawn in: its own colour, else its subject's, else the app's blue. */
function eventColor(e: CalEvent, subjects: Map<string, Subject>) {
  return EVENT_COLORS[e.color]?.[1] ?? (e.subjectId && subjects.get(e.subjectId)?.color) ?? '#2563eb'
}

/** Whether an event covers any part of the day starting at `day`. */
const covers = (e: CalEvent, day: number) => e.start < addDays(day, 1) && e.end > day

/** Month view; tapping a day opens it hour by hour. Events come from the app and Google Calendar (two-way). */
export function Calendar() {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime() })
  const [day, setDay] = useState<number>()
  const [editing, setEditing] = useState<{ event?: CalEvent; draft?: NewEvent }>()

  // The 6 weeks shown for the month (Monday first), or just the open day.
  const gridStart = useMemo(() => { const d = new Date(month); return addDays(month, -((d.getDay() + 6) % 7)) }, [month])
  const from = day ?? gridStart
  const to = day ? addDays(day, 1) : addDays(gridStart, 42)

  const events = useLiveQuery(async () => live(await db.events.where('start').below(to).toArray())
    .filter((e) => e.end > from).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start), [from, to]) ?? []
  const subjects = useLiveQuery(async () => new Map(live(await db.subjects.toArray()).map((s) => [s.id, s])), []) ?? new Map()

  useEffect(() => { void syncGoogle({ from, to }) }, [from, to])

  const newAt = (start: number, allDay = false) => setEditing({ draft: allDay
    ? { start: startOfDay(start), end: addDays(startOfDay(start), 1), allDay }
    : { start, end: start + 3_600_000, allDay } })

  return (
    <div className="stack calendar-page">
      <div className="cal-head">
        {day && <button className="ghost back" onClick={() => setDay(undefined)}>‹ Month</button>}
        <div className="cal-nav">
          {day ? (
            <>
              <button className="icon-btn" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>‹</button>
              <h1 className="cal-title">{dayLabel(day, { weekday: 'short', day: 'numeric', month: 'long' })}</h1>
              <button className="icon-btn" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>›</button>
            </>
          ) : (
            <>
              <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(new Date(new Date(month).setMonth(new Date(month).getMonth() - 1)).getTime())}>‹</button>
              <h1 className="cal-title">{new Date(month).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h1>
              <button className="icon-btn" aria-label="Next month" onClick={() => setMonth(new Date(new Date(month).setMonth(new Date(month).getMonth() + 1)).getTime())}>›</button>
              <button className="ghost small" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1).getTime()) }}>Today</button>
            </>
          )}
        </div>
        <button className="primary add" onClick={() => newAt((day ?? today()) + 9 * 3_600_000)}>+ Add event</button>
      </div>
      <GoogleBar range={{ from, to }} />
      {day
        ? <DayView day={day} events={events.filter((e) => covers(e, day))} subjects={subjects} onOpen={(event) => setEditing({ event })} onNew={newAt} />
        : <>
            <p className="muted small">Showing ⭐ starred events only. Tap a day to see everything.</p>
            <MonthGrid month={month} gridStart={gridStart} events={events.filter((e) => e.important)} subjects={subjects} onDay={setDay} />
          </>}
      {editing && <EventEditor {...editing} onClose={() => setEditing(undefined)} />}
    </div>
  )
}

function GoogleBar({ range }: { range: { from: number; to: number } }) {
  const g = useGoogleStatus()
  const [error, setError] = useState<string>()
  // Ready Google's sign-in before the tap, so its pop-up isn't blocked.
  useEffect(() => { if (g.state === 'login') void prepareGoogle() }, [g.state])
  const signIn = async () => {
    setError(undefined)
    try {
      await connectGoogle()
      await syncGoogle(range)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  if (g.state === 'off') return <p className="muted small">Showing events added in the app. <a href="#/settings" onClick={() => go('settings')}>Connect Google Calendar in Settings</a> to see and edit your Google events here too.</p>
  return (
    <p className="muted small google-bar">
      {g.state === 'syncing' && 'Google Calendar: syncing…'}
      {g.state === 'ok' && 'Google Calendar: up to date.'}
      {g.state === 'login' && <>Google Calendar sign-in ran out. <button className="small" onClick={signIn}>Sync with Google</button></>}
      {g.state === 'error' && <>Google Calendar: {g.error} <button className="small" onClick={() => syncGoogle(range)}>Try again</button></>}
      {error && <span className="error"> {error}</span>}
    </p>
  )
}

function MonthGrid({ month, gridStart, events, subjects, onDay }: {
  month: number
  gridStart: number
  events: CalEvent[]
  subjects: Map<string, Subject>
  onDay: (day: number) => void
}) {
  const now = today()
  const thisMonth = new Date(month).getMonth()
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  return (
    <div className="month-grid card">
      {WEEKDAYS.map((w) => <div key={w} className="weekday">{w}</div>)}
      {days.map((d) => {
        const list = events.filter((e) => covers(e, d))
        return (
          <button
            key={d}
            className={`month-day ${new Date(d).getMonth() !== thisMonth ? 'other' : ''} ${d === now ? 'today' : ''}`}
            onClick={() => onDay(d)}
            aria-label={`${dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })}: ${list.length} starred events`}
          >
            <span className="day-num">{new Date(d).getDate()}</span>
            <span className="day-events">
              {list.slice(0, 3).map((e) => (
                <span key={e.id} className="day-chip" style={{ '--c': eventColor(e, subjects) } as React.CSSProperties}>
                  <span className="chip-text">{e.title}</span>
                </span>
              ))}
              {list.length > 3 && <span className="more">+{list.length - 3}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Lay out overlapping timed events side by side: each gets a column and the number of columns in its group. */
function layout(events: CalEvent[], day: number) {
  const items = events.map((e) => ({ e, top: Math.max(e.start, day), bottom: Math.min(e.end, addDays(day, 1)), col: 0, cols: 1 }))
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom)
  let group: typeof items = []
  let groupEnd = 0
  const finish = () => { const n = Math.max(...group.map((g) => g.col)) + 1; group.forEach((g) => (g.cols = n)) }
  for (const it of items) {
    if (group.length && it.top >= groupEnd) { finish(); group = []; groupEnd = 0 }
    const used = new Set(group.filter((g) => g.bottom > it.top).map((g) => g.col))
    while (used.has(it.col)) it.col++
    group.push(it)
    groupEnd = Math.max(groupEnd, it.bottom)
  }
  if (group.length) finish()
  return items
}

function DayView({ day, events, subjects, onOpen, onNew }: {
  day: number
  events: CalEvent[]
  subjects: Map<string, Subject>
  onOpen: (e: CalEvent) => void
  onNew: (start: number, allDay?: boolean) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const isToday = day === today()
  // Start the view near the current time today, otherwise at 7 am.
  useLayoutEffect(() => {
    const hour = isToday ? Math.max(0, new Date().getHours() - 1) : 7
    scroller.current?.scrollTo({ top: hour * HOUR_PX })
  }, [day, isToday])
  const allDay = events.filter((e) => e.allDay)
  const timed = layout(events.filter((e) => !e.allDay), day)
  const now = useNow()
  const nowTop = ((now - day) / 3_600_000) * HOUR_PX

  return (
    <div className="card day-view">
      <div className="all-day-row">
        <span className="hour-label">All day</span>
        <div className="all-day-list">
          {allDay.map((e) => <EventBlock key={e.id} e={e} subjects={subjects} onOpen={onOpen} />)}
          <button className="ghost small" onClick={() => onNew(day, true)}>+ All-day</button>
        </div>
      </div>
      <div className="timeline-scroll" ref={scroller}>
        <div className="timeline" style={{ height: 24 * HOUR_PX }}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="hour-row" style={{ top: h * HOUR_PX, height: HOUR_PX }} onClick={() => onNew(day + h * 3_600_000)}>
              <span className="hour-label">{timeLabel(new Date(day).setHours(h))}</span>
            </div>
          ))}
          {isToday && <div className="now-line" style={{ top: nowTop }} />}
          {timed.map(({ e, top, bottom, col, cols }) => (
            <EventBlock
              key={e.id}
              e={e}
              subjects={subjects}
              onOpen={onOpen}
              style={{
                top: ((top - day) / 3_600_000) * HOUR_PX,
                height: Math.max(22, ((bottom - top) / 3_600_000) * HOUR_PX - 2),
                left: `calc(var(--label-w) + (100% - var(--label-w)) * ${col / cols})`,
                width: `calc((100% - var(--label-w)) / ${cols} - 4px)`,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

/** One event in the day view (timed ones get a position), with a ☆/⭐ button to star it. */
function EventBlock({ e, subjects, onOpen, style }: { e: CalEvent; subjects: Map<string, Subject>; onOpen: (e: CalEvent) => void; style?: React.CSSProperties }) {
  const subject = e.subjectId ? subjects.get(e.subjectId)?.name : undefined
  return (
    <div className={`event-wrap ${style ? 'timed' : ''}`} style={{ ...style, '--c': eventColor(e, subjects) } as React.CSSProperties}>
      <button className="event-block" onClick={(ev) => { ev.stopPropagation(); onOpen(e) }}>
        <strong>{e.title}</strong>
        <span className="event-meta">
          {!e.allDay && `${timeLabel(e.start)} – ${timeLabel(e.end)}`}
          {subject && `${e.allDay ? '' : ' · '}${subject}`}
        </span>
        {e.srNote && <span className="event-sr">{e.srNote.split('\n').map((l) => <span key={l}>🔁 {l.replace('Spaced repetition due: ', '')}</span>)}</span>}
        {e.notes && <span className="event-notes">{e.notes}</span>}
      </button>
      <button
        className={`event-star ${e.important ? 'on' : ''}`}
        aria-label={e.important ? `Unstar “${e.title}”` : `Star “${e.title}” as important`}
        aria-pressed={!!e.important}
        title={e.important ? 'Starred: shows in the month view' : 'Star: show in the month view'}
        onClick={(ev) => { ev.stopPropagation(); void toggleImportant(e) }}
      >
        {e.important ? '★' : '☆'}
      </button>
    </div>
  )
}
