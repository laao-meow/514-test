import { useEffect, useMemo, useRef, useState } from 'react'
import { brainU, growthOf, sheetPoint, stageOf, type BrainData } from '../lib/brain'
import { plural } from '../lib/format'
import { useMedia } from '../lib/attempts'

/** Last growth shown on this device, so reaching a new stage plays as an animation. */
const SEEN_KEY = 'qb.brainSeen'
const GROW_MS = 2600
const CAMERA = 26

/** Background cells of the sheet: a jittered grid, the same every time. */
const CELLS = (() => {
  const rows = 70
  const cols = 11
  const cells: { u: number; v: number }[] = []
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const jitter = (n: number) => (Math.sin(n * 12.9898) * 43758.5453) % 1
      cells.push({ u: (i + 0.5 + 0.35 * jitter(i * 31 + j)) / rows, v: ((j + 0.5 + 0.4 * jitter(i * 17 + j * 7 + 3)) / cols) * 2 - 1 })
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
  gradient.addColorStop(0, color)
  gradient.addColorStop(0.35, color + '88')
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

export function Brain({ data }: { data: BrainData }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useMedia('(prefers-reduced-motion: reduce)')
  // Grow from what this device last showed up to now.
  const [from] = useState(() => {
    const seen = Number(localStorage.getItem(SEEN_KEY))
    return Number.isFinite(seen) && seen >= 0 ? Math.min(seen, data.marks) : 0
  })
  const stage = stageOf(data.marks)
  const colors = useMemo(() => data.neurons.map((n) => hex6(n.color)), [data.neurons])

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
    let fitFor = -1
    let fit = { scale: 1, centre: 0 }

    const resize = () => {
      const rect = el.getBoundingClientRect()
      const ratio = Math.min(2, devicePixelRatio || 1)
      width = rect.width
      height = rect.height
      el.width = Math.round(width * ratio)
      el.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      fitFor = -1
    }

    const draw = (now: number) => {
      const t = (now - startedAt) / 1000
      const progress = Math.min(1, (now - startedAt) / GROW_MS)
      const eased = 1 - Math.pow(1 - progress, 3)
      const marks = growFrom + (data.marks - growFrom) * eased
      if (progress >= 1) localStorage.setItem(SEEN_KEY, String(data.marks))
      const { fold, brain } = growthOf(marks)

      // Scale so the whole shape fits (worked out again only while it's growing or after a resize).
      if (fitFor !== marks) {
        let top = Infinity
        let bottom = -Infinity
        let side = 0
        for (const c of CELLS) {
          const [x, y, z] = sheetPoint(c.u, c.v, fold, brain)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
          side = Math.max(side, Math.hypot(x, z))
        }
        fit = { scale: Math.min((height * 0.84) / (bottom - top), (width * 0.86) / (2 * side + 0.001)), centre: (top + bottom) / 2 }
        fitFor = marks
      }

      // A slow sway so it reads as 3D; tilted a little towards you.
      const yaw = still ? 0.35 : 0.35 + 0.55 * Math.sin(t * 0.28)
      const pitch = 0.22
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
      const project = (x: number, y: number, z: number) => {
        const x1 = x * cy + z * sy
        const z1 = -x * sy + z * cy
        const y1 = (y - fit.centre) * cp - z1 * sp
        const z2 = (y - fit.centre) * sp + z1 * cp
        const p = CAMERA / (CAMERA - z2)
        return { sx: width / 2 + x1 * fit.scale * p, sy: height / 2 + y1 * fit.scale * p, depth: z2, p }
      }

      ctx.clearRect(0, 0, width, height)
      // Nearer points are brighter (depth is roughly -2.5..2.5 world units).
      const shade = (depth: number) => Math.min(1, Math.max(0, 0.5 + depth / 4.4))

      // The sheet's cells.
      const cellSize = Math.max(1.1, fit.scale * 0.075)
      for (const c of CELLS) {
        const [x, y, z] = sheetPoint(c.u, c.v, fold, brain)
        const s = project(x, y, z)
        const d = shade(s.depth)
        ctx.fillStyle = `rgba(150, 175, 230, ${0.12 + 0.33 * d})`
        ctx.beginPath()
        ctx.arc(s.sx, s.sy, cellSize * s.p * (0.75 + 0.35 * d), 0, Math.PI * 2)
        ctx.fill()
      }

      // Neurons and the links between them.
      const points = data.neurons.map((n) => {
        const [x, y, z] = sheetPoint(brainU(n.u, brain), n.v, fold, brain)
        return project(x, y, z)
      })
      ctx.lineWidth = Math.max(0.6, fit.scale * 0.02)
      for (const [a, b] of data.links) {
        const strength = Math.min(data.neurons[a].strength, data.neurons[b].strength)
        ctx.strokeStyle = colors[a] + Math.round(40 + 120 * strength).toString(16).padStart(2, '0')
        ctx.beginPath()
        ctx.moveTo(points[a].sx, points[a].sy)
        ctx.lineTo(points[b].sx, points[b].sy)
        ctx.stroke()
      }
      const order = points.map((_, i) => i).sort((a, b) => points[a].depth - points[b].depth)
      const base = Math.max(2.2, fit.scale * 0.11)
      for (const i of order) {
        const n = data.neurons[i]
        const s = points[i]
        const d = shade(s.depth)
        const pulse = still ? 1 : 1 + 0.12 * n.strength * Math.sin(t * 2.2 + i * 1.7)
        const r = base * s.p * (0.7 + 0.6 * n.strength) * pulse
        ctx.globalAlpha = (0.25 + 0.75 * n.strength) * (0.55 + 0.45 * d)
        const halo = r * 4.2
        ctx.drawImage(glow(colors[i]), s.sx - halo, s.sy - halo, halo * 2, halo * 2)
        ctx.globalAlpha = (0.4 + 0.6 * n.strength) * (0.6 + 0.4 * d)
        ctx.fillStyle = colors[i]
        ctx.beginPath()
        ctx.arc(s.sx, s.sy, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.globalAlpha *= n.strength
        ctx.beginPath()
        ctx.arc(s.sx, s.sy, r * 0.45, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    const loop = (now: number) => {
      frame = 0
      if (!visible || document.hidden) return
      draw(now)
      // Still mode: one picture, redrawn only on resize.
      if (!still) frame = requestAnimationFrame(loop)
    }
    const start = () => {
      if (!frame) frame = requestAnimationFrame(loop)
    }

    resize()
    const sizer = new ResizeObserver(() => {
      resize()
      if (still) draw(performance.now() + GROW_MS)
      else start()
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
    }
  }, [data, colors, from, still])

  const practised = data.neurons.length
  return (
    <div className="card brain-card">
      <div className="brain-head">
        <strong>{stage.name}</strong>
        <span>
          {data.marks.toLocaleString()} marks practised · {plural(practised, 'topic')}
          {stage.next ? ` · ${stage.next.marksLeft.toLocaleString()} more to ${stage.next.name}` : ''}
        </span>
      </div>
      <canvas
        ref={canvas}
        className="brain-canvas"
        role="img"
        aria-label={`Your nervous system: ${stage.name}, ${plural(practised, 'topic')} grown.`}
      />
      {practised === 0
        ? <p className="brain-empty">Do your first question to grow your first neuron.</p>
        : (
          <div className="brain-legend">
            {data.subjects.filter((s) => data.neurons.some((n) => n.subjectId === s.id)).map((s) => (
              <span key={s.id}><i style={{ background: hex6(s.color) }} />{s.name}</span>
            ))}
            <span className="brain-hint">Brighter = stronger right now</span>
          </div>
        )}
    </div>
  )
}
