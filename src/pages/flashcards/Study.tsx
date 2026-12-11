import { useCallback, useEffect, useRef, useState } from 'react'
import { GRADES, answerCard, intervalText, schedule, type Card, type Grade } from '../../lib/flashcards'
import { StoredImage } from '../../components/StoredImage'

/**
 * One study session (SM-2). Each card's first answer counts (schedule + marks). Hard and Again cards
 * come back at the end of the session until they get OK or Easy (step 7); those extra goes change nothing.
 */
export function Study({ cards, title, onDone }: { cards: Card[]; title: string; onDone: () => void }) {
  const [queue, setQueue] = useState(() => cards.map((c) => c.id))
  const [revealed, setRevealed] = useState(false)
  const [answered, setAnswered] = useState<Map<string, Grade>>(new Map())
  const shownAt = useRef(0)
  const [byId] = useState(() => new Map(cards.map((c) => [c.id, c])))
  const card = queue.length ? byId.get(queue[0]) : undefined
  // Time each card from when it appears (for time spent in Stats and the brain's "minutes").
  useEffect(() => { shownAt.current = Date.now() }, [queue])
  const extra = !!card && answered.has(card.id)

  const grade = useCallback(async (g: Grade) => {
    if (!card || !revealed) return
    if (!answered.has(card.id)) {
      await answerCard(card, g, (Date.now() - shownAt.current) / 1000)
      setAnswered((m) => new Map(m).set(card.id, g))
    }
    // Step 7: under OK (grade < 4) → again at the end of this session.
    setQueue((q) => (g === 'hard' || g === 'again' ? [...q.slice(1), q[0]] : q.slice(1)))
    setRevealed(false)
  }, [card, revealed, answered])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setRevealed(true) }
      const g = GRADES[Number(e.key) - 1]
      if (revealed && g) void grade(g.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [revealed, grade])

  if (!card) {
    const grades = [...answered.values()]
    const scored = grades.reduce((sum, g) => sum + GRADES.find((x) => x.id === g)!.marks, 0)
    return (
      <div className="card empty">
        <h2>Session done</h2>
        <p>{answered.size} {answered.size === 1 ? 'card' : 'cards'} reviewed · {fmt(scored)}/{answered.size} marks</p>
        <p className="muted small">{GRADES.map((g) => `${g.label} ${grades.filter((x) => x === g.id).length}`).join(' · ')}</p>
        <button className="primary" onClick={onDone}>Back to flashcards</button>
      </div>
    )
  }

  const left = new Set(queue).size
  return (
    <div className="stack flash-study">
      <div className="row-buttons">
        <strong>{title}</strong>
        <span className="muted small">{left} {left === 1 ? 'card' : 'cards'} left</span>
        <span className="spacer" />
        <button className="ghost" onClick={onDone}>End session</button>
      </div>
      {extra && <p className="muted small flash-extra">Extra go: practise until you get it OK or Easy. This doesn't change its schedule or marks.</p>}
      {!card.reps && !card.lastReviewed && !extra && <span className="flash-new">New card</span>}
      <div className="card flash-face">
        <span className="flash-label">Question</span>
        {card.front && <p className="flash-text">{card.front}</p>}
        {card.frontImage && <StoredImage id={card.frontImage} className="flash-img" alt="Question picture" />}
      </div>
      {revealed ? (
        <>
          <div className="card flash-face answer">
            <span className="flash-label">Answer</span>
            {card.back && <p className="flash-text">{card.back}</p>}
            {card.backImage && <StoredImage id={card.backImage} className="flash-img" alt="Answer picture" />}
          </div>
          <div className="flash-grades">
            {GRADES.map((g, i) => (
              <button key={g.id} className={`grade-${g.id}`} onClick={() => void grade(g.id)}>
                <span>{i + 1} · {g.label}</span>
                {!extra && <small>{intervalText(schedule(card, g.q).interval)}</small>}
              </button>
            ))}
          </div>
        </>
      ) : (
        <button className="primary big" onClick={() => setRevealed(true)}>Show answer</button>
      )}
    </div>
  )
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
