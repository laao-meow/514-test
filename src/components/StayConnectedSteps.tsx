import { useState } from 'react'
import helperCode from '../../supabase/functions/google-token/index.ts?raw'
import tableSql from '../../supabase/update-google.sql?raw'

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return <button className="small" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? '✓ Copied' : label}</button>
}

/** Settings → Google account: one-off steps to set up the Supabase helper that keeps Google connected. */
export function StayConnectedSteps({ connected }: { connected: boolean }) {
  return (
    <details>
      <summary>Stay connected permanently (optional, about 10 minutes)</summary>
      <p className="muted small">Without this, Google needs a tap every hour. With it, a small helper on your Supabase keeps Google connected on every device signed in to Sync. You need to be signed in under <b>Sync</b> above.</p>
      <ol className="small steps">
        <li>
          Open <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">supabase.com/dashboard</a> → your project → <b>SQL Editor</b> → <b>New query</b>. Paste the script, press <b>Run</b>. It adds one private table and changes nothing else.{' '}
          <CopyButton text={tableSql} label="Copy the script" />
        </li>
        <li>In <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Google Cloud → Clients</a>, click your client. Copy its <b>Client secret</b> (if you can’t see it, click <b>+ Add secret</b> and copy the new one). Don’t paste it here.</li>
        <li>Back in Supabase: <b>Edge Functions</b> → <b>Secrets</b> → add a secret named <b>GOOGLE_CLIENT_SECRET</b> with the client secret as its value → <b>Save</b>.</li>
        <li>
          <b>Edge Functions</b> → <b>Deploy a new function</b> → <b>Via Editor</b>. Name it exactly <b>google-token</b>, delete the sample code, paste the helper’s code, then <b>Deploy</b>. If the function has a <b>Verify JWT</b> switch, turn it off (the helper checks who you are itself).{' '}
          <CopyButton text={helperCode} label="Copy the helper’s code" />
        </li>
        <li>In <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">Google Cloud → Audience</a>, click <b>Publish app</b> → <b>Confirm</b>. (While the app is in Testing, Google ends the pass after 7 days.)</li>
        <li>
          Come back here and {connected ? <>tap <b>Disconnect</b>, then <b>Connect Google</b></> : <>tap <b>Connect Google</b></>}. If Google says it hasn’t verified the app: <b>Advanced</b> → <b>Go to Question Bank</b> → <b>Continue</b>. This card then says “Connected on all your devices”.
        </li>
      </ol>
    </details>
  )
}
