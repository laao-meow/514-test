import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { TEST_SITE } from './testSite'

/** Where the Supabase project details come from: the build (env) or what you typed in Settings. */
const KEY = 'qb.cloudConfig'

export interface CloudConfig {
  url: string
  anonKey: string
}

export function getCloudConfig(): CloudConfig | undefined {
  const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (envUrl && envKey) return { url: envUrl, anonKey: envKey }
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return c?.url && c?.anonKey ? c : undefined
  } catch {
    return undefined
  }
}

export const configFromBuild = () => !!import.meta.env.VITE_SUPABASE_URL

export function setCloudConfig(c: CloudConfig | undefined) {
  if (c) localStorage.setItem(KEY, JSON.stringify(c))
  else localStorage.removeItem(KEY)
  client = undefined
}

let client: SupabaseClient | undefined
export function supabase(): SupabaseClient | undefined {
  const cfg = getCloudConfig()
  if (!cfg || TEST_SITE) return undefined
  client ??= createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'qb.auth' },
  })
  return client
}

/** Turn "abcd.supabase.co", "https://abcd.supabase.co/" etc. into a clean URL. */
export function normaliseUrl(u: string) {
  let s = u.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(s)) s = `https://${s}`
  return s
}
