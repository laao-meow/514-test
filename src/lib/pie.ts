export interface Slice {
  key: string
  label: string
  value: number
  color: string
  /** Extra text for the tooltip / legend, e.g. "12 marks". */
  detail?: string
}

/** Categorical palette, assigned in this fixed order (never cycled). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const OTHER = '#9ca3af'
export const TRACK = '#e5e7eb'

/** Keep at most 8 slices: the 7 largest plus "Other". Colours stay with their entity. */
export function foldSlices(slices: Slice[]): Slice[] {
  const live = slices.filter((s) => s.value > 0)
  if (live.length <= 8) return live
  const sorted = [...live].sort((a, b) => b.value - a.value)
  const rest = sorted.slice(7)
  return [
    ...sorted.slice(0, 7),
    { key: 'other', label: `Other (${rest.length})`, value: rest.reduce((n, s) => n + s.value, 0), color: OTHER },
  ]
}
