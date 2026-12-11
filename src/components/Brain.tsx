import { useEffect, useMemo, useRef, useState } from 'react'
import { growthOf, sheetPatch, shapePoint, stageOf, type BrainData, type Shape } from '../lib/brain'
import { plural } from '../lib/format'
import { useMedia } from '../lib/attempts'

/** Last growth shown on this device, so reaching a new stage plays as an animation. */
const SEEN_KEY = 'qb.brainSeen'
const GROW_MS = 2600
const CAMERA = 30
const BASE_PITCH = 0.14
const CELL_RGB = [150, 175, 230]
const PI2 = Math.PI * 2
/** Subjects named under the brain (the rest are counted). */
const LEGEND_MAX = 10
/** How bright the neurons glow overall (1 = full). */
const BRIGHTNESS = 0.6

/** Cells of the sheet: a jittered grid, denser at the head end (which becomes the brain). The same every time. */
const CELLS = (() => {
  const rows = 92
  const cols = 15
  const cells: { u: number; v: number }[] = []
  const jitter = (n: number) => ((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const w = Math.min(0.999, Math.max(0.001, (i + 0.5 + 0.7 * jitter(i * 31 + j)) / rows))
      cells.push({ u: Math.pow(w, 1.8), v: Math.max(-0.99, Math.min(0.99, ((j + 0.5 + 0.8 * jitter(i * 17 + j * 7 + 3)) / cols) * 2 - 1)) })
    }
  }
  return cells
})()

/** A soft round glow in a colour, drawn once and reused for every neuron of that colour. */
const glows = new Map<string, HTMLCanvasElement>()
function glow(color: string) {
  let sprite = glows.get(color)
  if (sprite) return sprite
  sprite = document.createElement('canvas')
  sprite.width = sprite.height = 64
  const g = sprite.getContext('2d')!
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  // A white-hot core, the subject's colour around it, fading out: the whole neuron in one picture.
  gradient.addColorStop(0, '#ffffffcc')
  gradient.addColorStop(0.07, color)
  gradient.addColorStop(0.2, color + 'cc')
  gradient.addColorStop(0.4, color + '40')
  gradient.addColorStop(1, color + '00')
  g.fillStyle = gradient
  g.fillRect(0, 0, 64, 64)
  glows.set(color, sprite)
  return sprite
}

/** `#rgb`/`#rrggbb` → `#rrggbb` (glow colours add a 2-digit alpha). */
function hex6(color: string) {
  const c = color.trim()
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map((x) => x + x).join('')
  return /^#[0-9a-f]{6}$/i.test(c) ? c : '#7aa2ff'
}
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

/** How the user has turned / zoomed the 3D view (on top of the normal view). */
interface View { yaw: number; pitch: number; zoom: number }
const RESET: View = { yaw: 0, pitch: 0, zoom: 1 }

