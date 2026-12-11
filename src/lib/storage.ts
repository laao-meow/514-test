import { useState } from 'react'

/**
 * An on/off choice remembered on this device (stored as '1' / '0' in localStorage).
 * Until the user picks, it is `defaultOn`.
 */
export function useStoredFlag(key: string, defaultOn: boolean) {
  const [on, setOnState] = useState(() => {
    const stored = localStorage.getItem(key)
    return stored === null ? defaultOn : stored !== '0'
  })
  const setOn = (value: boolean) => {
    localStorage.setItem(key, value ? '1' : '0')
    setOnState(value)
  }
  return [on, setOn] as const
}

/** A JSON value saved in localStorage, or undefined if it's missing or unreadable. */
export function readJson<T>(key: string): T | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}
