import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db, live } from '../db'
import { countAttempts, type CountedAttempt } from './stats'

/** The last result, so coming back to a page shows it straight away while it's re-checked. */
let lastAttempts: CountedAttempt[] | undefined

/**
 * Every attempt, counted (non official ones as 1/1 or 0/1). Only the attempted questions are read
 * (to know Exam / Non official), not the whole bank, so it's quick.
 */
export function useCountedAttempts() {
  return useLiveQuery(async () => {
    const list = live(await db.attempts.toArray())
    const ids = [...new Set(list.map((a) => a.questionId))]
    const questions = (await db.questions.bulkGet(ids)).filter((q) => !!q)
    lastAttempts = countAttempts(list, questions)
    return lastAttempts
  }, [], lastAttempts)
}

/** Whether a CSS media query matches, kept up to date. */
export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}
