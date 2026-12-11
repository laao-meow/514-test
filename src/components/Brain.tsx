import { useEffect, useMemo, useRef, useState } from 'react'
import { growthOf, hash01, shapePoint, stageOf, UNIT, type BrainData, type Shape } from '../lib/brain'
import { plural } from '../lib/format'
import { useMedia } from '../lib/attempts'
import { readJson } from '../lib/storage'
import { Modal } from './Modal'
import { bySpecOrder } from '../lib/specPresets'

/** Last growth shown on this device, so reaching a new stage plays as an animation. */
const SEEN_KEY = 'qb.brainSeen2'
/** The subjects / topics chosen under "Show" (empty = everything). */
const SHOW_KEY = 'qb.brainShow'
const GROW_MS = 2600
const CAMERA = 30
const BASE_PITCH = 0.14
const CELL_RGB = '150, 175, 230'
const PI2 = Math.PI * 2
/** Extra cells that fill in the brain once it's fully grown and keeps getting denser. */
const EXTRA_CELLS = 1800

interface Cell { u: number; v: number; depth: number }

/** The body's cells: a jittered grid over the sheet, denser at the head end, some on the surface and some inside. */
const CELLS: Cell[] = (() => {
  const rows = 92
  const cols = 15
  const cells: Cell[] = []
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const key = `${i}:${j}`
      const w = Math.min(0.999, Math.max(0.001, (i + 0.15 + 0.7 * hash01(key, 1)) / rows))
      const v = Math.max(-0.99, Math.min(0.99, ((j + 0.1 + 0.8 * hash01(key, 2)) / cols) * 2 - 1))
      // Just under half sit on the surface (so the shape reads clearly); the rest fill the inside.
      const depth = hash01(key, 3) < 0.45 ? 1 : 0.2 + 0.8 * Math.sqrt(hash01(key, 4))
      cells.push({ u: Math.pow(w, 1.8), v, depth })
    }
  }
  return cells
})()
/** Cells that only appear as the grown brain gets denser (inside the cerebrum and cerebellum). */
const EXTRA: Cell[] = Array.from({ length: EXTRA_CELLS }, (_, i) => ({
  u: 0.38 * hash01(`x${i}`, 1),
  v: hash01(`x${i}`, 2) * 2 - 1,
  depth: 0.15 + 0.85 * Math.cbrt(hash01(`x${i}`, 3)),
}))

/** `#rgb`/`#rrggbb` → `#rrggbb` (link colours add a 2-digit alpha). */
function hex6(color: string) {
  const c = color.trim()
  if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map((x) => x + x).join('')
  return /^#[0-9a-f]{6}$/i.test(c) ? c : '#7aa2ff'
}

/** How the user has turned / zoomed the 3D view (on top of the normal view). */
interface View { yaw: number; pitch: number; zoom: number }
const RESET: View = { yaw: 0, pitch: 0, zoom: 1 }

interface ShowChoice { subjects: string[]; topics: string[] }

