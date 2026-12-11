import { useNow } from '../lib/dates'
import { plural } from '../lib/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Attempt } from '../db'
import { HEAT_STEPS, MISSED_COLOR, addDays, dailyAverage, dailyTotals, dayKey, heatColor, startOfDay, streaks } from '../lib/stats'

const DOW = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function StreakCalendar({ attempts, weeks = 53 }: { attempts: Attempt[]; weeks?: number }) {
  const days = useMemo(() => dailyTotals(attempts), [attempts])
  const avg = useMemo(() => dailyAverage(days), [days])
  const streak = useMemo(() => streaks(days), [days])
  const [hover, setHover] = useState<string>()
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Show the most recent weeks first on narrow screens.
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [weeks])

  const today = startOfDay(useNow())
  const todayKey = dayKey(today)
  const firstKey = [...days.keys()].sort()[0]
  // Grid ends with the week (Mon–Sun) containing today.
  const mondayIdx = (today.getDay() + 6) % 7
  const start = addDays(today, -mondayIdx - (weeks - 1) * 7)
  // One column per week, Monday at the top.
  const weekColumns = Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, weekday) => addDays(start, week * 7 + weekday)))

  const describe = (key: string) => {
    const totals = days.get(key)
    const date = new Date(key + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    if (!totals) return `${date}: nothing done`
    const pct = avg ? Math.round((totals.marks / avg) * 100) : 100
    return `${date}: ${totals.marks} marks attempted (${pct}% of your average), ${plural(totals.questions, 'question')}, ${totals.scored}/${totals.marks} scored`
  }

  return (
    <div className="card stack tight streak">
      <div className="streak-head">
        <div className="streak-num">
          <strong>{streak.current}</strong>
          <span>day streak{streak.current > 0 && !streak.doneToday ? ' · do a question today to keep it' : ''}</span>
        </div>
        <div className="streak-side">
          <span><strong>{streak.longest}</strong> longest</span>
          <span><strong>{avg.toFixed(1)}</strong> marks/day average</span>
        </div>
      </div>
      <div className="cal-scroll" ref={scroller}>
        <div className="cal" style={{ gridTemplateColumns: `28px repeat(${weeks}, 13px)` }}>
          <div />
          {weekColumns.map((column, i) => {
            // Label a week with its month when the 1st falls in it (and always the first week).
            const firstOfMonth = column.find((date) => date.getDate() === 1)
            return <div key={i} className="cal-month">{firstOfMonth || i === 0 ? MONTHS[(firstOfMonth ?? column[0]).getMonth()] : ''}</div>
          })}
          {DOW.map((label, row) => (
            <Row key={row} label={label}>
              {weekColumns.map((column) => {
                const date = column[row]
                const key = dayKey(date)
                if (date > today) return <div key={key} className="cal-cell future" />
                if (!firstKey || key < firstKey) return <div key={key} className="cal-cell before" title="Before you started" />
                const totals = days.get(key)
                return (
                  <div
                    key={key}
                    className={`cal-cell ${key === todayKey ? 'today' : ''}`}
                    style={{ background: heatColor(totals?.marks ?? 0, avg) }}
                    aria-label={key}
                    onMouseEnter={() => setHover(key)}
                    onMouseLeave={() => setHover(undefined)}
                    onClick={() => setHover(key)}
                  />
                )
              })}
            </Row>
          ))}
        </div>
      </div>
      <p className="muted small cal-readout" aria-live="polite">
        {hover ? describe(hover) : 'Tap or hover a day for details.'}
      </p>
      <div className="cal-legend" aria-label="Colour key: marks attempted compared with your daily average">
        <span className="muted small">Missed</span>
        <span className="cal-cell" style={{ background: MISSED_COLOR }} title="Missed day" />
        {HEAT_STEPS.map((s) => <span key={s.label} className="cal-cell" style={{ background: s.color }} title={`${s.label} of your daily average`} />)}
        <span className="muted small">Exceptional</span>
      </div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="cal-dow">{label}</div>
      {children}
    </>
  )
}
