import type { Attempt, Subcategory, Subject } from '../db'
import { bySpecOrder } from './specPresets'
import { byName } from './format'

/**
 * The Home "nervous system": grows like an embryo's (flat neural plate → folds → neural tube →
 * brain + spinal cord) as total marks attempted build up, and never shrinks back. Each practised
 * topic is a neuron whose brightness shows how strong that topic is right now. Each subject owns a
 * patch of the brain's surface (any number of subjects); patches are bigger the more it's practised.
 *
 * World coordinates: [lateral (left/right), y (down the body; the head is negative), dorsal (towards
 * the back)]. The plate is seen from the back; the finished brain from the side (face to the left).
 */

/** Marks attempted at which each stage starts / finishes (about 3 months of steady revision to a full brain). */
export const GROWTH = { foldStart: 150, tubeClosed: 600, brainStart: 800, brainFull: 3000 }

const DAY = 86_400_000
const PI = Math.PI

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** How folded (0 = flat, 1 = closed tube) and how far the brain has formed (0..1) for a total of marks attempted. */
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

// ---- Patches: one per subject ------------------------------------------------------------

/**
 * The cerebrum's surface is described by two angles: `a` runs front (0) over the top to the back (π),
 * `b` runs round the side (0 = top of the midline, ±0.74π = underneath the side; + = left hemisphere).
 * Each subject owns a patch (the same on both halves of the brain), centred on its `site`.
 */
export interface Patch {
  a: number
  b: number
  /** Bigger = a bigger patch (more practised). */
  weight: number
  /** How much this part of the brain swells (about 0.9 = unpractised .. 1.18 = the most practised). */
  swell: number
}

const A_RANGE = [0.06 * PI, 0.95 * PI]
const B_MAX = 0.72 * PI
const B_SQUASH = 0.85
/** Typical distance between patch centres for n patches (in surface angles). */
const spacing = (n: number) => Math.sqrt(((A_RANGE[1] - A_RANGE[0]) * B_MAX * B_SQUASH) / Math.max(1, n))

/** n patch centres spread evenly over one half of the cerebrum, the first at the front. */
function patchSites(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    a: lerp(A_RANGE[0] + 0.08, A_RANGE[1] - 0.08, (i + 0.5) / n),
    b: lerp(0.08, B_MAX - 0.06, n === 1 ? 0.35 : (i * 0.6180339887 + 0.15) % 1),
  }))
}

const distance = (a: number, b: number, p: Pick<Patch, 'a' | 'b'>) => Math.hypot(a - p.a, (Math.abs(b) - p.b) * B_SQUASH)

/** Which patch (index) a point of the cerebrum belongs to: the nearest centre, allowing for patch size. */
export function patchAt(a: number, b: number, patches: Patch[]) {
  let best = -1
  let bestScore = Infinity
  patches.forEach((p, i) => {
    const score = distance(a, b, p) / p.weight
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  })
  return best
}

/** How much the surface swells at a point: each patch's swell, blended smoothly across borders. */
function swellAt(a: number, b: number, patches: Patch[]) {
  if (!patches.length) return 1
  const reach = 0.6 * spacing(patches.length)
  let total = 0
  let weights = 0
  for (const p of patches) {
    const w = Math.exp(-((distance(a, b, p) / (reach * p.weight)) ** 2)) + 1e-9
    total += w * p.swell
    weights += w
  }
  return total / weights
}

const CEREBRUM_END = 0.3
const CEREBELLUM_END = 0.38
const STEM_END = 0.46

/** Where on the cerebrum (a, b) a point of the sheet (u, v) ends up, and back. */
const toCerebrum = (u: number, v: number) => ({ a: PI * (0.02 + 0.96 * (u / CEREBRUM_END)), b: v * 0.75 * PI })
const fromCerebrum = (a: number, b: number) => ({ u: ((a / PI - 0.02) / 0.96) * CEREBRUM_END, v: b / (0.75 * PI) })

// ---- Neurons -------------------------------------------------------------------------------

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
  /** Every subject, most practised first; subject i owns patches[i]. */
  subjects: (Pick<Subject, 'id' | 'name' | 'color'> & { marks: number })[]
  patches: Patch[]
  /** How big the fore-, mid- and hindbrain swellings grow while the brain forms. */
  vesicles: [number, number, number]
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

const clampA = (a: number) => Math.min(0.97 * PI, Math.max(0.03 * PI, a))
const clampB = (b: number) => Math.min(0.74 * PI, Math.max(0.03, b))