export function Brain({ data }: { data: BrainData }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useMedia('(prefers-reduced-motion: reduce)')
  const [free, setFree] = useState(false)
  const freeRef = useRef(free)
  const view = useRef<View>({ ...RESET })
  /** Asks for a redraw (set while the canvas is running). */
  const kick = useRef<() => void>(() => undefined)
  const [show, setShowState] = useState<ShowChoice>(() => readJson<ShowChoice>(SHOW_KEY) ?? { subjects: [], topics: [] })
  const [picking, setPicking] = useState(false)
  const setShow = (next: ShowChoice) => {
    localStorage.setItem(SHOW_KEY, JSON.stringify(next))
    setShowState(next)
  }
  // Grow from what this device last showed up to now.
  const [from] = useState(() => {
    const seen = Number(localStorage.getItem(SEEN_KEY))
    return Number.isFinite(seen) && seen >= 0 ? Math.min(seen, data.amount) : 0
  })
  const stage = stageOf(data.amount, data.stages)
  const unit = UNIT[data.measure]

  // Which neurons are shown: everything, or only the chosen subjects / topics.
  const filtering = show.subjects.length + show.topics.length > 0
  const visible = useMemo(() => {
    const subjects = new Set(show.subjects)
    const topics = new Set(show.topics)
    return data.neurons.map((n) => !filtering || subjects.has(n.subjectId) || topics.has(n.topicId))
  }, [data.neurons, show, filtering])

  // Colours are drawn in batches, one per colour, so each neuron knows its colour's number.
  const palette = useMemo(() => {
    const colors = [...new Set(data.neurons.map((n) => hex6(n.color)))]
    return { colors, ofNeuron: data.neurons.map((n) => colors.indexOf(hex6(n.color))) }
  }, [data.neurons])

  useEffect(() => {
    freeRef.current = free
    kick.current()
  }, [free])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const ctx = el.getContext('2d')!
    const startedAt = performance.now()
    const growFrom = still ? data.amount : from
    let frame = 0
    let visibleOnScreen = true
    let width = 0
    let height = 0
    let lastDraw = 0
    // Positions are worked out again only while growing; turning the view just re-projects them.
    let shapedFor = -1
    let cells: [number, number, number][] = []
    let nerves: [number, number, number][] = []
    let growth = { fold: 0, brain: 0, dense: 0 }
    let box = { lat: 0, y: 0, dor: 0, across: 1, tall: 1 }
    const buckets: number[][] = [[], [], [], []]

    const reshape = (amount: number) => {
      growth = growthOf(amount, data.stages)
      const shape: Shape = growth
      const extra = Math.round(growth.dense * EXTRA_CELLS)
      cells = CELLS.map((c) => shapePoint(c.u, c.v, c.depth, shape))
      for (let i = 0; i < extra; i++) cells.push(shapePoint(EXTRA[i].u, EXTRA[i].v, EXTRA[i].depth, shape))
      nerves = data.neurons.map((n) => shapePoint(n.u, n.v, n.depth, shape))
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
      shapedFor = amount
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
      const amount = growFrom + (data.amount - growFrom) * (1 - Math.pow(1 - progress, 3))
      if (progress >= 1) localStorage.setItem(SEEN_KEY, String(data.amount))
      if (shapedFor !== amount) reshape(amount)

      // From behind while it's a plate/tube, turning to a side view as the brain forms (face to the left).
      const turn = growth.brain * growth.brain * (3 - 2 * growth.brain)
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
      // Nearer points are bigger and brighter.
      const reach = box.across / 2 + 0.001
      const shade = (depth: number) => Math.min(1, Math.max(0, 0.5 + depth / (2 * reach)))

      ctx.clearRect(0, 0, width, height)

      // The body's cells, batched by 4 brightness levels (far → near) so drawing stays quick.
      const cellSize = Math.max(0.8, scale * 0.05)
      for (const bucket of buckets) bucket.length = 0
      for (const pos of cells) {
        const s = project(pos)
        const level = Math.min(3, Math.floor(shade(s.depth) * 4))
        buckets[level].push(s.sx, s.sy, cellSize * s.p * (0.6 + 0.2 * level))
      }
      // Fainter when only some subjects are shown, so the chosen neurons stand out.
      const body = filtering ? 0.6 : 1
      buckets.forEach((list, level) => {
        if (!list.length) return
        ctx.fillStyle = `rgba(${CELL_RGB}, ${(0.07 + 0.12 * level) * body})`
        ctx.beginPath()
        for (let k = 0; k < list.length; k += 3) {
          ctx.moveTo(list[k] + list[k + 2], list[k + 1])
          ctx.arc(list[k], list[k + 1], list[k + 2], 0, PI2)
        }
        ctx.fill()
      })

      // Links: few and thin at first, more and thicker as it matures (closest pairs first).
      const points = nerves.map(project)
      const maturity = Math.min(1, 0.15 + 0.45 * growth.brain + 0.4 * growth.dense)
      const linkCount = Math.round(data.links.length * maturity)
      ctx.lineWidth = Math.max(0.4, scale * (0.006 + 0.022 * growth.dense))
      const linkBatches = palette.colors.map(() => [] as number[])
      for (let l = 0; l < linkCount; l++) {
        const [a, b] = data.links[l]
        if (!visible[a] || !visible[b]) continue
        linkBatches[palette.ofNeuron[a]].push(points[a].sx, points[a].sy, points[b].sx, points[b].sy)
      }
      linkBatches.forEach((list, c) => {
        if (!list.length) return
        ctx.strokeStyle = palette.colors[c] + '55'
        ctx.beginPath()
        for (let k = 0; k < list.length; k += 4) {
          ctx.moveTo(list[k], list[k + 1])
          ctx.lineTo(list[k + 2], list[k + 3])
        }
        ctx.stroke()
      })

      // Neurons, far ones first: small at first, bigger the more you review; solid when strong.
      const order = points.map((_, i) => i).filter((i) => visible[i]).sort((a, b) => points[a].depth - points[b].depth)
      const base = Math.max(2, scale * 0.075)
      for (const i of order) {
        const n = data.neurons[i]
        const s = points[i]
        const d = shade(s.depth)
        const pulse = still ? 1 : 1 + 0.05 * Math.sin(t * 1.6 + i * 1.7)
        const r = base * s.p * (0.5 + 0.9 * n.size) * pulse * (0.75 + 0.25 * d)
        ctx.globalAlpha = (0.3 + 0.7 * n.strength) * (0.4 + 0.6 * d)
        ctx.fillStyle = palette.colors[palette.ofNeuron[i]]
        ctx.beginPath()
        ctx.arc(s.sx, s.sy, r, 0, PI2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    const loop = (now: number) => {
      frame = 0
      if (!visibleOnScreen || document.hidden) return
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
    kick.current = () => {
      lastDraw = 0
      start()
    }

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
      kick.current()
    })
    sizer.observe(el)
    const watcher = new IntersectionObserver(([entry]) => {
      visibleOnScreen = entry.isIntersecting
      if (visibleOnScreen) start()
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
  }, [data, palette, visible, filtering, from, still])

  const toggleFree = () => {
    view.current = { ...RESET }
    setFree((on) => !on)
  }
  const resetView = () => {
    view.current = { ...RESET }
    kick.current()
  }

  const practised = data.neurons.length
  const shownCount = visible.filter(Boolean).length
  const amountText = `${data.amount.toLocaleString()} ${data.amount === 1 ? unit[0] : unit[1]}`
  return (
    <div className="card brain-card">
      <div className="brain-head">
        <strong>{stage.name}</strong>
        <span>
          {amountText} · {plural(practised, 'topic')}
          {stage.next ? ` · ${stage.next.left.toLocaleString()} more to ${stage.next.name}` : ''}
        </span>
        <span className="spacer" />
        {practised > 0 && (
          <button className="brain-btn" aria-pressed={filtering} onClick={() => setPicking(true)}>
            {filtering ? `Showing ${shownCount} of ${practised}` : 'Show…'}
          </button>
        )}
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
            {data.subjects.slice(0, 10).map((s) => (
              <span key={s.id} className={filtering && !show.subjects.includes(s.id) && !data.topics.some((t) => t.subjectId === s.id && show.topics.includes(t.id)) ? 'off' : ''}>
                <i style={{ background: hex6(s.color) }} />{s.name}
              </span>
            ))}
            {data.subjects.length > 10 && <span>+{data.subjects.length - 10} more</span>}
            <span className="brain-hint">Bigger = reviewed more · solid = stronger now</span>
          </div>
        )}
      {picking && <ShowPicker data={data} show={show} onChange={setShow} onClose={() => setPicking(false)} />}
    </div>
  )
}

