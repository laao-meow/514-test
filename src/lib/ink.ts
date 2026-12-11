import { db } from '../db'

/** Pencil strokes and how to draw them. Points are fractions of the writing area's width. */
export type Tool = 'black' | 'blue' | 'red' | 'highlight' | 'erase'
export interface Stroke {
  tool: Exclude<Tool, 'erase'>
  /** [x, y, pressure] with x and y as fractions of the area width. */
  pts: [number, number, number][]
}
const COLORS: Record<Stroke['tool'], string> = { black: '#111827', blue: '#1d4ed8', red: '#dc2626', highlight: '#facc15' }

/**
 * A JPEG of the question with the writing on it, laid out exactly as on screen:
 * the question images at their on-screen positions, the strokes on top, cropped below the lowest mark.
 */
export async function renderWriting(area: HTMLElement, imageIds: string[], strokes: Stroke[]): Promise<Blob | null> {
  if (!strokes.length) return null
  const OUT_WIDTH = 1200 // pixels wide in the saved picture
  const areaWidth = area.clientWidth
  // Where each question image sits, as fractions of the width (matches the screen exactly).
  const placed = [...area.querySelectorAll<HTMLImageElement>('.image-stack img')].map((el, i) => ({
    id: imageIds[i],
    top: el.offsetTop / areaWidth,
    left: el.offsetLeft / areaWidth,
    width: el.offsetWidth / areaWidth,
    height: el.offsetHeight / areaWidth,
  }))
  // Crop just below whichever is lower: the question images or the lowest bit of writing.
  const imagesBottom = placed.reduce((bottom, img) => Math.max(bottom, img.top + img.height), 0)
  const lowestInk = strokes.reduce((bottom, stroke) => stroke.pts.reduce((b, [, y]) => Math.max(b, y), bottom), 0)
  const height = Math.min(area.clientHeight / areaWidth, Math.max(imagesBottom, lowestInk + 0.04)) + 0.01
  const out = document.createElement('canvas')
  out.width = OUT_WIDTH
  out.height = Math.min(Math.round(height * OUT_WIDTH), 12_000)
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out.width, out.height)
  for (const img of placed) {
    const stored = img.id ? await db.blobs.get(img.id) : undefined
    if (!stored) continue
    const bitmap = await createImageBitmap(stored.blob)
    ctx.drawImage(bitmap, img.left * OUT_WIDTH, img.top * OUT_WIDTH, img.width * OUT_WIDTH, img.height * OUT_WIDTH)
    bitmap.close?.()
  }
  for (const stroke of strokes) paintStroke(ctx, stroke, OUT_WIDTH)
  return new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.85))
}

/** Draw one stroke at `width` pixels wide (points are fractions of the width). */
export function paintStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, width: number) {
  const pts = stroke.pts
  if (!pts.length) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = COLORS[stroke.tool]
  ctx.fillStyle = COLORS[stroke.tool]
  if (stroke.tool === 'highlight') {
    // One path at constant width so overlapping parts of a stroke don't get darker.
    ctx.globalAlpha = 0.35
    ctx.globalCompositeOperation = 'multiply'
    ctx.lineWidth = 0.022 * width
    ctx.beginPath()
    ctx.moveTo(pts[0][0] * width, pts[0][1] * width)
    for (const p of pts.slice(1)) ctx.lineTo(p[0] * width, p[1] * width)
    if (pts.length === 1) ctx.lineTo(pts[0][0] * width + 0.1, pts[0][1] * width)
    ctx.stroke()
  } else {
    const base = 0.0028 * width
    if (pts.length === 1) {
      ctx.beginPath()
      ctx.arc(pts[0][0] * width, pts[0][1] * width, base * (0.5 + pts[0][2]) / 2, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let i = 1; i < pts.length; i++) {
      // Each segment's thickness follows the Pencil pressure at its two ends.
      const [x0, y0, pressure0] = pts[i - 1]
      const [x1, y1, pressure1] = pts[i]
      ctx.lineWidth = base * (0.5 + (pressure0 + pressure1) / 2)
      ctx.beginPath()
      ctx.moveTo(x0 * width, y0 * width)
      ctx.lineTo(x1 * width, y1 * width)
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** Where the Pencil writing for the current question is kept between reloads. */
export const SCRATCH_KEY = 'qb.scratch'

/** Forget the writing (e.g. when moving on to the next question). */
export const clearScratch = () => localStorage.removeItem(SCRATCH_KEY)