/** Works out every subject's patch and every practised topic's neuron (inside its subject's patch), with links. */
export function buildBrain(
  attempts: Attempt[],
  subjects: Subject[],
  subcategories: Subcategory[],
  halfLifeDays: number,
  now = Date.now(),
): BrainData {
  const byTopic = new Map<string, Attempt[]>()
  const bySubject = new Map<string, number>()
  let marks = 0
  for (const a of attempts) {
    marks += a.marksAvailable
    bySubject.set(a.subjectId, (bySubject.get(a.subjectId) ?? 0) + a.marksAvailable)
    for (const id of a.subcategoryIds) {
      const list = byTopic.get(id)
      if (list) list.push(a)
      else byTopic.set(id, [a])
    }
  }

  // The most practised subject gets the patch at the front, and so on towards the back.
  const ranked = [...subjects].sort(byName).sort((x, y) => (bySubject.get(y.id) ?? 0) - (bySubject.get(x.id) ?? 0))
  const withMarks = ranked.map((s) => ({ id: s.id, name: s.name, color: s.color, marks: bySubject.get(s.id) ?? 0 }))
  const most = Math.max(1, ...withMarks.map((s) => s.marks))
  const patches: Patch[] = patchSites(withMarks.length).map((site, i) => {
    const share = Math.sqrt(withMarks[i].marks / most)
    return { ...site, weight: 0.75 + 0.6 * share, swell: 0.9 + 0.28 * share }
  })
  const meanSwell = (from: number, to: number) => {
    const list = patches.filter((p) => p.a >= from * PI && p.a < to * PI)
    return list.length ? list.reduce((t, p) => t + p.swell, 0) / list.length : 1
  }
  const vesicles: [number, number, number] = [meanSwell(0, 0.45), meanSwell(0.45, 0.72), meanSwell(0.72, 1)]
  const meanWeight = patches.reduce((t, p) => t + p.weight, 0) / Math.max(1, patches.length)

  const neurons: Neuron[] = []
  const links: [number, number][] = []
  const spots: { a: number; b: number }[] = []
  withMarks.forEach((subject, s) => {
    const patch = patches[s]
    const radius = 0.42 * spacing(patches.length) * (patch.weight / meanWeight)
    // Every topic of the subject keeps a fixed slot (spec order), so neurons don't jump about as new ones appear.
    const topics = subcategories.filter((c) => c.subjectId === subject.id).sort(bySpecOrder)
    const first = neurons.length
    topics.forEach((topic, j) => {
      const own = byTopic.get(topic.id)
      if (!own) return // never practised: not grown yet
      // A sunflower spiral round the patch centre, alternating between the two halves of the brain;
      // pulled in towards the centre if it would land in a neighbour's patch.
      const side = j % 2 ? -1 : 1
      const angle = j * 2.39996
      let reach = radius * Math.sqrt((j + 0.5) / topics.length)
      let a = patch.a
      let b = side * patch.b
      for (let tries = 0; tries < 6; tries++) {
        a = clampA(patch.a + reach * Math.cos(angle))
        b = side * clampB(patch.b + (reach * Math.sin(angle)) / B_SQUASH)
        if (patchAt(a, b, patches) === s) break
        reach *= 0.6
      }
      spots.push({ a, b })
      neurons.push({
        topicId: topic.id,
        topicName: topic.name,
        subjectId: subject.id,
        color: subject.color,
        strength: topicStrength(own, halfLifeDays, now),
        ...fromCerebrum(a, b),
      })
    })
    // Join each neuron to its two nearest neighbours in the same subject (and hemisphere).
    const seen = new Set<string>()
    for (let i = first; i < neurons.length; i++) {
      const near = []
      for (let k = first; k < neurons.length; k++) {
        if (k === i || Math.sign(spots[k].b) !== Math.sign(spots[i].b)) continue
        near.push({ k, d: (spots[k].a - spots[i].a) ** 2 + (spots[k].b - spots[i].b) ** 2 })
      }
      near.sort((x, y) => x.d - y.d)
      for (const { k } of near.slice(0, 2)) {
        const key = i < k ? `${i}-${k}` : `${k}-${i}`
        if (seen.has(key)) continue
        seen.add(key)
        links.push([i, k])
      }
    }
  })
  return { marks, neurons, links, subjects: withMarks, patches, vesicles }
}

// ---- Shape: the developing sheet / tube ----------------------------------------------------

/** Length of the sheet (world units). */
export const LENGTH = 10

/** Half-width of the flat sheet: broad at the head end, narrow at the tail, rounded, a little uneven. */
function halfWidth(u: number, side: number) {
  const ends = Math.sqrt(clamp01(u / 0.04)) * Math.sqrt(clamp01((1 - u) / 0.04))
  const uneven = 1 + 0.07 * Math.sin(u * 17 + (side > 0 ? 0.4 : 2.3)) + 0.04 * Math.sin(u * 41 + side)
  return 1.5 * (1 + 0.7 * (1 - u) ** 3) * ends * uneven
}

/** The swellings of the forming brain (fore-, mid- and hindbrain), sized by the patches they become. */
function vesicles(u: number, [fore, mid, hind]: [number, number, number]) {
  const bump = (at: number, size: number, width: number) => size * Math.exp(-(((u - at) / width) ** 2))
  return bump(0.09, 2.6 * fore, 0.08) + bump(0.21, 1.5 * mid, 0.05) + bump(0.31, 1.7 * hind, 0.05)
}

/**
 * Point of the sheet while it's a plate, folding or a tube (before the brain takes its final shape).
 * The middle closes first, then the closing zips unevenly towards both ends, as in a real embryo.
 */
