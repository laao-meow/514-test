import { useState } from 'react'
import { TRACK, type Slice } from '../lib/pie'

/** A donut chart with a 2px surface gap between slices, hover highlight and optional centre text. */
export function Pie({ slices, size = 160, center, sub, label }: {
  slices: Slice[]
  size?: number
  center?: string
  sub?: string
  /** Accessible description of the chart. */
  label: string
}) {
  const [hover, setHover] = useState<string>()
  const total = slices.reduce((n, s) => n + s.value, 0)
  const r = size / 2
  const inner = r * 0.58
  const live = total > 0 ? slices.filter((s) => s.value > 0) : []
  // Each slice starts where the ones before it end (from 12 o'clock).
  const starts = live.map((_, i) => live.slice(0, i).reduce((n, p) => n + p.value, 0) / total)
  const paths = live.map((s, i) => {
    const frac = s.value / total
    const a0 = -Math.PI / 2 + starts[i] * Math.PI * 2
    const a1 = a0 + frac * Math.PI * 2
    return { s, d: frac >= 0.9999 ? ring(r, r, r - 1, inner) : arc(r, r, r - 1, inner, a0, a1), frac }
  })
  const h = paths.find((p) => p.s.key === hover)

  return (
    <figure className="pie" style={{ width: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={label}>
        {total === 0 && <path d={ring(r, r, r - 1, inner)} fill={TRACK} fillRule="evenodd" />}
        {paths.map(({ s, d, frac }) => (
          <path
            key={s.key}
            d={d}
            fill={s.color}
            fillRule="evenodd"
            style={{ stroke: 'var(--card)' }}
            strokeWidth={2}
            strokeLinejoin="round"
            opacity={hover && hover !== s.key ? 0.45 : 1}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(undefined)}
            onClick={(e) => {
              e.stopPropagation()
              setHover(hover === s.key ? undefined : s.key)
            }}
          >
            <title>{`${s.label}: ${Math.round(frac * 100)}%${s.detail ? ` (${s.detail})` : ''}`}</title>
          </path>
        ))}
      </svg>
      <div className="pie-center" aria-hidden>
        {h ? (
          <>
            <strong>{Math.round(h.frac * 100)}%</strong>
            <span>{h.s.label}</span>
          </>
        ) : (
          <>
            {center && <strong>{center}</strong>}
            {sub && <span>{sub}</span>}
          </>
        )}
      </div>
    </figure>
  )
}

export function Legend({ slices }: { slices: Slice[] }) {
  const total = slices.reduce((n, s) => n + s.value, 0)
  return (
    <ul className="legend">
      {slices.map((s) => (
        <li key={s.key}>
          <span className="swatch" style={{ background: s.color }} />
          <span className="legend-label">{s.label}</span>
          <span className="legend-val">{total ? Math.round((s.value / total) * 100) : 0}%</span>
          {s.detail && <span className="legend-detail">{s.detail}</span>}
        </li>
      ))}
    </ul>
  )
}

function arc(cx: number, cy: number, ro: number, ri: number, a0: number, a1: number) {
  const large = a1 - a0 > Math.PI ? 1 : 0
  const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`
  return `M ${p(ro, a0)} A ${ro} ${ro} 0 ${large} 1 ${p(ro, a1)} L ${p(ri, a1)} A ${ri} ${ri} 0 ${large} 0 ${p(ri, a0)} Z`
}

function ring(cx: number, cy: number, ro: number, ri: number) {
  const circle = (rad: number) => `M ${cx - rad} ${cy} a ${rad} ${rad} 0 1 0 ${rad * 2} 0 a ${rad} ${rad} 0 1 0 ${-rad * 2} 0 Z`
  return `${circle(ro)} ${circle(ri)}`
}
