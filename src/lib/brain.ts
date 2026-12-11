import type { Attempt, Subcategory, Subject } from '../db'
import { bySpecOrder } from './specPresets'
import { byName } from './format'

/**
 * The Home "nervous system": grows like an embryo's (flat neural plate → folds → neural tube →
 * brain + spinal cord) as total marks attempted build up, and never shrinks back. Each practised
 * topic is a neuron whose brightness shows how strong that topic is right now.
 */

/** Marks attempted at which each stage starts / finishes (about 3 months of steady revision to a full brain). */
export const GROWTH = { foldStart: 150, tubeClosed: 600, brainStart: 800, brainFull: 3000 }

const DAY = 86_400_000

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** How folded (0 = flat, 1 = closed tube) and how much brain (0..1) for a total of marks attempted. */
export function growthOf(marks: number) {
  return { fold: smooth(GROWTH.foldStart, GROWTH.tubeClosed, marks), brain: smooth(GROWTH.brainStart, GROWTH.brainFull, marks) }
}

/** Name of the current stage and what comes next. */
export function stageOf(marks: number): { name: string; next?: { name: string; marksLeft: number } } {
  const left = (at: number) => Math.max(1, Math.ceil(at - marks))
  if (marks < GROWTH.foldStart) return { name: 'Neural plate', next: { name: 'start folding', marksLeft: left(GROWTH.foldStart) } }
  if (marks < GROWTH.tubeClosed) return { name: 'Neural folds rising', next: { name: 'close into a tube', marksLeft: left(GROWTH.tubeClosed) } }
  if (marks < GROWTH.brainStart) return { name: 'Neural tube', next: { name: 'start growing a brain', marksLeft: left(GROWTH.brainStart) } }
  if (marks < GROWTH.brainFull) return { name: 'Brain and spinal cord forming', next: { name: 'a fully grown brain', marksLeft: left(GROWTH.brainFull) } }
  return { name: 'Brain and spinal cord' }
}

export interface Neuron {
  topicId: string
  topicName: string
  subjectId: string
  color: string
  /** 0..1: recent score, dimmed when the topic hasn't been practised for a while. */
  strength: number
  /** Where it sits on the flat sheet: u 0 (head) .. 1 (tail), v -1 .. 1 across. */
  u: number
  v: number
}

export interface BrainData {
  /** Marks attempted in total (drives growth). */
  marks: number
  neurons: Neuron[]
  /** Pairs of neuron indexes to join with a line. */
  links: [number, number][]
  /** Subjects in sheet order (each owns a band of the sheet, later a region of the brain). */
  subjects: Pick<Subject, 'id' | 'name' | 'color'>[]
}

/**
 * Strength of one topic: an age-weighted share of marks scored (older attempts fade with the
 * half-life from Settings), then dimmed the longer it's been since you last practised it.
 */
export function topicStrength(attempts: Pick<Attempt, 'at' | 'marksScored' | 'marksAvailable'>[], halfLifeDays: number, now = Date.now()) {
  const half = Math.max(0.5, halfLifeDays) * DAY
  // Start from a "half right" prior worth one attempt, so one result can't swing it fully.
  let scored = 0.5
  let weight = 1
  let last = 0
  for (const a of attempts) {
    if (a.marksAvailable <= 0) continue
    const w = Math.pow(0.5, Math.max(0, now - a.at) / half)
    scored += w * (a.marksScored / a.marksAvailable)
    weight += w
    last = Math.max(last, a.at)
  }
  const accuracy = scored / weight
  const freshness = Math.pow(0.5, Math.max(0, now - last) / (2 * half))
  return clamp01(accuracy * (0.35 + 0.65 * freshness))
}

