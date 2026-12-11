import { useEffect, useState } from 'react'
import { configFromBuild, getCloudConfig, normaliseUrl, setCloudConfig, supabase } from '../lib/cloud'
import { resetSyncCursor, syncNow, useSyncStatus } from '../lib/sync'
import { SyncBadge } from './SyncBadge'

const SQL_UPDATE = `alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('subjects', 'subcategories', 'questions', 'attempts', 'settings', 'events', 'reviews', 'cards', 'cardReviews'));`

/** Shown when the cloud database was set up before Calendar / Spaced repetition / Flashcards existed. */
function SqlUpdateNote() {
  const [copied, setCopied] = useState(false)
  return (
    <div className="notice stack tight">
      <strong>One-off update needed for Flashcards (and Calendar / Spaced repetition) to sync</strong>
      <p className="small">Everything else syncs as normal. To fix it: open supabase.com → your project → <b>SQL Editor</b> → <b>New query</b>, paste the two lines below, press <b>Run</b>, then come back and tap <b>Sync now</b>.</p>
      <pre className="sql">{SQL_UPDATE}</pre>
      <button className="small" onClick={() => navigator.clipboard.writeText(SQL_UPDATE).then(() => setCopied(true))}>{copied ? '✓ Copied' : 'Copy the two lines'}</button>
    </div>
  )
}

export function SyncCard() {
  const status = useSyncStatus()
  const [cfg, setCfg] = useState(getCloudConfig)
  const [email, setEmail] = useState<string>()
  const [checkedFor, setCheckedFor] = useState<unknown>()

  useEffect(() => {
    const sb = supabase()
    if (!sb) return
    sb.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? undefined)
      setCheckedFor(cfg)
    })
    const { data } = sb.auth.onAuthStateChange((_e, session) => setEmail(session?.user.email ?? undefined))
    return () => data.subscription.unsubscribe()
  }, [cfg])

  return (
    <div className="card stack">
      <h2>Sync between devices</h2>
      {status.needsSqlUpdate && <SqlUpdateNote />}
      {!cfg ? (
        <ConnectForm onDone={() => setCfg(getCloudConfig())} />
      ) : cfg && checkedFor !== cfg ? null : email ? (
        <SignedIn email={email} />
      ) : (
        <SignInForm onForget={configFromBuild() ? undefined : () => {
          setCloudConfig(undefined)
          setCfg(undefined)
        }} />
      )}
    </div>
  )
}

function ConnectForm({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [err, setErr] = useState<string>()
  const save = () => {
    const u = normaliseUrl(url)
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(u) && !u.startsWith('http://localhost')) {
      return setErr('That doesn’t look like a Supabase project URL (it ends in .supabase.co).')
    }
    if (key.trim().length < 30) return setErr('The key looks too short. Copy the whole “anon public” or “publishable” key.')
    setCloudConfig({ url: u, anonKey: key.trim() })
    onDone()
  }
  return (
    <>
      <p className="muted small">
        Connect your free Supabase project once on each device (see SETUP.md). After that you only sign in.
      </p>
      <label><span>Project URL</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcdefgh.supabase.co" autoComplete="off" /></label>
      <label><span>Anon / publishable key</span><input value={key} onChange={(e) => setKey(e.target.value)} placeholder="eyJhbGciOi… or sb_publishable_…" autoComplete="off" /></label>
      <button className="primary" disabled={!url || !key} onClick={save}>Connect</button>
      {err && <p className="error">{err}</p>}
    </>
  )
}

function SignInForm({ onForget }: { onForget?: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>()

  const run = async (mode: 'in' | 'up') => {
    const sb = supabase()
    if (!sb) return
    setBusy(true)
    setMsg(undefined)
    const creds = { email: email.trim(), password }
    const { data, error } = mode === 'in' ? await sb.auth.signInWithPassword(creds) : await sb.auth.signUp(creds)
    setBusy(false)
    if (error) return setMsg({ ok: false, text: friendly(error.message) })
    if (mode === 'up' && !data.session) {
      return setMsg({ ok: true, text: 'Account created. Check your email for the confirmation link, then sign in here.' })
    }
    void syncNow()
  }

  return (
    <>
      <p className="muted small">Sign in with the same account on your phone and computer. Your questions stay on this device too, so everything still works offline.</p>
      <label><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <label><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
      <div className="row-buttons">
        <button className="primary" disabled={busy || !email || password.length < 6} onClick={() => run('in')}>Sign in</button>
        <button disabled={busy || !email || password.length < 6} onClick={() => run('up')}>Create account</button>
        <span className="spacer" />
        {onForget && <button className="ghost small" onClick={onForget}>Change project</button>}
      </div>
      {password.length > 0 && password.length < 6 && <p className="muted small">Passwords need at least 6 characters.</p>}
      {msg && <p className={msg.ok ? 'success' : 'error'}>{msg.text}</p>}
    </>
  )
}

function SignedIn({ email }: { email: string }) {
  const status = useSyncStatus()
  const signOut = async () => {
    if (!confirm('Sign out on this device? Your questions and history stay on this device; they just stop syncing.')) return
    await supabase()?.auth.signOut()
    resetSyncCursor()
  }
  return (
    <>
      <p>Signed in as <strong>{email}</strong></p>
      <SyncBadge long />
      {status.error && <p className="error small">{status.error}</p>}
      <div className="row-buttons">
        <button className="primary" disabled={status.state === 'syncing'} onClick={() => syncNow()}>Sync now</button>
        <span className="spacer" />
        <button className="ghost" onClick={signOut}>Sign out</button>
      </div>
      <p className="muted small">Uploaded PDFs stay on the device you uploaded them on; the cropped questions and mark schemes sync everywhere.</p>
    </>
  )
}

function friendly(m: string) {
  if (/invalid login/i.test(m)) return 'Wrong email or password.'
  if (/email not confirmed/i.test(m)) return 'Confirm your email first (check your inbox), then sign in.'
  if (/fetch|network/i.test(m)) return 'Can’t reach Supabase. Check your internet connection and the project URL.'
  return m
}
