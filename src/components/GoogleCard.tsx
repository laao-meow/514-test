import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { getSettings, saveSettings } from '../db'
import { uploadMistakes } from '../lib/drive'
import { canUseGoogle, connectGoogle, disconnectGoogle, googleConnected, listCalendars, prepareGoogle, stayConnected, syncGoogle, useGoogleStatus, type GoogleCalendar } from '../lib/google'
import { StayConnectedSteps } from './StayConnectedSteps'

/** Settings: link a Google account (Calendar now, Drive later) and choose which calendars to show. */
export function GoogleCard() {
  const settings = useLiveQuery(getSettings, [])
  const g = useGoogleStatus()
  const [clientId, setClientId] = useState<string>()
  const [calendars, setCalendars] = useState<GoogleCalendar[]>()
  const [error, setError] = useState<string>()
  const connected = g.state !== 'off' && googleConnected()
  const [helperProblem, setHelperProblem] = useState<string>()

  // Load Google sign-in and check the Supabase helper now, so "Connect Google" opens its pop-up straight away.
  useEffect(() => {
    void prepareGoogle().then((r) => setHelperProblem(typeof r === 'string' ? r : undefined))
  }, [])
  useEffect(() => {
    if (!connected || !canUseGoogle()) return
    listCalendars().then(setCalendars, (e) => setError((e as Error).message))
  }, [connected, g.state])

  if (!settings) return null
  const id = clientId ?? settings.googleClientId ?? ''
  const chosen = settings.googleCalendars ?? ['primary']

  const connect = async () => {
    setError(undefined)
    try {
      if (id.trim() !== (settings.googleClientId ?? '')) await saveSettings({ googleClientId: id.trim() })
      await connectGoogle()
      setCalendars(await listCalendars())
      void syncGoogle()
      void uploadMistakes()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const disconnect = async () => {
    setError(undefined)
    try {
      await disconnectGoogle()
      setCalendars(undefined)
    } catch (e) {
      setError(`Couldn’t disconnect: ${(e as Error).message}`)
    }
  }
  const toggle = async (calId: string, on: boolean) => {
    const next = on ? [...chosen, calId] : chosen.filter((c) => c !== calId)
    await saveSettings({ googleCalendars: next })
    void syncGoogle()
  }

  return (
    <div className="card stack tight">
      <h2>Google account</h2>
      <p className="muted small">Links your Google Calendar to the Calendar tab (both ways) and copies mistakes to your Google Drive.</p>
      {!connected && (
        <>
          <details>
            <summary>One-off setup: get your Google client ID (about 10 minutes)</summary>
            <ol className="small steps">
              <li>Open <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">console.cloud.google.com</a> and sign in with your Google account.</li>
              <li>At the top, click the project picker → <b>New project</b> → name it <b>Question Bank</b> → <b>Create</b>. Make sure it’s selected at the top.</li>
              <li>Click ☰ (top left) → <b>APIs &amp; Services</b> → <b>Library</b>. Search <b>Google Calendar API</b>, open it and click <b>Enable</b>. Go back and do the same for <b>Google Drive API</b> and <b>Google Docs API</b>.</li>
              <li>☰ → <b>APIs &amp; Services</b> → <b>OAuth consent screen</b> → <b>Get started</b>. App name: <b>Question Bank</b>; support email: yours → Next. Audience: <b>External</b> → Next. Contact email: yours → Next → tick the agreement → <b>Create</b>.</li>
              <li>On the left click <b>Audience</b> → under <b>Test users</b> click <b>+ Add users</b> → type your Gmail address → <b>Save</b>.</li>
              <li>On the left click <b>Clients</b> → <b>+ Create client</b>. Application type: <b>Web application</b>. Under <b>Authorised JavaScript origins</b> click <b>+ Add URI</b> and type <b>https://laao-meow.github.io</b> → <b>Create</b>.</li>
              <li>Copy the <b>Client ID</b> it shows (ends in <i>.apps.googleusercontent.com</i>) and paste it below.</li>
            </ol>
            <p className="muted small">When you connect, Google may warn “Google hasn’t verified this app”. That’s normal for your own app: click <b>Continue</b>.</p>
          </details>
          <label><span>Google client ID</span><input value={id} onChange={(e) => setClientId(e.target.value)} placeholder="1234…apps.googleusercontent.com" autoComplete="off" /></label>
          <button className="primary" disabled={!id.trim()} onClick={connect}>Connect Google</button>
        </>
      )}
      {connected && (
        <>
          <p className="small">
            {stayConnected() ? '✓ Connected on all your devices, and stays connected.' : '✓ Connected on this device (for an hour at a time).'}{' '}
            {g.state === 'login' && <button className="small" onClick={connect}>Sign in again</button>}
            {g.state === 'syncing' && 'Syncing…'}
            {g.state === 'error' && <span className="error">{g.error}</span>}
          </p>
          <div className="label-like">
            <span>Calendars to show</span>
            {!calendars && <p className="muted small">{g.state === 'login' ? 'Sign in again to see your calendars.' : 'Loading…'}</p>}
            {calendars?.map((c) => (
              <label key={c.id} className="check-row">
                <input type="checkbox" checked={chosen.includes(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
                <span className="dot" style={{ background: c.color }} />
                <span>{c.name}{c.primary ? ' (main: new events go here)' : ''}</span>
              </label>
            ))}
          </div>
          <button className="ghost small" onClick={disconnect}>{stayConnected() ? 'Disconnect Google (all devices)' : 'Disconnect Google on this device'}</button>
        </>
      )}
      {helperProblem && <p className="error">Stay connected: {helperProblem}</p>}
      {!stayConnected() && <StayConnectedSteps connected={connected} />}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
