import { useState } from 'react'
import {
  NORMAL, readGrowthSettings, saveGrowthSettings, stagesFor, UNIT, validStages,
  type GrowthMeasure, type GrowthSettings, type GrowthSpeed, type Stages,
} from '../lib/brain'
import { Segmented } from './Segmented'

const MEASURES: { id: GrowthMeasure; label: string }[] = [
  { id: 'marks', label: 'Marks' },
  { id: 'questions', label: 'Questions' },
  { id: 'minutes', label: 'Time' },
]
const SPEEDS: { id: GrowthSpeed; label: string }[] = [
  { id: 'slow', label: 'Slow' },
  { id: 'normal', label: 'Normal' },
  { id: 'fast', label: 'Fast' },
  { id: 'custom', label: 'Custom' },
]
const STAGE_NAMES = ['Starts folding', 'Tube closes', 'Brain starts', 'Full brain']

/** Settings → how the Home brain grows (saved on this device). */
export function BrainGrowthCard() {
  const [settings, setSettings] = useState<GrowthSettings>(readGrowthSettings)
  // What's typed in the Custom boxes (may be half-typed or out of order until fixed).
  const [typed, setTyped] = useState<string[]>(() => settings.custom.map(String))
  const save = (next: GrowthSettings) => {
    setSettings(next)
    saveGrowthSettings(next)
  }
  const unit = UNIT[settings.measure][1]
  const numbers = typed.map(Number)
  const valid = validStages(numbers)

  const chooseMeasure = (measure: GrowthMeasure) => {
    // Custom numbers mean something different in another measure: start them from that measure's Normal.
    const custom: Stages = [...NORMAL[measure]]
    setTyped(custom.map(String))
    save({ ...settings, measure, custom })
  }
  const type = (i: number, value: string) => {
    const next = typed.map((x, k) => (k === i ? value : x))
    setTyped(next)
    const stages = validStages(next.map(Number))
    if (stages) save({ ...settings, custom: stages })
  }

  return (
    <div className="card stack">
      <h2>Brain growth</h2>
      <p className="muted small">How the nervous system on Home grows. It never shrinks back. Saved on this device.</p>
      <label className="field-label">What counts</label>
      <Segmented options={MEASURES} value={settings.measure} onChange={chooseMeasure} label="What counts" />
      <label className="field-label">Speed</label>
      <Segmented options={SPEEDS} value={settings.speed} onChange={(speed) => save({ ...settings, speed })} label="Speed" />
      {settings.speed === 'custom'
        ? (
          <div className="growth-grid">
            {STAGE_NAMES.map((name, i) => (
              <label key={name}>
                <span>{name}</span>
                <input type="number" inputMode="numeric" min={1} value={typed[i]} onChange={(e) => type(i, e.target.value)} aria-label={`${name} (${unit})`} />
              </label>
            ))}
            <p className={`small ${valid ? 'muted' : 'error'}`}>
              {valid ? `In ${unit}.` : 'Each number must be bigger than the one before (all above 0). Until then the last good numbers are kept.'}
            </p>
          </div>
        )
        : (
          <p className="muted small">
            {stagesFor(settings).map((n, i) => `${STAGE_NAMES[i]}: ${n.toLocaleString()}`).join(' · ')} {unit}
          </p>
        )}
    </div>
  )
}
