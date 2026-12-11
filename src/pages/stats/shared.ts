import { percent } from '../../lib/format'
import type { Agg } from '../../lib/stats'

export type PieMode = 'scored' | 'practice' | 'lost'

export const PIE_MODES: { id: PieMode; label: string; hint: string }[] = [
  { id: 'scored', label: 'Scored vs lost', hint: 'Share of attempted marks you scored.' },
  { id: 'practice', label: 'Practice share', hint: 'Where your attempted marks went, by subcategory.' },
  { id: 'lost', label: 'Lost-marks share', hint: 'Where your lost marks came from, by subcategory.' },
]
export const TARGET_PER_MARK = 45

/** Percentage of attempted marks scored. */
export const pct = (a: Agg) => percent(a.scored, a.attempted)
/** Average seconds per mark on Exam questions (the 45 s target only applies to them). */
export const perMark = (a: Agg) => (a.examAttempted ? a.examSeconds / a.examAttempted : 0)