function tubePoint(u: number, v: number, fold: number, swell: number, sizes: [number, number, number]): [number, number, number] {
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
  // Not perfectly straight or round: a gentle wander along its length.
  lat += fold * 0.18 * Math.sin(u * 9 + 0.7)
  dor += fold * 0.12 * Math.sin(u * 6.5 + 2)
  const k = 1 + swell * vesicles(u, sizes)
  return [lat * k, (u - 0.5) * LENGTH, dor * k]
}

// ---- Shape: the finished brain -------------------------------------------------------------

const CEREBRUM = { centre: [0, -3.4, 0], size: [2.35, 2.05, 3.05] } // lateral, y, dorsal half-sizes
const CEREBELLUM = { centre: [0, -1.55, 1.75], size: [1.55, 0.72, 1.15] }

/** Folds of the cortex: two crossing waves that make winding ridges and grooves. */
const gyri = (a: number, b: number) =>
  0.045 * Math.sin(9 * a + 2.6 * Math.sin(4 * b)) + 0.035 * Math.sin(11 * b + 3 * Math.sin(3 * a))

/** Final position of a point of the sheet: cerebrum, cerebellum, brainstem or spinal cord. */
function brainPoint(u: number, v: number, patches: Patch[]): [number, number, number] {
  if (u < CEREBRUM_END) {
    const { a, b } = toCerebrum(u, v)
    let r = (1 + gyri(a, b)) * swellAt(a, b, patches)
    r *= 1 - 0.12 * Math.exp(-((b / 0.09) ** 2)) // the deep groove between the two halves
    if (a > 0.18 * PI && a < 0.68 * PI) r *= 1 - 0.07 * Math.exp(-(((Math.abs(b) - 0.5 * PI) / 0.07) ** 2)) // the side fissure
    const lat = Math.sin(a) * Math.sin(b) * CEREBRUM.size[0] * r + Math.sign(b) * 0.1
    const y = -Math.sin(a) * Math.cos(b) * CEREBRUM.size[1] * r
    const dor = -Math.cos(a) * CEREBRUM.size[2] * r
    // The underside is flatter than the top, and the temporal lobe hangs a little lower at the front.
    const under = y > 0 ? 0.55 : 1
    return [CEREBRUM.centre[0] + lat, CEREBRUM.centre[1] + y * under, CEREBRUM.centre[2] + dor]
  }
  if (u < CEREBELLUM_END) {
    // The back half of a squashed ball, with fine parallel folds.
    const a = ((u - CEREBRUM_END) / (CEREBELLUM_END - CEREBRUM_END)) * PI
    const b = v * 0.5 * PI
    const r = 1 + 0.05 * Math.sin(a * 22)
    return [
      CEREBELLUM.centre[0] + Math.sin(a) * Math.sin(b) * CEREBELLUM.size[0] * r * 1.6,
      CEREBELLUM.centre[1] - Math.cos(a) * CEREBELLUM.size[1] * r,
      CEREBELLUM.centre[2] + Math.sin(a) * Math.cos(b) * CEREBELLUM.size[2] * r - 0.35,
    ]
  }
  // Brainstem then spinal cord: a tube that thins as it goes down.
  const t = (u - CEREBELLUM_END) / (1 - CEREBELLUM_END)
  const stem = (u - CEREBELLUM_END) / (STEM_END - CEREBELLUM_END)
  const y = u < STEM_END ? lerp(-2.6, -0.2, stem) : lerp(-0.2, 3.2, (u - STEM_END) / (1 - STEM_END))
  const radius = u < STEM_END ? 0.62 - 0.12 * stem + 0.12 * Math.exp(-(((stem - 0.35) / 0.2) ** 2)) : lerp(0.42, 0.2, t)
  const axis = u < STEM_END ? lerp(0.35, 0.75, stem) : 0.75 + 0.15 * Math.sin(t * 2)
  const phi = v * PI
  return [radius * Math.sin(phi), y, axis + radius * Math.cos(phi)]
}

/** Where everything goes for a given growth. */
export interface Shape {
  fold: number
  brain: number
  patches: Patch[]
  vesicles: [number, number, number]
}

/** 3D position of a point of the sheet (u along, v across) at a given growth. */
export function shapePoint(u: number, v: number, shape: Shape): [number, number, number] {
  const { fold, brain, patches } = shape
  const tube = tubePoint(u, v, fold, Math.min(1, brain * 2.5), shape.vesicles)
  if (brain <= 0) return tube
  const final = brainPoint(u, v, patches)
  // Ease in, so it swells as a tube first, then the brain takes its shape.
  const t = brain * brain * (3 - 2 * brain)
  return [lerp(tube[0], final[0], t), lerp(tube[1], final[1], t), lerp(tube[2], final[2], t)]
}

/** Which subject's patch (index), if any, a point of the sheet ends up in. */
export function sheetPatch(u: number, v: number, patches: Patch[]) {
  if (u >= CEREBRUM_END) return -1
  const { a, b } = toCerebrum(u, v)
  return patchAt(a, b, patches)
}
