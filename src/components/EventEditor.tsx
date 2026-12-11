import { useState } from 'react'
import { db, stamp, type Base, type CalEvent } from '../db'
import { addDays, atTime, hhmm, isoDate, parseDate, startOfDay } from '../lib/dates'
import { EVENT_COLORS, scheduleGoogleSync } from '../lib/google'
import { reconcileReviewNotes } from '../lib/reviews'
import { Modal } from './Modal'
import { MultiCategoryPicker } from './MultiCategoryPicker'
import { Switch } from './Switch'

export type NewEvent = Pick<CalEvent, 'start' | 'end' | 'allDay'>

/** Add or edit a calendar event: title, times, star, colour, subject and topics, notes. */
export function EventEditor({ event, draft, onClose }: { event?: CalEvent; draft?: NewEvent; onClose: () => void }) {
  const base = event ?? { title: '', notes: '', color: '', ...draft! }
  const [title, setTitle] = useState(base.title)
  const [allDay, setAllDay] = useState(base.allDay)
  const [startDate, setStartDate] = useState(isoDate(base.start))
  // All-day events end at midnight after their last day; the form shows the last day itself.
  const [endDate, setEndDate] = useState(isoDate(base.allDay ? addDays(base.end, -1) : base.end))
  const [startTime, setStartTime] = useState(base.allDay ? '09:00' : hhmm(base.start))
  const [endTime, setEndTime] = useState(base.allDay ? '10:00' : hhmm(base.end))
  const [color, setColor] = useState(base.color)
  const [subjectId, setSubjectId] = useState(event?.subjectId ?? '')
  const [topics, setTopics] = useState(event?.subcategoryIds ?? [])
  const [notes, setNotes] = useState(base.notes)
  const [important, setImportant] = useState(!!event?.important)
  const [error, setError] = useState<string>()

  const save = async () => {
    const start = allDay ? parseDate(startDate) : atTime(parseDate(startDate), startTime)
    const end = allDay ? addDays(parseDate(endDate), 1) : atTime(parseDate(endDate), endTime)
    if (!startDate || !endDate) return setError('Choose a date.')
    if (end <= start) return setError(allDay ? 'The last day can’t be before the first day.' : 'The end must be after the start.')
    const fields = {
      title: title.trim() || '(No title)', allDay, start, end, notes, color, important,
      subjectId: subjectId || undefined, subcategoryIds: subjectId ? topics : undefined,
    }
    if (event) await db.events.update(event.id, { ...fields, gDirty: 1, updatedAt: Date.now() })
    else await db.events.add(stamp<Omit<CalEvent, keyof Base>>({ ...fields, gDirty: 1 }))
    await reconcileReviewNotes()
    scheduleGoogleSync()
    onClose()
  }
  const remove = async () => {
    if (!event || !confirm(`Delete “${event.title}”?${event.google ? ' It will also be deleted from Google Calendar.' : ''}`)) return
    await db.events.update(event.id, { deleted: 1, gDirty: 1, updatedAt: Date.now() })
    await reconcileReviewNotes()
    scheduleGoogleSync()
    onClose()
  }

  return (
    <Modal title={event ? 'Edit event' : 'New event'} onClose={onClose}>
      <div className="stack tight event-editor">
        <label><span>Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Maths revision" autoFocus={!event} /></label>
        <Switch label="All day" checked={allDay} onChange={setAllDay} />
        <Switch label="Important ⭐ (shows in the month view)" checked={important} onChange={setImportant} />
        <div className="field-pair">
          <label><span>{allDay ? 'First day' : 'Starts'}</span>
            <input type="date" value={startDate} onChange={(e) => {
              // Keep the length when moving the start.
              const shift = parseDate(e.target.value) - parseDate(startDate)
              setStartDate(e.target.value)
              if (e.target.value && endDate) setEndDate(isoDate(startOfDay(parseDate(endDate) + shift + 43_200_000)))
            }} />
          </label>
          {!allDay && <label><span>&nbsp;</span><input type="time" aria-label="Start time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>}
        </div>
        <div className="field-pair">
          <label><span>{allDay ? 'Last day' : 'Ends'}</span><input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
          {!allDay && <label><span>&nbsp;</span><input type="time" aria-label="End time" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>}
        </div>
        <div className="label-like">
          <span>Colour</span>
          <div className="swatches">
            <button type="button" className={`swatch default ${color === '' ? 'on' : ''}`} onClick={() => setColor('')} title="Default (subject colour)" aria-label="Default colour">A</button>
            {Object.entries(EVENT_COLORS).map(([id, [name, hex]]) => (
              <button key={id} type="button" className={`swatch ${color === id ? 'on' : ''}`} style={{ background: hex }} onClick={() => setColor(id)} title={name} aria-label={name} />
            ))}
          </div>
        </div>
        <MultiCategoryPicker
          subjectId={subjectId}
          subcategoryIds={topics}
          allowCreate={false}
          optional
          onChange={(s, t) => { setSubjectId(s); setTopics(t) }}
        />
        <label><span>Notes</span><textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else about this event" /></label>
        {event?.srNote && <div className="sr-note"><strong>Spaced repetition</strong>{event.srNote.split('\n').map((l) => <div key={l}>{l.replace('Spaced repetition due: ', '• ')}</div>)}</div>}
        {event?.google && <p className="muted small">Also in your Google Calendar: changes here are copied there.</p>}
        {error && <p className="error">{error}</p>}
        <div className="row-buttons">
          {event && <button className="ghost danger" onClick={remove}>Delete</button>}
          <span className="spacer" />
          <button className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save}>Save</button>
        </div>
      </div>
    </Modal>
  )
}
