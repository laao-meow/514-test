import { useLiveQuery } from 'dexie-react-hooks'
import { useLayoutEffect, useRef } from 'react'
import { fdb } from '../../lib/flashcards'

/** A picture kept with the flashcards. */
export function FlashImage({ id, alt = '' }: { id: string; alt?: string }) {
  const stored = useLiveQuery(() => fdb.images.get(id), [id])
  const img = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    if (!stored || !img.current) return
    const url = URL.createObjectURL(stored.blob)
    img.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [stored])
  if (!stored) return <div className="img-placeholder flash-img" />
  return <img ref={img} className="flash-img" alt={alt} />
}
