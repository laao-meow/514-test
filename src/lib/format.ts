import { isExam, type Question } from '../db'

/** Small text and number helpers shared by several pages. */

/** The word in singular or plural form: noun(1, 'mark') = 'mark', noun(3, 'mark') = 'marks'. */
export const noun = (count: number, word: string) => (count === 1 ? word : `${word}s`)

/** Count and word: plural(3, 'mark') = '3 marks'. */
export const plural = (count: number, word: string) => `${count} ${noun(count, word)}`

/** Whole-number percentage, 0 when there's nothing to divide by. */
export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

/** Keep only digits (for number boxes that shouldn't accept anything else). */
export const digitsOnly = (text: string) => text.replace(/\D/g, '')

/** A question's total marks must be a whole number from 1 to 200. */
export const isValidMarks = (marks: number) => Number.isInteger(marks) && marks >= 1 && marks <= 200

/** "45s", "2 min", "2 min 30s". */
export function formatSecs(total: number) {
  const secs = Math.round(Math.abs(total))
  const mins = Math.floor(secs / 60)
  const rest = secs % 60
  if (!mins) return `${rest}s`
  return rest ? `${mins} min ${rest}s` : `${mins} min`
}

/** "1h 5m", "4m 10s", "35s". */
export function formatDuration(totalSecs: number) {
  const secs = Math.round(totalSecs)
  const hours = Math.floor(secs / 3600)
  const mins = Math.floor((secs % 3600) / 60)
  if (hours) return `${hours}h ${mins}m`
  if (mins) return `${mins}m ${secs % 60}s`
  return `${secs}s`
}

/** Timer display, e.g. "4:05". */
export function clock(totalSecs: number) {
  const secs = Math.floor(Math.max(0, totalSecs))
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
}

/** Sort by name, with numbers in natural order (Topic 2 before Topic 10). */
export const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { numeric: true })

/** "6 marks · 4:30" for Exam questions; non official ones are only marked correct or incorrect. */
export function markLine(q: Question) {
  if (!isExam(q)) return 'Correct / incorrect · no timer'
  return `${plural(q.marks, 'mark')} · ${formatSecs(q.marks * 45)}`
}
