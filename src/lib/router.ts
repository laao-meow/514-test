import { useEffect, useState } from 'react'

export type Route = 'home' | 'practice' | 'library' | 'add' | 'categories' | 'stats' | 'settings' | 'calendar' | 'review' | 'flashcards' | 'other'

const ROUTES: Route[] = ['home', 'practice', 'library', 'add', 'categories', 'stats', 'settings', 'calendar', 'review', 'flashcards', 'other']

function parse(): Route {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0] as Route
  return ROUTES.includes(r) ? r : 'home'
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => setRoute(parse())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const go = (r: Route) => {
  location.hash = `/${r}`
}
