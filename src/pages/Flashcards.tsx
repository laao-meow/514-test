import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, live } from '../db'
import { dayLabel, relativeDay, today } from '../lib/dates'
import { fdb, deleteCard, isCardDue, type Card } from '../lib/flashcards'
import { byName } from '../lib/format'
import { bySpecOrder } from '../lib/specPresets'
import { CardEditor } from './flashcards/CardEditor'
import { Study } from './flashcards/Study'

const SUBJECT_KEY = 'qb.flashSubject'

/** Flashcards: pick a subject (and topics), study what's due with SM-2, add and edit cards. */
export function Flashcards() {
  const [subjectId, setSubjectId] = useState(() => localStorage.getItem(SUBJECT_KEY) ?? '')
  const [topics, setTopics] = useState<string[]>([])
  const [editing, setEditing] = useState<Card | 'new'>()
  const [session, setSession] = useState<Card[]>()
  const [showList, setShowList] = useState(false)

  const data = useLiveQuery(async () => ({
    subjects: live(await db.subjects.toArray()).sort(byName),
    subcats: live(await db.subcategories.toArray()).sort(bySpecOrder),
    cards: await fdb.cards.toArray(),
  }), [])
  if (!data) return null
  const { subjects, subcats, cards } = data
  const subject = subjects.find((s) => s.id === subjectId)
  const pickSubject = (id: string) => {
    setSubjectId(id)
    setTopics([])
    localStorage.setItem(SUBJECT_KEY, id)
  }
  const subjectTopics = subcats.filter((c) => c.subjectId === subjectId)
  const inSubject = cards.filter((c) => c.subjectId === subjectId)
  const chosen = topics.length ? inSubject.filter((c) => c.subcategoryIds.some((t) => topics.includes(t))) : inSubject
  const due = chosen.filter((c) => isCardDue(c)).sort((a, b) => a.due - b.due || a.createdAt - b.createdAt)
  const fresh = due.filter((c) => !c.lastReviewed).length
  const countFor = (topicId: string) => inSubject.filter((c) => c.subcategoryIds.includes(topicId)).length
  const topicName = (id: string) => subcats.find((c) => c.id === id)?.name ?? 'Deleted topic'

  if (session && subject) {
    const label = topics.length ? `${subject.name}: ${topics.map(topicName).join(', ')}` : subject.name
    return <Study cards={session} title={label} onDone={() => setSession(undefined)} />
  }

  const remove = async (c: Card) => {
    if (confirm('Delete this flashcard? Its past reviews stay in your stats.')) await deleteCard(c)
  }

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Flashcards</h1>
        <span className="spacer" />
        <button className="primary" onClick={() => setEditing('new')} disabled={!subjects.length}>＋ Add flashcard</button>
      </div>

      <div className="card stack">
        <label>
          <span>Subject</span>
          <select value={subject ? subjectId : ''} onChange={(e) => pickSubject(e.target.value)}>
            <option value="">Choose…</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name} ({cards.filter((c) => c.subjectId === s.id).length})</option>)}
          </select>
        </label>
        {subject && subjectTopics.some((t) => countFor(t.id)) && (
          <div className="label-like">
            <span>Topics (optional) {topics.length > 0 && <em>({topics.length} selected)</em>}</span>
            <div className="chips">
              {subjectTopics.filter((t) => countFor(t.id)).map((t) => {
                const on = topics.includes(t.id)
                return (
                  <button key={t.id} type="button" className={`chip-toggle ${on ? 'on' : ''}`} aria-pressed={on}
                    onClick={() => setTopics(on ? topics.filter((x) => x !== t.id) : [...topics, t.id])}>
                    {on ? '✓ ' : ''}{t.name} <span className="chip-count">{countFor(t.id)}</span>
                  </button>
                )
              })}
            </div>
            {!topics.length && <p className="muted small">None picked = the whole subject.</p>}
          </div>
        )}
        {subject && (
          <div className="row-buttons">
            <span>
              <strong>{due.length}</strong> {due.length === 1 ? 'card' : 'cards'} due
              {fresh > 0 && <span className="muted"> ({fresh} new)</span>}
              {!due.length && chosen.length > 0 && <span className="muted"> · next {relativeDay(Math.min(...chosen.map((c) => c.due)))}</span>}
            </span>
            <span className="spacer" />
            <button className="primary big" disabled={!due.length} onClick={() => setSession(due)}>▶ Study</button>
          </div>
        )}
        {!subjects.length && <p className="muted small">Add a subject on the Subjects page first.</p>}
        {subject && !inSubject.length && <p className="muted small">No flashcards in {subject.name} yet. Tap “＋ Add flashcard”.</p>}
      </div>

      {subject && chosen.length > 0 && (
        <div className="card stack">
          <button className="ghost flash-list-toggle" onClick={() => setShowList(!showList)} aria-expanded={showList}>
            {showList ? '▾' : '▸'} {chosen.length} {chosen.length === 1 ? 'card' : 'cards'} {topics.length ? 'in these topics' : `in ${subject.name}`}
          </button>
          {showList && (
            <ul className="flash-list">
              {[...chosen].sort((a, b) => a.due - b.due).map((c) => (
                <li key={c.id}>
                  <div className="flash-list-main">
                    <span className="flash-list-front">{c.front || '🖼 Picture'}{c.front && c.frontImage ? ' 🖼' : ''}</span>
                    <span className="muted small">
                      {c.subcategoryIds.map(topicName).join(', ')} · {!c.lastReviewed ? 'new' : isCardDue(c) ? 'due now' : `due ${dayLabel(c.due)} (${relativeDay(c.due, today())})`} · ease {c.ef.toFixed(2)}
                    </span>
                  </div>
                  <button className="ghost small" onClick={() => setEditing(c)}>Edit</button>
                  <button className="ghost small danger" onClick={() => void remove(c)}>Delete</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <details className="card">
        <summary>How the repeats work</summary>
        <div className="stack tight small muted">
          <p>Flashcards use the SuperMemo SM-2 method. After seeing the answer, pick <strong>Easy</strong> (1 mark), <strong>OK</strong> (½ mark), <strong>Hard</strong> or <strong>Again</strong> (0 marks). Keys 1–4 work too.</p>
          <p>A card comes back after 1 day, then 6 days, then each gap is the last one × the card's ease (starts at 2.5, rounded up). Easy raises the ease a little, OK keeps it, Hard and Again lower it (never below 1.3). Again starts the gaps over from 1 day.</p>
          <p>Hard and Again cards come back at the end of the session until you get them OK or Easy. Only your first answer counts for the schedule, marks, the brain and your streak.</p>
          <p>On this test site, flashcards are saved on this device only.</p>
        </div>
      </details>

      {editing && (
        <CardEditor card={editing === 'new' ? undefined : editing} subjectId={subject ? subjectId : ''} subcategoryIds={topics}
          onClose={() => setEditing(undefined)} />
      )}
    </div>
  )
}
