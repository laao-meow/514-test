import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { byName } from '../lib/format'
import { Modal } from '../components/Modal'
import { Segmented } from '../components/Segmented'
import { Switch } from '../components/Switch'
import { db, live, type Subject } from '../db'
import { formatDuration, noun } from '../lib/format'
import { bySpecOrder } from '../lib/specPresets'
import { useStoredFlag } from '../lib/storage'
import { aggregate, countAttempts, periodStart, type Agg, type Period } from '../lib/stats'
import { Breakdown, PieGrid } from './stats/PieView'
import { PIE_MODES, TARGET_PER_MARK, pct, perMark, type PieMode } from './stats/shared'
import { StatsTable } from './stats/StatsTable'
import { StreakCalendar } from '../components/StreakCalendar'
import { useCountedAttempts, useMedia } from '../lib/attempts'
import { useFlashAttempts } from '../lib/flashcards'
import { FlashStats } from './stats/FlashStats'

type View = 'table' | 'pie'

const PERIODS: { id: Period; label: string }[] = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'all', label: 'All time' },
]

export function Stats() {
  const [period, setPeriod] = useState<Period>('7d')
  const [view, setView] = useState<View>('table')
  const [mode, setMode] = useState<PieMode>('scored')
  const [openSubject, setOpenSubject] = useState<string>()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // Off by default: non official questions only add their time. Remembered between visits.
  const [includeNon, setIncludeNon] = useStoredFlag('qb.statsIncludeNonOfficial', false)

  const data = useLiveQuery(async () => {
    const from = periodStart(period)
    const attempts = countAttempts(live(await db.attempts.where('at').aboveOrEqual(from).toArray()), await db.questions.toArray())
    const subjects = live(await db.subjects.toArray()).sort(byName)
    const subcats = live(await db.subcategories.toArray()).sort(bySpecOrder)
    return { ...aggregate(attempts, includeNon), subjects, subcats }
  }, [period, includeNon])

  if (!data) return null
  const { total, bySubject, bySub, subjects, subcats } = data
  // Rows/pies only for what's counted (non official questions may have added time alone).
  const counted = (a?: Agg) => !!a && a.questions > 0
  const active = subjects.filter((s) => counted(bySubject.get(s.id)))
  const subsOf = (s: Subject) => subcats.filter((c) => c.subjectId === s.id && counted(bySub.get(c.id)))

  const toggle = (subjectId: string) => setExpanded((current) => {
    const next = new Set(current)
    if (next.has(subjectId)) next.delete(subjectId)
    else next.add(subjectId)
    return next
  })

  return (
    <div className="stack">
      <div className="row-buttons">
        <h1>Stats</h1>
        <span className="spacer" />
        <Segmented options={PERIODS} value={period} onChange={setPeriod} label="Time period" />
      </div>
      <StreakSection />

      <Switch label="Include non official questions" checked={includeNon} onChange={setIncludeNon} />
      <p className="muted small">
        {includeNon
          ? 'Non official questions count as 1 mark each: correct = 1/1, incorrect = 0/1.'
          : 'Marks and charts show Exam questions only. Time spent still includes non official questions.'}
      </p>

      <div className="tiles">
        <Tile value={formatDuration(total.seconds)} label="time spent" />
        <Tile value={String(total.questions)} label={`${noun(total.questions, 'question')} done`} />
        <Tile value={`${total.scored}/${total.attempted}`} label={`marks scored (${pct(total)}%)`} />
        <Tile value={total.examAttempted ? `${Math.round(perMark(total))}s` : '—'} label={`average per mark (target ${TARGET_PER_MARK}s)`} />
      </div>

      {!active.length ? (
        <div className="card empty"><p>No questions answered in this period yet.</p></div>
      ) : (
        <>
          <div className="row-buttons">
            <Segmented options={[{ id: 'table', label: 'Table' }, { id: 'pie', label: 'Pie charts' }]} value={view} onChange={setView} label="View" />
            {view === 'pie' && <Segmented options={PIE_MODES} value={mode} onChange={setMode} label="Pie shows" />}
          </div>

          {view === 'table' ? (
            <StatsTable subjects={active} subsOf={subsOf} bySubject={bySubject} bySub={bySub} expanded={expanded} toggle={toggle} />
          ) : (
            <>
              <PieGrid mode={mode} subjects={active} subsOf={subsOf} subcats={subcats} bySubject={bySubject} bySub={bySub} onOpen={setOpenSubject} />
            </>
          )}
        </>
      )}

      <FlashStats period={period} />

      {openSubject && (() => {
        const s = subjects.find((x) => x.id === openSubject)
        if (!s) return null
        return (
          <Modal title={`${s.name}: ${PIE_MODES.find((m) => m.id === mode)!.label}`} onClose={() => setOpenSubject(undefined)} wide>
            <Segmented options={PIE_MODES} value={mode} onChange={setMode} label="Pie shows" />
            <p className="muted small">{PERIODS.find((p) => p.id === period)!.label}. {PIE_MODES.find((m) => m.id === mode)!.hint}</p>
            <Breakdown mode={mode} subject={s} subs={subsOf(s)} allSubs={subcats} bySub={bySub} agg={bySubject.get(s.id)!} />
          </Modal>
        )
      })()}
    </div>
  )
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="card tile">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  )
}

/** The streak heat map (all time, whatever period is chosen above). */
function StreakSection() {
  const attempts = useCountedAttempts()
  const flash = useFlashAttempts()
  const all = useMemo(() => attempts && flash ? [...attempts, ...flash] : undefined, [attempts, flash])
  const narrow = useMedia('(max-width: 700px)')
  return all
    ? <StreakCalendar attempts={all} weeks={narrow ? 26 : 53} />
    : <div className="card streak streak-loading muted small">Loading your streak…</div>
}