/** Works out every practised topic's neuron, its place on the sheet and its links. */
export function buildBrain(
  attempts: Attempt[],
  subjects: Subject[],
  subcategories: Subcategory[],
  halfLifeDays: number,
  now = Date.now(),
): BrainData {
  const byTopic = new Map<string, Attempt[]>()
  let marks = 0
  for (const a of attempts) {
    marks += a.marksAvailable
    for (const id of a.subcategoryIds) {
      const list = byTopic.get(id)
      if (list) list.push(a)
      else byTopic.set(id, [a])
    }
  }

  const ordered = [...subjects].sort(byName)
  const neurons: Neuron[] = []
  const links: [number, number][] = []
  ordered.forEach((subject, s) => {
    const bandStart = s / ordered.length
    const bandLength = 1 / ordered.length
    // Every topic of the subject keeps a fixed slot (spec order), so neurons don't jump about as new ones appear.
    const topics = subcategories.filter((c) => c.subjectId === subject.id).sort(bySpecOrder)
    const first = neurons.length
    topics.forEach((topic, j) => {
      const own = byTopic.get(topic.id)
      if (!own) return // never practised: not grown yet
      neurons.push({
        topicId: topic.id,
        topicName: topic.name,
        subjectId: subject.id,
        color: subject.color,
        strength: topicStrength(own, halfLifeDays, now),
        u: bandStart + bandLength * (0.08 + 0.84 * (j + 0.5) / topics.length),
        v: (((j * 0.6180339887) % 1) * 2 - 1) * 0.85,
      })
    })
    // Join each neuron to its two nearest neighbours in the same subject.
    const mine = neurons.slice(first)
    const seen = new Set<string>()
    mine.forEach((n, i) => {
      mine
        .map((m, k) => ({ k, d: (m.u - n.u) ** 2 * 40 + (m.v - n.v) ** 2 }))
        .filter((x) => x.k !== i)
        .sort((a, b) => a.d - b.d)
        .slice(0, 2)
        .forEach(({ k }) => {
          const key = i < k ? `${i}-${k}` : `${k}-${i}`
          if (seen.has(key)) return
          seen.add(key)
          links.push([first + i, first + k])
        })
    })
  })
  return { marks, neurons, links, subjects: ordered.map(({ id, name, color }) => ({ id, name, color })) }
}

// ---- Shape -------------------------------------------------------------------------------

/** Length of the sheet (world units); its half-width at each point is `halfWidth(u)`. */
export const LENGTH = 10

/** Half-width of the flat sheet: broad at the head end, narrow at the tail, rounded ends. */
function halfWidth(u: number) {
  const ends = Math.sqrt(clamp01(u / 0.05)) * Math.sqrt(clamp01((1 - u) / 0.04))
  return 1.5 * (1 + 0.6 * (1 - u) ** 2) * ends
}

/** How much wider than the plain tube the brain swells at u (three bulges: fore-, mid- and hindbrain). */
function bulge(u: number) {
  const bump = (at: number, size: number, width: number) => size * Math.exp(-(((u - at) / width) ** 2))
  return bump(0.09, 3.6, 0.075) + bump(0.21, 2.1, 0.05) + bump(0.31, 2.3, 0.055)
}

/** Neurons move up into the brain as it grows: the whole sheet maps into the head. */
export const brainU = (u: number, brain: number) => u + (0.04 + u * 0.32 - u) * brain

/**
 * 3D position of a point of the sheet (u along, v across) for a given growth.
 * x = across, y = along (head at the top, negative), z = towards the viewer.
 * The middle closes first, then the closing zips towards both ends, as in a real embryo.
 */
export function sheetPoint(u: number, v: number, fold: number, brain: number): [number, number, number] {
  const w = halfWidth(u)
  const local = clamp01((fold * 1.35 - 0.35 * Math.abs(u - 0.45) / 0.55) / 1)
  const s = v * w
  let x: number
  let z: number
  if (local < 0.001) {
    x = s
    z = 0
  } else {
    // Bend the strip into an arc of the same width; fully folded it's a closed circle.
    const r = w / (local * Math.PI)
    const phi = s / r
    x = r * Math.sin(phi)
    z = r * (1 - Math.cos(phi)) - local * (w / Math.PI)
  }
  // Once closed: the head swells into the brain and the cord slims down a little.
  const k = 1 + brain * (bulge(u) - 0.35 * smooth(0.3, 0.45, u))
  const y = (u - 0.5) * LENGTH
  return [x * k, y, z * k]
}
