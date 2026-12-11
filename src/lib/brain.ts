import type { Attempt, Subcategory, Subject } from '../db'
import { readJson } from './storage'

/**
 * The Home "nervous system": grows like an embryo's (flat neural plate → folds → neural tube →
 * brain + spinal cord) as you practise, and never shrinks back. After it's fully grown it keeps
 * getting denser (more cells, more and thicker links). Each practised topic is a neuron, placed in
 * the order you first practised it (back of the brain → front), all subjects mixed together. A neuron
 * grows with how often you review the topic, and is solid when the topic is strong right now.
 *
 * World coordinates: [lateral (left/right), y (down the body; the head is negative), dorsal (towards
 * the back)]. The plate is seen from the back; the finished brain from the side (face to the left).
 */

const DAY = 86_400_000
const PI = Math.PI

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** A steady pseudo-random number 0..1 from a string (so things stay put between visits). */
export function hash01(text: string, salt = 0) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return ((h >>> 0) % 100000) / 100000
}

// ---- Growth settings -----------------------------------------------------------------------

export type GrowthMeasure = 'marks' | 'questions' | 'minutes'
export type GrowthSpeed = 'slow' | 'normal' | 'fast' | 'custom'
/** Amounts at which it starts folding, the tube closes, the brain starts, the brain is full. */
export type Stages = [number, number, number, number]

export interface GrowthSettings {
  measure: GrowthMeasure
  speed: GrowthSpeed
  /** Used when speed is 'custom' (in the chosen measure). */
  custom: Stages
}

export const GROWTH_KEY = 'qb.brainGrowth'

/** Normal speed for each measure (questions ≈ 5 marks each; 45 s a mark). */
export const NORMAL: Record<GrowthMeasure, Stages> = {
  marks: [150, 600, 800, 3000],
  questions: [30, 120, 160, 600],
  minutes: [110, 450, 600, 2250],
}
export const SPEED_FACTOR: Record<Exclude<GrowthSpeed, 'custom'>, number> = { slow: 2, normal: 1, fast: 1 / 3 }
export const UNIT: Record<GrowthMeasure, [string, string]> = {
  marks: ['mark', 'marks'],
  questions: ['question', 'questions'],
  minutes: ['minute', 'minutes'],
}

export function readGrowthSettings(): GrowthSettings {
  const saved = readJson<Partial<GrowthSettings>>(GROWTH_KEY)
  const measure = saved?.measure && saved.measure in NORMAL ? saved.measure : 'marks'
  const speed = saved?.speed && ['slow', 'normal', 'fast', 'custom'].includes(saved.speed) ? saved.speed : 'normal'
  const custom = validStages(saved?.custom) ?? NORMAL[measure]
  return { measure, speed, custom }
}

export function saveGrowthSettings(s: GrowthSettings) {
  localStorage.setItem(GROWTH_KEY, JSON.stringify(s))
  window.dispatchEvent(new Event('qb-brain-growth'))
}

