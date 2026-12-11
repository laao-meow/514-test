import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { byName } from '../lib/format'
import { db, getSettings, live, saveSettings, type Review } from '../db'
import { DAY_MS, dayLabel, isoDate, parseDate, relativeDay, today } from '../lib/dates'
import { scheduleGoogleSync } from '../lib/google'
import { DEFAULT_PASS_PCT, REVIEW_GAPS, addReview, completeReview, isDue, reconcileReviewNotes } from '../lib/reviews'
import { go } from '../lib/router'
import { bySpecOrder } from '../lib/specPresets'
import { loadActive, pickNext, saveActive } from './practice/session'

const GAP_TEXT = ['3 days', '1 week', '2 weeks', '1 month']

/** Topics on spaced repetition: add one, see what's due, practise it or tick it off. */
export function Reviews() {
  const data = useLiveQuery(async () => ({
    reviews: live(await db.reviews.toArray()).sort((a, b) => a.due - b.due),
    subjects: live(await db.subjects.toArray()).sort(byName),
    subcats: live(await db.subcategories.toArray()).sort(bySpecOrder),
    passPct: (await getSettings()).reviewPassPct ?? DEFAULT_PASS_PCT,
  }), [])
  const [message, setMessage] = useState<string>()
  if (!data) return null
  const { reviews, subjects, subcats } = data
  const topicName = (r: Review) => subcats.find((c) => c.id === r.subcategoryId)?.name ?? 'Deleted topic'
  const subjectName = (r: Review) => subjects.find((s) => s.id === r.subjectId)?.name ?? ''

  const due = reviews.filter(isDue)
  const upcoming = reviews.filter((r) => !r.finished && !isDue(r))
  const finished = reviews.filter((r) => r.finished)

  const after = async () => {
    await reconcileReviewNotes()
    scheduleGoogleSync()
  }
  const markDone = async (r: Review) => {
    const { due: next, finished } = await completeReview(r)
    await after()
    setMessage(finished ? `${topicName(r)}: done, and that was its last review before the stop date.` : `${topicName(r)}: done. Next review ${dayLabel(next)} (${relativeDay(next)}).`)
  }
  const practise = async (r: Review) => {
    if (loadActive() && !confirm('This ends the practice session you have open. Carry on?')) return
    const first = await pickNext(r.subjectId, [r.subcategoryId], [])
    if (!first) return setMessage(`There are no questions tagged “${topicName(r)}” yet. Use “Mark done” after revising it another way.`)
    saveActive({
      subjectId: r.subjectId, picked: [r.subcategoryId], kind: 'all', review: r.id,
      questionId: first.id, phase: 'question', elapsedMs: 0, runningSince: Date.now(), recent: [first.id],
      totals: { count: 0, scored: 0, available: 0, seconds: 0 },
    })
    go('practice')
  }
  const remove = async (r: Review) => {
    if (!confirm(`Take “${topicName(r)}” off spaced repetition?`)) return
    await db.reviews.update(r.id, { deleted: 1, updatedAt: Date.now() })
    await after()
  }
  const setStop = async (r: Review, v: string) => {
    const stopOn = v ? parseDate(v) : undefined
    await db.reviews.update(r.id, { stopOn, finished: stopOn !== undefined && r.due > stopOn ? 1 : 0, updatedAt: Date.now() })
    await after()
  }

  return (
    <div className="stack narrow">
      <h1>Spaced repetition</h1>
      <AddTopic subjects={subjects} subcats={subcats} taken={new Set(reviews.filter((r) => !r.finished).map((r) => r.subcategoryId))} onAdded={async (name, due) => {
        await after()
        setMessage(`${name} added. First review ${dayLabel(due)} (in 3 days).`)
      }} />
      {message && <p className="notice">{message}</p>}

      <div className="card stack tight">
        <h2>Due now</h2>
        {!due.length && <p className="muted small">Nothing due. {upcoming.length ? `Next: ${topicName(upcoming[0])}, ${relativeDay(upcoming[0].due)}.` : ''}</p>}
        {due.map((r) => (
          <div key={r.id} className="review-row due">
            <div className="review-info">
              <strong>{topicName(r)}</strong>
              <span className="muted small">{subjectName(r)} · {r.due < today() ? `due ${relativeDay(r.due)}` : 'due today'} · review {r.history.length + 1}</span>
            </div>
            <button className="primary" onClick={() => practise(r)}>▶ Practise</button>
            <button onClick={() => markDone(r)}>✓ Mark done</button>
          </div>
        ))}
        {!!due.length && <p className="muted small">Practise asks questions from just that topic until you tap “Finish review”. Scoring under {data.passPct}% steps the next gap back to the previous, shorter one.</p>}
      </div>

      <div className="card stack tight">
        <h2>Coming up</h2>
        {!upcoming.length && <p className="muted small">No topics waiting. Add one above.</p>}
        {upcoming.map((r) => <ReviewRow key={r.id} r={r} topic={topicName(r)} subject={subjectName(r)} onStop={setStop} onRemove={remove} />)}
      </div>

      {!!finished.length && (
        <details className="card">
          <summary><h2 className="inline">Finished ({finished.length})</h2></summary>
          {finished.map((r) => <ReviewRow key={r.id} r={r} topic={topicName(r)} subject={subjectName(r)} onStop={setStop} onRemove={remove} />)}
        </details>
      )}

      <div className="card stack tight">
        <h2>How it works</h2>
        <p className="muted small">Reviews come round 3 days after adding a topic, then 1 week later, then 2 weeks later, then every month until you remove it or its stop date passes. Each gap counts from the day you actually did the review. Due topics are also noted under that subject’s next event on the Calendar.</p>
        <label className="inline-field">
          <span>Step back if a review scores under</span>
          <input type="number" min={0} max={100} step={5} value={data.passPct} onChange={(e) => saveSettings({ reviewPassPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
          <span>%</span>
        </label>
      </div>
    </div>
  )
}

function AddTopic({ subjects, subcats, taken, onAdded }: {
  subjects: { id: string; name: string }[]
  subcats: { id: string; subjectId: string; name: string }[]
  taken: Set<string>
  onAdded: (name: string, due: number) => void
}) {
  const [subjectId, setSubjectId] = useState('')
  const [topicId, setTopicId] = useState('')
  const [stop, setStop] = useState('')
  const topics = subcats.filter((c) => c.subjectId === subjectId)
  const add = async () => {
    await addReview(subjectId, topicId, stop ? parseDate(stop) : undefined)
    onAdded(topics.find((t) => t.id === topicId)?.name ?? '', today() + REVIEW_GAPS[0] * DAY_MS)
    setTopicId('')
    setStop('')
  }
  return (
    <div className="card stack tight">
      <h2>Add a topic</h2>
      <label><span>Subject</span>
        <select value={subjectId} onChange={(e) => { setSubjectId(e.target.value); setTopicId('') }}>
          <option value="">Choose…</option>
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {subjectId && (
        <label><span>Topic</span>
          <select value={topicId} onChange={(e) => setTopicId(e.target.value)}>
            <option value="">Choose…</option>
            {topics.map((t) => <option key={t.id} value={t.id} disabled={taken.has(t.id)}>{t.name}{taken.has(t.id) ? ' (already on)' : ''}</option>)}
          </select>
        </label>
      )}
      <label><span>Stop on (optional, e.g. your exam day)</span><input type="date" value={stop} min={isoDate(today())} onChange={(e) => setStop(e.target.value)} /></label>
      <button className="primary" disabled={!topicId} onClick={add}>Add to spaced repetition</button>
    </div>
  )
}

function ReviewRow({ r, topic, subject, onStop, onRemove }: {
  r: Review
  topic: string
  subject: string
  onStop: (r: Review, v: string) => void
  onRemove: (r: Review) => void
}) {
  const last = r.history.at(-1)
  return (
    <div className="review-row">
      <div className="review-info">
        <strong>{topic}</strong>
        <span className="muted small">
          {subject} · {r.finished ? 'finished' : `next ${dayLabel(r.due)} (${relativeDay(r.due)}) · after a ${GAP_TEXT[r.step]} gap`}
          {last && ` · last ${last.score !== undefined ? `${Math.round(last.score * 100)}%` : 'ticked off'} ${relativeDay(last.at)}`}
        </span>
        <label className="inline-field small">
          <span>Stop on</span>
          <input type="date" value={r.stopOn ? isoDate(r.stopOn) : ''} onChange={(e) => onStop(r, e.target.value)} />
        </label>
      </div>
      <button className="ghost small danger" onClick={() => onRemove(r)}>Remove</button>
    </div>
  )
}
