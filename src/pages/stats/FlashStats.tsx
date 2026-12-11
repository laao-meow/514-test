import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, live } from '../../db'
import { addDays, today } from '../../lib/dates'
import { GRADES, liveCards, type CardReview, type Grade } from '../../lib/flashcards'
import { byName, formatDuration, percent } from '../../lib/format'
import { bySpecOrder } from '../../lib/specPresets'
import { periodStart, type Period } from '../../lib/stats'

type Row = { reviews: number; scored: number; seconds: number; grades: Record<Grade, number> }
const emptyRow = (): Row => ({ reviews: 0, scored: 0, seconds: 0, grades: { easy: 0, ok: 0, hard: 0, again: 0 } })
const addTo = (row: Row, r: CardReview) => {
  row.reviews++
  row.scored += r.marks
  row.seconds += r.seconds
  row.grades[r.grade]++
}
const marks = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

/** Flashcards' own stats (each card reviewed is out of 1 mark), for the chosen period. */
export function FlashStats({ period }: { period: Period }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const data = useLiveQuery(async () => ({
    reviews: live(await db.cardReviews.where('at').aboveOrEqual(periodStart(period)).toArray()),
    cards: await liveCards(),
    subjects: live(await db.subjects.toArray()).sort(byName),
    subcats: live(await db.subcategories.toArray()).sort(bySpecOrder),
  }), [period])
  if (!data) return null
  const { reviews, cards, subjects, subcats } = data

  const total = emptyRow()
  const bySubject = new Map<string, Row>()
  const byTopic = new Map<string, Row>()
  for (const r of reviews) {
    addTo(total, r)
    const s = bySubject.get(r.subjectId) ?? emptyRow()
    addTo(s, r)
    bySubject.set(r.subjectId, s)
    for (const t of r.subcategoryIds) {
      const row = byTopic.get(t) ?? emptyRow()
      addTo(row, r)
      byTopic.set(t, row)
    }
  }
  const end = today()
  const dueToday = cards.filter((c) => c.due <= end).length
  const dueWeek = cards.filter((c) => c.due <= addDays(end, 7)).length
  const active = subjects.filter((s) => bySubject.has(s.id))
  const toggle = (id: string) => setExpanded((cur) => {
    const next = new Set(cur)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  return (
    <section className="stack flash-stats">
      <h2>Flashcards</h2>
      {!cards.length ? (
        <div className="card empty"><p>No flashcards yet. Add some on the Flashcards tab.</p></div>
      ) : (
        <>
          <div className="tiles">
            <div className="card tile"><strong>{total.reviews}</strong><span>cards reviewed</span></div>
            <div className="card tile"><strong>{marks(total.scored)}/{total.reviews}</strong><span>marks scored ({percent(total.scored, total.reviews)}%)</span></div>
            <div className="card tile"><strong>{dueToday}</strong><span>due today ({dueWeek} in the next 7 days)</span></div>
            <div className="card tile"><strong>{formatDuration(total.seconds)}</strong><span>time on flashcards</span></div>
          </div>
          <p className="muted small">{GRADES.map((g) => `${g.label} ${total.grades[g.id]}`).join(' · ')} · each card is out of 1 mark (Easy 1, OK ½, Hard and Again 0).</p>
          {active.length > 0 ? (
            <div className="card table-card">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>Subject / topic</th>
                    <th className="num">Cards</th>
                    <th className="num">Marks</th>
                    <th className="meter-col">%</th>
                    <th className="num flash-grade-col">Easy · OK · Hard · Again</th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((s) => {
                    const open = expanded.has(s.id)
                    const topicRows = open ? subcats.filter((c) => c.subjectId === s.id && byTopic.has(c.id)) : []
                    return [
                      <tr key={s.id} className="subject-row" onClick={() => toggle(s.id)} aria-expanded={open}>
                        <td>
                          <span className="caret">{open ? '▾' : '▸'}</span>
                          <span className="dot" style={{ '--c': s.color } as React.CSSProperties} />
                          {s.name}
                        </td>
                        <Cells row={bySubject.get(s.id)!} />
                      </tr>,
                      ...topicRows.map((c) => (
                        <tr key={c.id} className="sub-row">
                          <td>{c.name}</td>
                          <Cells row={byTopic.get(c.id)!} />
                        </tr>
                      )),
                    ]
                  })}
                </tbody>
              </table>
              <p className="muted small table-note">Tap a subject to see its topics. A card tagged with several topics counts fully in each of them.</p>
            </div>
          ) : <div className="card empty"><p>No flashcards reviewed in this period yet.</p></div>}
        </>
      )}
    </section>
  )
}

function Cells({ row }: { row: Row }) {
  const p = percent(row.scored, row.reviews)
  return (
    <>
      <td className="num">{row.reviews}</td>
      <td className="num">{marks(row.scored)}/{row.reviews}</td>
      <td className="meter-col">
        <span className="meter" title={`${p}% scored`}><span style={{ width: `${p}%` }} /></span>
        <span className="meter-num">{p}%</span>
      </td>
      <td className="num flash-grade-col">{GRADES.map((g) => row.grades[g.id]).join(' · ')}</td>
    </>
  )
}
