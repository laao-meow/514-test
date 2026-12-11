import { SyncBadge } from './components/SyncBadge'
import { TEST_SITE } from './lib/testSite'
import { AddQuestions } from './pages/AddQuestions'
import { useEffect } from 'react'
import { Calendar } from './pages/Calendar'
import { Categories } from './pages/Categories'
import { Reviews } from './pages/Reviews'
import { reconcileReviewNotes } from './lib/reviews'
import { checkGoogleHelper, scheduleGoogleSync } from './lib/google'
import { uploadMistakes } from './lib/drive'
import { Home } from './pages/Home'
import { Library } from './pages/Library'
import { Practice } from './pages/Practice'
import { Settings } from './pages/Settings'
import { Stats } from './pages/Stats'
import { useRoute, type Route } from './lib/router'

/** `wide: true` items are hidden from the phone's bottom bar (reachable from Home instead). */
const NAV: { route: Route; label: string; icon: string; wide?: boolean }[] = [
  { route: 'home', label: 'Home', icon: '⌂' },
  { route: 'practice', label: 'Practice', icon: '▶' },
  { route: 'calendar', label: 'Calendar', icon: '▦' },
  { route: 'review', label: 'Review', icon: '↻' },
  { route: 'library', label: 'Library', icon: '▤' },
  { route: 'stats', label: 'Stats', icon: '%', wide: true },
  { route: 'add', label: 'Add', icon: '＋', wide: true },
  { route: 'categories', label: 'Subjects', icon: '◫', wide: true },
  { route: 'settings', label: 'Settings', icon: '⚙', wide: true },
]

export default function App() {
  const route = useRoute()
  // Keep the open tab in view when the tab row is scrolled sideways.
  useEffect(() => {
    document.querySelector('.nav a.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [route])
  // Move spaced repetition notes onto the right calendar events (e.g. when a new day starts), then tell Google.
  useEffect(() => {
    const run = () => {
      void reconcileReviewNotes().then((n) => n && scheduleGoogleSync())
      void uploadMistakes()
    }
    // Google connected on another device (through the Supabase helper)? Then use it here too.
    void checkGoogleHelper().then(run)
    const t = setInterval(run, 15 * 60_000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className={`app route-${route}`}>
      <nav className="nav">
        <span className="brand"><img src="./favicon-48.png" alt="" width="24" height="24" />514{TEST_SITE && <em className="test-badge">test</em>}</span>
        {NAV.map((n) => (
          <a key={n.route} href={`#/${n.route}`} className={`${route === n.route ? 'active' : ''} ${n.wide ? 'wide-only' : ''}`}>
            <span className="nav-icon" aria-hidden>{n.icon}</span>
            <span>{n.label}</span>
          </a>
        ))}
        <a href="#/settings" className="nav-sync"><SyncBadge /></a>
      </nav>
      <main className="main">
        {TEST_SITE && <p className="test-strip">🧪 Test site: syncing and Google are off here</p>}
        {route === 'home' && <Home />}
        {route === 'practice' && <Practice />}
        {route === 'library' && <Library />}
        {route === 'settings' && <Settings />}
        {route === 'stats' && <Stats />}
        {route === 'add' && <AddQuestions />}
        {route === 'categories' && <Categories />}
        {route === 'calendar' && <Calendar />}
        {route === 'review' && <Reviews />}
      </main>
    </div>
  )
}
