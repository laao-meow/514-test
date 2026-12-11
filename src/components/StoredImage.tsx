import { useLiveQuery } from 'dexie-react-hooks'
import { useLayoutEffect, useRef } from 'react'
import { db } from '../db'

/** Shows an image kept in the local `blobs` table. */
export function StoredImage({ id, className, alt = '' }: { id: string; className?: string; alt?: string }) {
  const stored = useLiveQuery(() => db.blobs.get(id), [id])
  const img = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    if (!stored || !img.current) return
    const url = URL.createObjectURL(stored.blob)
    img.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [stored])
  if (!stored) return <div className={`img-placeholder ${className ?? ''}`} />
  return <img ref={img} className={className} alt={alt} />
}

export function ImageStack({ ids, label }: { ids: string[]; label: string }) {
  return (
    <div className="image-stack">
      {ids.map((id, i) => (
        <StoredImage key={id} id={id} alt={`${label} part ${i + 1}`} />
      ))}
    </div>
  )
}
