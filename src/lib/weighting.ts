import type { Attempt, Question, SettingsRow } from '../db'

/** Seconds allowed for a question: 45 s per mark (75% of marks, in minutes). */
export const allowedSeconds = (marks: number) => marks * 45

const DAY = 86_400_000
/** Overtime counts up to this many times the allowed time (stops one bad attempt dominating). */
const MAX_OVERTIME = 2
/** A typical attempt's "need": what an untouched subcategory/question is assumed to have. */
const BASELINE = 0.35
/** The prior counts like this many attempts at BASELINE, so one attempt can't swing things wildly. */
const PRIOR_WEIGHT = 1
/** Subcategories you always ace still come up this fraction as often as an average one. */
const MIN_FACTOR = 0.15
const MAX_FACTOR = 8

export type Weights = Pick<SettingsRow, 'marksWeight' | 'timeWeight' | 'halfLifeDays'>

/** How badly an attempt went: lost-marks fraction and overtime fraction, scaled by the settings. */
function attemptNeed(attempt: Pick<Attempt, 'marksAvailable' | 'marksScored' | 'secondsTaken' | 'secondsAllowed'>, weights: Weights) {
  const lost = attempt.marksAvailable > 0 ? 1 - attempt.marksScored / attempt.marksAvailable : 0
  // No time allowed (non official questions) means no overtime.
  const over = attempt.secondsAllowed > 0 ? Math.min(MAX_OVERTIME, Math.max(0, attempt.secondsTaken / attempt.secondsAllowed - 1)) : 0
  return weights.marksWeight * lost + weights.timeWeight * over
}

/** Older attempts count less: half as much every `halfLifeDays`. */
const ageWeight = (at: number, now: number, halfLifeDays: number) =>
  Math.pow(0.5, Math.max(0, now - at) / (Math.max(0.5, halfLifeDays) * DAY))

/** Typical need for an average attempt under the current settings, so the scale stays fair when sliders change. */
const baseline = (weights: Weights) => BASELINE * Math.max(0.1, weights.marksWeight + weights.timeWeight * 0.5) / 1.5

/**
 * Relative frequency factor from a set of attempts: 1 = average, above 1 = shown more,
 * below 1 = shown less (consistently perfect and on time).
 */
export function frequencyFactor(attempts: Attempt[], weights: Weights, now = Date.now()) {
  const typicalNeed = baseline(weights)
  // An age-weighted average of each attempt's need, starting from a "typical" prior so a single attempt can't swing it.
  let needSum = typicalNeed * PRIOR_WEIGHT
  let weightSum = PRIOR_WEIGHT
  for (const attempt of attempts) {
    const age = ageWeight(attempt.at, now, weights.halfLifeDays)
    needSum += age * attemptNeed(attempt, weights)
    weightSum += age
  }
  const averageNeed = needSum / weightSum
  return Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, averageNeed / typicalNeed))
}

/**
 * Spacing: a question you just did shouldn't come straight back. It recovers over ~1 day
 * if you lost marks, ~1 week if you got full marks on time.
 */
function recencyFactor(lastAttempt: Attempt | undefined, weights: Weights, now = Date.now()) {
  if (!lastAttempt) return 1.5 // never tried: a little boost
  const days = (now - lastAttempt.at) / DAY
  const need = attemptNeed(lastAttempt, weights)
  const recoverDays = need > 0.001 ? 1 : 7
  return Math.max(0.05, 1 - Math.exp(-days / recoverDays))
}

export interface PoolEntry {
  subcategoryId: string
  /** Chance this subcategory is picked next (0..1). */
  chance: number
  factor: number
  questionCount: number
}

/**
 * Pick the next question.
 * 1) choose a subcategory in proportion to its frequency factor;
 * 2) within it, choose a question in proportion to its own factor × spacing.
 */
export function chooseNext(opts: {
  questions: Question[]
  attempts: Attempt[]
  /** Subcategories in play (all of the subject's if the user picked none). */
  subcategoryIds: string[]
  weights: Weights
  /** Question ids to avoid (e.g. the last few shown this session). */
  avoid: string[]
  now?: number
  random?: () => number
}): Question | undefined {
  const { questions, attempts, weights, avoid } = opts
  const now = opts.now ?? Date.now()
  const rnd = opts.random ?? Math.random
  const pool = subcategoryPool(opts.subcategoryIds, questions, attempts, weights, now)
  if (!pool.length) return undefined

  const byQuestion = groupBy(attempts, (a) => a.questionId)
  const avoidSet = new Set(avoid)

  // Try subcategories in weighted order until one has a question we can show.
  const remaining = [...pool]
  while (remaining.length) {
    const sub = weightedPick(remaining, (p) => p.chance, rnd)!
    remaining.splice(remaining.indexOf(sub), 1)
    const inSub = questions.filter((q) => q.subcategoryIds.includes(sub.subcategoryId))
    const candidates = inSub.filter((q) => !avoidSet.has(q.id))
    const list = candidates.length ? candidates : remaining.length ? [] : inSub
    if (!list.length) continue
    return weightedPick(list, (q) => {
      const hist = (byQuestion.get(q.id) ?? []).sort((a, b) => b.at - a.at)
      return frequencyFactor(hist, weights, now) * recencyFactor(hist[0], weights, now)
    }, rnd)
  }
  return undefined
}

/** Frequency factor and pick chance for each subcategory that has questions. */
export function subcategoryPool(
  subcategoryIds: string[],
  questions: Question[],
  attempts: Attempt[],
  weights: Weights,
  now = Date.now(),
): PoolEntry[] {
  const entries = subcategoryIds
    .map((id) => ({
      subcategoryId: id,
      questionCount: questions.filter((q) => q.subcategoryIds.includes(id)).length,
      factor: frequencyFactor(attempts.filter((a) => a.subcategoryIds.includes(id)), weights, now),
      chance: 0,
    }))
    .filter((e) => e.questionCount > 0)
  const total = entries.reduce((n, e) => n + e.factor, 0)
  for (const e of entries) e.chance = total ? e.factor / total : 0
  return entries
}

/** Pick one item at random, each with a chance proportional to its weight. */
function weightedPick<T>(items: T[], weight: (item: T) => number, rnd: () => number): T | undefined {
  const weights = items.map((item) => Math.max(0, weight(item)))
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (!total) return items[Math.floor(rnd() * items.length)]
  let target = rnd() * total
  for (let i = 0; i < items.length; i++) {
    target -= weights[i]
    if (target <= 0) return items[i]
  }
  return items[items.length - 1]
}

function groupBy<T>(rows: T[], keyOf: (row: T) => string) {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}
