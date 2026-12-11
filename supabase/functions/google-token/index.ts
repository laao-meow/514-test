// Supabase Edge Function "google-token": keeps a long-lasting Google pass (refresh token) for each signed-in
// user and hands the app fresh one-hour passes, so Google Calendar and Drive stay connected without taps.
// The refresh token and the Google client secret never leave the server.
//
// Needs: the table from supabase/update-google.sql, and the secret GOOGLE_CLIENT_SECRET
// (Supabase dashboard -> Edge Functions -> Secrets). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are built in.
//
// POST JSON { action: 'status' }                       -> { connected }
//      { action: 'exchange', code, clientId }          -> { access_token, expires_in }   (after "Connect Google")
//      { action: 'token' }                             -> { access_token, expires_in }   (a fresh one-hour pass)
//      { action: 'disconnect' }                        -> { connected: false }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const GOOGLE_TOKEN_URL = Deno.env.get('GOOGLE_TOKEN_URL') ?? 'https://oauth2.googleapis.com/token' // overridable for tests
const GOOGLE_REVOKE_URL = Deno.env.get('GOOGLE_REVOKE_URL') ?? 'https://oauth2.googleapis.com/revoke'

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

interface Row { user_id: string; client_id: string; refresh_token: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply(405, { error: 'method', message: 'Use POST.' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')
  const secret = Deno.env.get('GOOGLE_CLIENT_SECRET')
  if (!url || !serviceKey) return reply(500, { error: 'setup', message: 'The helper is missing its Supabase settings.' })
  if (!secret) return reply(500, { error: 'setup', message: 'Add the secret GOOGLE_CLIENT_SECRET in Supabase → Edge Functions → Secrets.' })

  // Who is asking: must be signed in to the app's sync.
  const auth = req.headers.get('Authorization') ?? ''
  if (!/^Bearer .+/.test(auth)) return reply(401, { error: 'signed_out', message: 'Sign in to sync first.' })
  const who = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: serviceKey } })
  if (!who.ok) return reply(401, { error: 'signed_out', message: 'Sign in to sync again.' })
  const userId = ((await who.json()) as { id?: string }).id
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) return reply(401, { error: 'signed_out', message: 'Sign in to sync again.' })

  let body: { action?: unknown; code?: unknown; clientId?: unknown }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'input', message: 'Bad request.' })
  }

  // The private table (row level security on, no policies): only this helper's service key can use it.
  const table = `${url}/rest/v1/google_tokens`
  const db = (path: string, init: RequestInit = {}) =>
    fetch(table + path, { ...init, headers: { apikey: serviceKey, 'Content-Type': 'application/json', ...init.headers } })
  const getRow = async (): Promise<Row | undefined> => {
    const r = await db(`?user_id=eq.${userId}&select=user_id,client_id,refresh_token`)
    if (!r.ok) throw new Error(await tableError(r))
    return ((await r.json()) as Row[])[0]
  }
  const deleteRow = async () => {
    const r = await db(`?user_id=eq.${userId}`, { method: 'DELETE' })
    if (!r.ok) throw new Error(await tableError(r))
  }
  const google = async (params: Record<string, string>) => {
    const r = await fetch(GOOGLE_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) })
    const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; error?: string; error_description?: string }
    return { ok: r.ok && !!j.access_token, ...j }
  }

  try {
    switch (body.action) {
      case 'status':
        return reply(200, { connected: !!(await getRow()) })

      case 'exchange': {
        const code = typeof body.code === 'string' ? body.code : ''
        const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : ''
        if (!code || code.length > 2048) return reply(400, { error: 'input', message: 'No sign-in code from Google.' })
        if (!/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) return reply(400, { error: 'input', message: 'That Google client ID doesn’t look complete.' })
        const g = await google({ code, client_id: clientId, client_secret: secret, redirect_uri: 'postmessage', grant_type: 'authorization_code' })
        if (!g.ok) return reply(400, { error: 'google', message: googleMessage(g.error, g.error_description) })
        const refresh = g.refresh_token ?? (await getRow())?.refresh_token
        if (!refresh) {
          return reply(400, {
            error: 'no_refresh',
            message: 'Google didn’t give a long-lasting pass. Open myaccount.google.com/permissions, remove “Question Bank”, then connect again.',
          })
        }
        const r = await db('?on_conflict=user_id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({ user_id: userId, client_id: clientId, refresh_token: refresh, updated_at: new Date().toISOString() }),
        })
        if (!r.ok) throw new Error(await tableError(r))
        return reply(200, { access_token: g.access_token, expires_in: g.expires_in ?? 3600 })
      }

      case 'token': {
        const row = await getRow()
        if (!row) return reply(409, { error: 'reconnect', message: 'Google isn’t connected. Tap Connect Google.' })
        const g = await google({ refresh_token: row.refresh_token, client_id: row.client_id, client_secret: secret, grant_type: 'refresh_token' })
        if (g.error === 'invalid_grant') {
          // Access was removed in Google (or the pass expired): forget it so the app asks to connect again.
          await deleteRow()
          return reply(409, { error: 'reconnect', message: 'Google access ended. Tap Connect Google again.' })
        }
        if (!g.ok) return reply(502, { error: 'google', message: googleMessage(g.error, g.error_description) })
        return reply(200, { access_token: g.access_token, expires_in: g.expires_in ?? 3600 })
      }

      case 'disconnect': {
        const row = await getRow()
        if (row) {
          await fetch(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(row.refresh_token)}`, { method: 'POST' }).catch(() => undefined)
          await deleteRow()
        }
        return reply(200, { connected: false })
      }

      default:
        return reply(400, { error: 'input', message: 'Unknown action.' })
    }
  } catch (e) {
    return reply(500, { error: 'server', message: (e as Error).message })
  }
})

async function tableError(r: Response) {
  const text = await r.text()
  if (r.status === 404 || /google_tokens/.test(text) && /does not exist|not find/i.test(text)) {
    return 'The google_tokens table is missing: run supabase/update-google.sql in the Supabase SQL Editor.'
  }
  if (/42501|permission denied/i.test(text)) {
    return 'The helper isn’t allowed to use the google_tokens table: run supabase/update-google.sql again in the Supabase SQL Editor.'
  }
  return `Database error ${r.status}: ${text.slice(0, 200)}`
}

function googleMessage(error?: string, description?: string) {
  if (error === 'invalid_client' || error === 'unauthorized_client') {
    return 'Google didn’t accept the client secret: check GOOGLE_CLIENT_SECRET in Supabase matches your Google client.'
  }
  if (error === 'invalid_grant') return 'The Google sign-in expired before it finished. Try Connect Google again.'
  return `Google said: ${description || error || 'something went wrong'}`
}