/** Tick subjects and/or topics to show only those neurons. */
function ShowPicker({ data, show, onChange, onClose }: {
  data: BrainData
  show: ShowChoice
  onChange: (next: ShowChoice) => void
  onClose: () => void
}) {
  const [open, setOpen] = useState<string>()
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <Modal title="Show on the brain" onClose={onClose}>
      <div className="stack tight">
        <p className="muted small">Tick subjects or single topics. Everything not ticked disappears. Nothing ticked = show everything.</p>
        {data.subjects.map((s) => {
          const topics = data.topics.filter((t) => t.subjectId === s.id).sort(bySpecOrder)
          const picked = topics.filter((t) => show.topics.includes(t.id)).length
          return (
            <div key={s.id} className="show-subject">
              <div className="show-row">
                <label>
                  <input
                    type="checkbox"
                    checked={show.subjects.includes(s.id)}
                    onChange={() => onChange({ ...show, subjects: toggle(show.subjects, s.id) })}
                  />
                  <i style={{ background: hex6(s.color) }} /> {s.name}
                </label>
                <button className="ghost small" onClick={() => setOpen(open === s.id ? undefined : s.id)}>
                  {open === s.id ? 'Hide topics' : `Topics (${picked ? `${picked} ticked` : topics.length})`}
                </button>
              </div>
              {open === s.id && (
                <div className="show-topics">
                  {topics.map((t) => (
                    <label key={t.id}>
                      <input
                        type="checkbox"
                        checked={show.subjects.includes(s.id) || show.topics.includes(t.id)}
                        disabled={show.subjects.includes(s.id)}
                        onChange={() => onChange({ ...show, topics: toggle(show.topics, t.id) })}
                      />
                      {t.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        <div className="row-buttons">
          <button onClick={() => onChange({ subjects: [], topics: [] })}>Show all</button>
          <span className="spacer" />
          <button className="primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </Modal>
  )
}
