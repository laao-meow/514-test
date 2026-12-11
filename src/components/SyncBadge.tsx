import { plural } from '../lib/format'
import { useEffect, useState } from 'react'
import { useSyncStatus } from '../lib/sync'

export function SyncBadge({ long }: { long?: boolean }) {
  const status = useSyncStatus()
  // Re-render every 30 s so "Synced 3 min ago" stays current.
  const [, rerender] = useState(0)
  useEffect(() => {
    const interval = setInterval(() => rerender((n) => n + 1), 30_000)
    return () => clearInterval(interval)
  }, [])
  if (status.state === 'off' && !long) return null

  const ago = status.lastSynced ? timeAgo(status.lastSynced) : undefined
  const text = {
    off: 'Sync is off',
    offline: long ? 'Offline. Changes are saved on this device and will sync when you’re back online.' : 'Offline',
    syncing: 'Syncing…',
    synced: long ? `Synced ${ago}` : 'Synced',
    error: long ? 'Sync problem. It will retry automatically.' : 'Sync problem',
  }[status.state]
  const images = status.pendingImages ? ` · ${plural(status.pendingImages, 'image')} to go` : ''
  return (
    <span className={`sync-badge sync-${status.state}`} title={status.error ?? (ago ? `Last synced ${ago}` : undefined)}>
      <span className="sync-dot" aria-hidden />
      {text}{long ? images : ''}
    </span>
  )
}

function timeAgo(when: number) {
  const secs = Math.round((Date.now() - when) / 1000)
  if (secs < 60) return 'just now'
  const mins = Math.round(secs / 60)
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(when).toLocaleDateString()
}