export function Brain({ data }: { data: BrainData }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useMedia('(prefers-reduced-motion: reduce)')
  const [free, setFree] = useState(false)
  const freeRef = useRef(free)
  const view = useRef<View>({ ...RESET })
  /** Asks for a redraw (set while the canvas is running). */
  const kick = useRef<() => void>(() => undefined)
  // Grow from what this device last showed up to now.
  const [from] = useState(() => {
    const seen = Number(localStorage.getItem(SEEN_KEY))
    return Number.isFinite(seen) && seen >= 0 ? Math.min(seen, data.marks) : 0
  })
  const stage = stageOf(data.marks)
  // Colours are drawn in batches, one per colour, so each neuron and link knows its colour's number.
  const palette = useMemo(() => {
    const colors = [...new Set(data.neurons.map((n) => hex6(n.color)))]
    return { colors, ofNeuron: data.neurons.map((n) => colors.indexOf(hex6(n.color))) }
  }, [data.neurons])
  // Each subject's patch of cells takes a faint tint of its colour as the brain forms (once practised).
  const cellTints = useMemo(() => {
    const tints = data.subjects.map((s) => (s.marks > 0 ? rgbOf(hex6(s.color)) : undefined))
    const used = [...new Set(tints.filter((t) => !!t))]
    return {
      rgbs: used,
      ofCell: CELLS.map((c) => {
        const patch = sheetPatch(c.u, c.v, data.patches)
        const tint = patch >= 0 ? tints[patch] : undefined
        return tint ? used.indexOf(tint) : -1
      }),
    }
  }, [data.subjects, data.patches])

  useEffect(() => {
    freeRef.current = free
    kick.current()
  }, [free])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const ctx = el.getContext('2d')!
    const startedAt = performance.now()
    const growFrom = still ? data.marks : from
    let frame = 0
    let visible = true
    let width = 0
    let height = 0
    let lastDraw = 0
    // Positions are worked out again only while growing; turning the view just re-projects them.
    let shapedFor = -1
    let cells: [number, number, number][] = []
    let nerves: [number, number, number][] = []
    let shape: Shape = { fold: 0, brain: 0, patches: data.patches, vesicles: data.vesicles }
    let box = { lat: 0, y: 0, dor: 0, across: 1, tall: 1 }
    const buckets: number[][] = []

    const reshape = (marks: number) => {
      shape = { ...growthOf(marks), patches: data.patches, vesicles: data.vesicles }
      cells = CELLS.map((c) => shapePoint(c.u, c.v, shape))
      nerves = data.neurons.map((n) => shapePoint(n.u, n.v, shape))
      const lo = [Infinity, Infinity, Infinity]
      const hi = [-Infinity, -Infinity, -Infinity]
      for (const p of cells) for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k])
        hi[k] = Math.max(hi[k], p[k])
      }
      box = {
        lat: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, dor: (lo[2] + hi[2]) / 2,
        across: Math.max(hi[0] - lo[0], hi[2] - lo[2]), tall: hi[1] - lo[1],
      }
      shapedFor = marks
    }

    const resize = () => {
      const rect = el.getBoundingClientRect()
      const ratio = Math.min(2, devicePixelRatio || 1)
      width = rect.width
      height = rect.height
      el.width = Math.round(width * ratio)
      el.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    }

    const draw = (now: number) => {
      const t = (now - startedAt) / 1000
      const progress = still ? 1 : Math.min(1, (now - startedAt) / GROW_MS)
      const marks = growFrom + (data.marks - growFrom) * (1 - Math.pow(1 - progress, 3))
      if (progress >= 1) localStorage.setItem(SEEN_KEY, String(data.marks))
      if (shapedFor !== marks) reshape(marks)

      // From above while it's a plate/tube, turning to a side view as the brain forms (face to the left).
      const turn = shape.brain * shape.brain * (3 - 2 * shape.brain)
      const user = freeRef.current ? view.current : RESET
      const sway = freeRef.current || still ? 0 : 0.28 * Math.sin(t * 0.28)
      const yaw = (PI2 / 4) * turn + 0.3 * (1 - turn) + sway + user.yaw
      const pitch = BASE_PITCH + user.pitch
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
      const scale = Math.min((height * 0.86) / box.tall, (width * 0.86) / (box.across + 0.001)) * user.zoom
      const project = ([lat, y, dor]: [number, number, number]) => {
        const l = lat - box.lat
        const d = dor - box.dor
        const x1 = l * cy + d * sy
        const z1 = -l * sy + d * cy
        const y0 = y - box.y
        const y1 = y0 * cp - z1 * sp
        const z2 = y0 * sp + z1 * cp
        const p = CAMERA / (CAMERA - z2)
        return { sx: width / 2 + x1 * scale * p, sy: height / 2 + y1 * scale * p, depth: z2, p }
      }
      // Nearer points are brighter.
      const reach = box.across / 2 + 0.001
      const shade = (depth: number) => Math.min(1, Math.max(0, 0.5 + depth / (2 * reach)))

      ctx.clearRect(0, 0, width, height)

      // The cells, batched by colour (plain or a subject's tint) and by 4 brightness levels, far to near.
      const cellSize = Math.max(0.9, scale * 0.055)
      const groups = cellTints.rgbs.length + 1
      for (const bucket of buckets) bucket.length = 0
      while (buckets.length < groups * 4) buckets.push([])
      for (let i = 0; i < cells.length; i++) {
        const s = project(cells[i])
        const level = Math.min(3, Math.floor(shade(s.depth) * 4))
        buckets[(cellTints.ofCell[i] + 1) * 4 + level].push(s.sx, s.sy, cellSize * s.p * (0.75 + 0.12 * level))
      }
      for (let level = 0; level < 4; level++) {
        for (let g = 0; g < groups; g++) {
          const list = buckets[g * 4 + level]
          if (!list.length) continue
          const tint = g ? cellTints.rgbs[g - 1] : CELL_RGB
          const mix = g ? 0.55 * turn : 0
          const rgb = CELL_RGB.map((c, k) => Math.round(c + (tint[k] - c) * mix))
          ctx.fillStyle = `rgba(${rgb.join(',')}, ${0.1 + 0.13 * level})`
          ctx.beginPath()
          for (let k = 0; k < list.length; k += 3) {
            ctx.moveTo(list[k] + list[k + 2], list[k + 1])
            ctx.arc(list[k], list[k + 1], list[k + 2], 0, PI2)
          }
          ctx.fill()
        }
      }

      // Links between neurons: batched by colour and 3 brightness levels.
      const points = nerves.map(project)
      ctx.lineWidth = Math.max(0.6, scale * 0.018)
      const links = palette.colors.map(() => [[], [], []] as number[][])
      for (const [a, b] of data.links) {
        const strength = Math.min(data.neurons[a].strength, data.neurons[b].strength)
        const level = Math.min(2, Math.floor(strength * (0.4 + 0.6 * shade((points[a].depth + points[b].depth) / 2)) * 3))
        links[palette.ofNeuron[a]][level].push(points[a].sx, points[a].sy, points[b].sx, points[b].sy)
      }
      links.forEach((levels, c) => levels.forEach((list, level) => {
        if (!list.length) return
        ctx.strokeStyle = palette.colors[c] + ['26', '4d', '8c'][level]
        ctx.beginPath()
        for (let k = 0; k < list.length; k += 4) {
          ctx.moveTo(list[k], list[k + 1])
          ctx.lineTo(list[k + 2], list[k + 3])
        }
        ctx.stroke()
      }))

      // Neurons, far ones first: one glow picture each.
      const order = points.map((_, i) => i).sort((a, b) => points[a].depth - points[b].depth)
      const base = Math.max(2, scale * 0.085)
      for (const i of order) {
        const n = data.neurons[i]
        const s = points[i]
        const d = shade(s.depth)
        const pulse = still ? 1 : 1 + 0.12 * n.strength * Math.sin(t * 2.2 + i * 1.7)
        const halo = 3.2 * base * s.p * (0.7 + 0.5 * n.strength) * pulse * (0.75 + 0.25 * d)
        ctx.globalAlpha = BRIGHTNESS * (0.3 + 0.7 * n.strength) * (0.35 + 0.65 * d)
        ctx.drawImage(glow(palette.colors[palette.ofNeuron[i]]), s.sx - halo, s.sy - halo, halo * 2, halo * 2)
      }
      ctx.globalAlpha = 1
    }

    const loop = (now: number) => {
      frame = 0
      if (!visible || document.hidden) return
      // About 30 frames a second is plenty for a slow sway, and easier on phone batteries.
      if (now - lastDraw >= 30) {
        lastDraw = now
        draw(now)
      }
      if (!still || freeRef.current) frame = requestAnimationFrame(loop)
    }
    const start = () => {
      if (!frame) frame = requestAnimationFrame(loop)
    }
    kick.current = start

    // 3D mode: drag to turn, pinch or scroll to zoom.
    const pointers = new Map<number, { x: number; y: number }>()
    let pinch = 0
    const onDown = (e: PointerEvent) => {
      if (!freeRef.current) return
      el.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinch = Math.hypot(a.x - b.x, a.y - b.y)
      }
    }
    const onMove = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId)
      if (!freeRef.current || !last) return
      const v = view.current
      if (pointers.size === 1) {
        v.yaw += (e.clientX - last.x) * 0.01
        v.pitch = Math.max(-1.4, Math.min(1.4, v.pitch + (e.clientY - last.y) * 0.01))
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const distance = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch > 0) v.zoom = Math.max(0.5, Math.min(4, v.zoom * (distance / pinch)))
        pinch = distance
      }
      start()
    }
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      pinch = 0
    }
    const onWheel = (e: WheelEvent) => {
      if (!freeRef.current) return
      e.preventDefault()
      view.current.zoom = Math.max(0.5, Math.min(4, view.current.zoom * Math.exp(-e.deltaY * 0.0015)))
      start()
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })

    resize()
    const sizer = new ResizeObserver(() => {
      resize()
      if (still) draw(performance.now())
      start()
    })
    sizer.observe(el)
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) start()
    })
    watcher.observe(el)
    const onVisibility = () => !document.hidden && start()
    document.addEventListener('visibilitychange', onVisibility)
    start()
    return () => {
      cancelAnimationFrame(frame)
      sizer.disconnect()
      watcher.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('wheel', onWheel)
    }
  }, [data, palette, cellTints, from, still])

  const toggleFree = () => {
    view.current = { ...RESET }
    setFree((on) => !on)
  }
  const resetView = () => {
    view.current = { ...RESET }
    kick.current()
  }

  const practised = data.neurons.length
  const practisedSubjects = data.subjects.filter((s) => s.marks > 0)
  return (
    <div className="card brain-card">
      <div className="brain-head">
        <strong>{stage.name}</strong>
        <span>
          {data.marks.toLocaleString()} marks practised · {plural(practised, 'topic')}
          {stage.next ? ` · ${stage.next.marksLeft.toLocaleString()} more to ${stage.next.name}` : ''}
        </span>
        <span className="spacer" />
        {free && <button className="brain-btn" onClick={resetView}>Reset view</button>}
        <button className="brain-btn" aria-pressed={free} onClick={toggleFree}>{free ? 'Done' : '3D'}</button>
      </div>
      <canvas
        ref={canvas}
        className={`brain-canvas${free ? ' free' : ''}`}
        role="img"
        aria-label={`Your nervous system: ${stage.name}, ${plural(practised, 'topic')} grown.`}
      />
      {free && <p className="brain-tip">Drag to turn it · pinch or scroll to zoom</p>}
      {practised === 0
        ? <p className="brain-empty">Do your first question to grow your first neuron.</p>
        : (
          <div className="brain-legend">
            {practisedSubjects.slice(0, LEGEND_MAX).map((s) => (
              <span key={s.id}><i style={{ background: hex6(s.color) }} />{s.name}</span>
            ))}
            {practisedSubjects.length > LEGEND_MAX && <span>+{practisedSubjects.length - LEGEND_MAX} more</span>}
            <span className="brain-hint">Brighter = stronger right now</span>
          </div>
        )}
    </div>
  )
}