/** Four increasing, positive numbers, or undefined. */
export function validStages(x: unknown): Stages | undefined {
  if (!Array.isArray(x) || x.length !== 4 || !x.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return undefined
  return x.every((n, i) => i === 0 || n > x[i - 1]) ? (x as Stages) : undefined
}

/** The stage amounts in use for these settings. */
export function stagesFor(s: GrowthSettings): Stages {
  if (s.speed === 'custom') return s.custom
  const f = SPEED_FACTOR[s.speed]
  return NORMAL[s.measure].map((n) => Math.max(1, Math.round(n * f))) as Stages
}

/** How far it has grown for an amount: folding 0..1, brain 0..1, then extra density 0..1 (full at 3× a full brain). */
export function growthOf(amount: number, [foldStart, tubeClosed, brainStart, brainFull]: Stages) {
  return {
    fold: smooth(foldStart, tubeClosed, amount),
    brain: smooth(brainStart, brainFull, amount),
    dense: clamp01((amount - brainFull) / (2 * brainFull)),
  }
}

/** Name of the current stage and what comes next. */
export function stageOf(amount: number, [foldStart, tubeClosed, brainStart, brainFull]: Stages) {
  const left = (at: number) => Math.max(1, Math.ceil(at - amount))
  if (amount < foldStart) return { name: 'Neural plate', next: { name: 'start folding', left: left(foldStart) } }
  if (amount < tubeClosed) return { name: 'Neural folds rising', next: { name: 'close into a tube', left: left(tubeClosed) } }
  if (amount < brainStart) return { name: 'Neural tube', next: { name: 'start growing a brain', left: left(brainStart) } }
  if (amount < brainFull) return { name: 'Brain and spinal cord forming', next: { name: 'a fully grown brain', left: left(brainFull) } }
  if (amount < brainFull * 3) return { name: 'Brain and spinal cord', next: { name: 'its densest', left: left(brainFull * 3) } }
  return { name: 'Brain and spinal cord (densest)' }
}

// ---- Neurons -------------------------------------------------------------------------------

export interface Neuron {
  topicId: string
  topicName: string
  subjectId: string
  color: string
  /** 0..1: recent score, faded when the topic hasn't been practised for a while. */
  strength: number
  /** 0..1: how often it's been reviewed (starts small). */
  size: number
  /** Where it sits on the sheet: u 0 (head) .. 1 (tail), v -1 .. 1 across, depth 0 (core) .. 1 (surface). */
  u: number
  v: number
  depth: number
}

export interface BrainData {
  /** How much you've practised, in the chosen measure (drives growth). */
  amount: number
  stages: Stages
  measure: GrowthMeasure
  neurons: Neuron[]
  /** Pairs of neuron indexes to join, closest first; more of them show as it matures. */
  links: [number, number][]
  subjects: Pick<Subject, 'id' | 'name' | 'color'>[]
  /** The practised topics, for the "Show" choice. */
  topics: Pick<Subcategory, 'id' | 'name' | 'subjectId'>[]
}

/**
 * Strength of one topic: an age-weighted share of marks scored (older attempts fade with the
 * half-life from Settings), then faded the longer it's been since you last practised it.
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

/** Reviews at which a neuron reaches its full size. */
const FULL_SIZE_REVIEWS = 25

export function buildBrain(
  attempts: Attempt[],
  subjects: Subject[],
  subcategories: Subcategory[],
  halfLifeDays: number,
  growth: GrowthSettings,
  now = Date.now(),
): BrainData {
  const byTopic = new Map<string, Attempt[]>()
  let marks = 0
  let seconds = 0
  for (const a of attempts) {
    marks += a.marksAvailable
    seconds += a.secondsTaken
    for (const id of a.subcategoryIds) {
      const list = byTopic.get(id)
      if (list) list.push(a)
      else byTopic.set(id, [a])
    }
  }
  const amount = growth.measure === 'marks' ? marks : growth.measure === 'questions' ? attempts.length : Math.round(seconds / 60)

  const subjectOf = new Map(subjects.map((s) => [s.id, s]))
  // Practised topics, in the order they were first practised.
  const practised = subcategories
    .filter((c) => byTopic.has(c.id) && subjectOf.has(c.subjectId))
    .map((c) => {
      const own = byTopic.get(c.id)!
      return { topic: c, own, first: own.reduce((m, a) => Math.min(m, a.at), Infinity) }
    })
    .sort((x, y) => x.first - y.first || x.topic.id.localeCompare(y.topic.id))
  // Room for every topic you have, so a neuron's place never changes as new ones appear.
  const slots = Math.max(practised.length, subcategories.length, 1)

  const neurons: Neuron[] = practised.map(({ topic, own }, k) => {
    // Back of the brain first, filling towards the front; spread round the sides and through the depth.
    const a = PI * (0.96 - 0.92 * ((k + 0.5) / slots) + 0.04 * (hash01(topic.id, 1) - 0.5))
    const b = (hash01(topic.id, 2) * 2 - 1) * 0.72 * PI
    return {
      topicId: topic.id,
      topicName: topic.name,
      subjectId: topic.subjectId,
      color: subjectOf.get(topic.subjectId)!.color,
      strength: topicStrength(own, halfLifeDays, now),
      size: clamp01(Math.log1p(own.length) / Math.log1p(FULL_SIZE_REVIEWS)),
      ...fromCerebrum(a, b),
      depth: 0.45 + 0.55 * Math.sqrt(hash01(topic.id, 3)),
    }
  })

  // Links: each neuron to its 4 nearest (any subject), the closest pairs first.
  const where = neurons.map((n) => cerebrumSpot(n.u, n.v, n.depth))
  const pairs: { i: number; k: number; d: number }[] = []
  const seen = new Set<string>()
  where.forEach((p, i) => {
    const near: { k: number; d: number }[] = []
    where.forEach((q, k) => {
      if (k !== i) near.push({ k, d: (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 })
    })
    near.sort((x, y) => x.d - y.d)
    for (const { k, d } of near.slice(0, 4)) {
      const key = i < k ? `${i}-${k}` : `${k}-${i}`
      if (seen.has(key)) continue
      seen.add(key)
      pairs.push({ i, k, d })
    }
  })
  pairs.sort((x, y) => x.d - y.d)

  const usedSubjects = new Set(neurons.map((n) => n.subjectId))
  return {
    amount,
    stages: stagesFor(growth),
    measure: growth.measure,
    neurons,
    links: pairs.map(({ i, k }) => [i, k]),
    subjects: subjects.filter((s) => usedSubjects.has(s.id)).map(({ id, name, color }) => ({ id, name, color })),
    topics: practised.map(({ topic }) => ({ id: topic.id, name: topic.name, subjectId: topic.subjectId })),
  }
}

// ---- Shape: the developing sheet / tube ----------------------------------------------------

/** Length of the sheet (world units). */
export const LENGTH = 10

const CEREBRUM_END = 0.3
const CEREBELLUM_END = 0.38
const STEM_END = 0.46

/** Where on the cerebrum (a = front 0 → back π over the top, b = round the side) a point of the sheet (u, v) ends up, and back. */
const toCerebrum = (u: number, v: number) => ({ a: PI * (0.02 + 0.96 * (u / CEREBRUM_END)), b: v * 0.75 * PI })
const fromCerebrum = (a: number, b: number) => ({ u: ((a / PI - 0.02) / 0.96) * CEREBRUM_END, v: b / (0.75 * PI) })

/** Half-width of the flat sheet: broad at the head end, narrow at the tail, rounded, a little uneven. */
function halfWidth(u: number, side: number) {
  const ends = Math.sqrt(clamp01(u / 0.04)) * Math.sqrt(clamp01((1 - u) / 0.04))
  const uneven = 1 + 0.07 * Math.sin(u * 17 + (side > 0 ? 0.4 : 2.3)) + 0.04 * Math.sin(u * 41 + side)
  return 1.5 * (1 + 0.7 * (1 - u) ** 3) * ends * uneven
}

/** The swellings of the forming brain (fore-, mid- and hindbrain), deliberately uneven. */
function vesicles(u: number) {
  const bump = (at: number, size: number, width: number) => size * Math.exp(-(((u - at) / width) ** 2))
  return bump(0.09, 2.7, 0.08) + bump(0.21, 1.4, 0.05) + bump(0.31, 1.8, 0.05)
}

/**
 * Point of the sheet while it's a plate, folding or a tube. `depth` 1 = the outer surface, lower =
 * further inside (the plate is a thick sheet; the tube is filled). The middle closes first, then the
 * closing zips unevenly towards both ends, as in a real embryo.
 */
function tubePoint(u: number, v: number, depth: number, fold: number, swell: number): [number, number, number] {
  const w = halfWidth(u, v)
  const zip = 0.35 * Math.abs(u - 0.45) / 0.55 - 0.06 * Math.sin(u * 23 + 1.1)
  const local = clamp01(fold * 1.35 - zip)
  const s = v * w
  let lat: number
  let dor: number
  if (local < 0.001) {
    lat = s
    dor = 0
  } else {
    // Bend the strip into an arc of the same width; fully folded it's a closed circle.
    const r = w / (local * PI)
    const phi = s / r
    lat = r * Math.sin(phi)
    dor = r * (1 - Math.cos(phi)) - local * (w / PI)
  }
  // Inside points: below a flat plate, towards the middle of a closed tube.
  const inward = 1 - depth
  lat *= 1 - inward * local
  dor = dor * (1 - inward * local) - inward * (1 - local) * 0.35
  // Not perfectly straight or round: a gentle wander along its length.
  lat += fold * 0.18 * Math.sin(u * 9 + 0.7)
  dor += fold * 0.12 * Math.sin(u * 6.5 + 2)
  const k = 1 + swell * vesicles(u)
  return [lat * k, (u - 0.5) * LENGTH, dor * k]
}

// ---- Shape: the finished brain -------------------------------------------------------------

const CEREBRUM = { centre: [0, -3.6, 0], size: [2.35, 2.4, 3.05] } // lateral, y, dorsal half-sizes
const CEREBELLUM = { centre: [0, -1.55, 1.75], size: [1.55, 0.72, 1.15] }

/** Folds of the cortex: two crossing waves that make winding ridges and grooves. */
const gyri = (a: number, b: number) =>
  0.045 * Math.sin(9 * a + 2.6 * Math.sin(4 * b)) + 0.035 * Math.sin(11 * b + 3 * Math.sin(3 * a))

/** A point of the cerebrum (a, b) at a depth (1 = surface). */
function cerebrumPoint(a: number, b: number, depth: number): [number, number, number] {
  let r = 1 + gyri(a, b) * depth
  if (depth > 0.85) {
    r *= 1 - 0.12 * Math.exp(-((b / 0.09) ** 2)) // the deep groove between the two halves
    if (a > 0.18 * PI && a < 0.68 * PI) r *= 1 - 0.07 * Math.exp(-(((Math.abs(b) - 0.5 * PI) / 0.07) ** 2)) // the side fissure
  }
  r *= depth
  const lat = Math.sin(a) * Math.sin(b) * CEREBRUM.size[0] * r + Math.sign(b) * 0.1 * depth
  const y = -Math.sin(a) * Math.cos(b) * CEREBRUM.size[1] * r
  const dor = -Math.cos(a) * CEREBRUM.size[2] * r
  // The underside is flatter than the top.
  const under = y > 0 ? 0.7 : 1
  return [CEREBRUM.centre[0] + lat, CEREBRUM.centre[1] + y * under, CEREBRUM.centre[2] + dor]
}

function cerebrumSpot(u: number, v: number, depth: number) {
  const { a, b } = toCerebrum(Math.min(u, CEREBRUM_END - 1e-6), v)
  return cerebrumPoint(a, b, depth)
}

/** Final position of a point of the sheet: cerebrum, cerebellum, brainstem or spinal cord. */
function brainPoint(u: number, v: number, depth: number): [number, number, number] {
  if (u < CEREBRUM_END) return cerebrumSpot(u, v, depth)
  if (u < CEREBELLUM_END) {
    // The back half of a squashed ball, with fine parallel folds.
    const a = ((u - CEREBRUM_END) / (CEREBELLUM_END - CEREBRUM_END)) * PI
    const b = v * 0.5 * PI
    const r = (1 + 0.05 * Math.sin(a * 22) * depth) * depth
    return [
      CEREBELLUM.centre[0] + Math.sin(a) * Math.sin(b) * CEREBELLUM.size[0] * r * 1.6,
      CEREBELLUM.centre[1] - Math.cos(a) * CEREBELLUM.size[1] * r,
      CEREBELLUM.centre[2] + Math.sin(a) * Math.cos(b) * CEREBELLUM.size[2] * r - 0.35,
    ]
  }
  // Brainstem then spinal cord: a tube that thins as it goes down.
  const t = (u - CEREBELLUM_END) / (1 - CEREBELLUM_END)
  const stem = (u - CEREBELLUM_END) / (STEM_END - CEREBELLUM_END)
  const y = u < STEM_END ? lerp(-2.6, -0.6, stem) : lerp(-0.6, 1.2, (u - STEM_END) / (1 - STEM_END))
  const radius = (u < STEM_END ? 0.62 - 0.12 * stem + 0.12 * Math.exp(-(((stem - 0.35) / 0.2) ** 2)) : lerp(0.42, 0.2, t)) * depth
  const axis = u < STEM_END ? lerp(0.35, 0.75, stem) : 0.75 + 0.15 * Math.sin(t * 2)
  const phi = v * PI
  return [radius * Math.sin(phi), y, axis + radius * Math.cos(phi)]
}

/** How far it has grown (from growthOf). */
export interface Shape {
  fold: number
  brain: number
}

/** 3D position of a point of the sheet (u along, v across, depth 1 = surface) at a given growth. */
export function shapePoint(u: number, v: number, depth: number, { fold, brain }: Shape): [number, number, number] {
  const tube = tubePoint(u, v, depth, fold, Math.min(1, brain * 2.5))
  if (brain <= 0) return tube
  const final = brainPoint(u, v, depth)
  // Ease in, so it swells as a tube first, then the brain takes its shape.
  const t = brain * brain * (3 - 2 * brain)
  return [lerp(tube[0], final[0], t), lerp(tube[1], final[1], t), lerp(tube[2], final[2], t)]
}
