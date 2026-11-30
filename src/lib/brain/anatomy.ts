import type { AreaId } from "./types"

/**
 * A stylised brain built from a few deformed ellipsoids. Shared by the layout
 * (where nodes go) and the scene (the particle shell and glass outline), so
 * nodes always sit inside the lobe that's drawn for their area.
 */

export type Vec3 = [number, number, number]

type Body = {
  center: Vec3
  radii: Vec3
  /** Hemispheres are flat on the inner side: +1 right, -1 left, 0 none. */
  medial: -1 | 0 | 1
  folds: "gyri" | "folia"
  /** Squashes the underside (brains are flatter below). */
  flattenBelow: number
}

export type RegionId =
  | "frontal-L"
  | "frontal-R"
  | "parietal-L"
  | "parietal-R"
  | "temporal-L"
  | "temporal-R"
  | "occipital-L"
  | "occipital-R"
  | "cerebellum"

export type Region = {
  id: RegionId
  label: string
  body: Body
  dir: Vec3
  hubDepth: number
}

const normalize = (v: Vec3): Vec3 => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / len, v[1] / len, v[2] / len]
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

const hemisphere = (side: 1 | -1): Body => ({
  center: [side * 31, 4, 0],
  radii: [33, 38, 56],
  medial: side,
  folds: "gyri",
  flattenBelow: 0.72,
})
const temporalLobe = (side: 1 | -1): Body => ({
  center: [side * 35, -13, 10],
  radii: [21, 15, 30],
  medial: 0,
  folds: "gyri",
  flattenBelow: 1,
})
const CEREBELLUM: Body = {
  center: [0, -25, -40],
  radii: [34, 14, 20],
  medial: 0,
  folds: "folia",
  flattenBelow: 1,
}

const HEMI = { L: hemisphere(-1), R: hemisphere(1) }
const TEMPORAL = { L: temporalLobe(-1), R: temporalLobe(1) }

/** The thalamus, roughly: where the "Kaizen" core sits. */
export const CORE_POSITION: Vec3 = [0, -8, -4]
export const BRAIN_TARGET: Vec3 = [0, -6, 0]

const lobe = (
  id: RegionId,
  label: string,
  body: Body,
  dir: Vec3,
  hubDepth = 0.7
): Region => ({
  id,
  label,
  body,
  dir: normalize(dir),
  hubDepth,
})

export const REGIONS: Record<RegionId, Region> = {
  "frontal-L": lobe(
    "frontal-L",
    "Left frontal lobe",
    HEMI.L,
    [-0.35, 0.35, 0.87]
  ),
  "frontal-R": lobe(
    "frontal-R",
    "Right frontal lobe",
    HEMI.R,
    [0.35, 0.35, 0.87]
  ),
  "parietal-L": lobe(
    "parietal-L",
    "Left parietal lobe",
    HEMI.L,
    [-0.45, 0.88, -0.2]
  ),
  "parietal-R": lobe(
    "parietal-R",
    "Right parietal lobe",
    HEMI.R,
    [0.45, 0.88, -0.2]
  ),
  "occipital-L": lobe(
    "occipital-L",
    "Left occipital lobe",
    HEMI.L,
    [-0.35, 0.25, -0.9]
  ),
  "occipital-R": lobe(
    "occipital-R",
    "Right occipital lobe",
    HEMI.R,
    [0.35, 0.25, -0.9]
  ),
  "temporal-L": lobe(
    "temporal-L",
    "Left temporal lobe",
    TEMPORAL.L,
    [-0.9, -0.35, 0.25],
    0.6
  ),
  "temporal-R": lobe(
    "temporal-R",
    "Right temporal lobe",
    TEMPORAL.R,
    [0.9, -0.35, 0.25],
    0.6
  ),
  cerebellum: lobe("cerebellum", "Cerebellum", CEREBELLUM, [0, -0.1, -1], 0.5),
}

/**
 * Which lobe each area lives in. Loosely inspired by what each lobe does:
 * planning up front, memory and language at the temples, and so on.
 */
export const AREA_REGION: Record<AreaId, RegionId> = {
  tasks: "frontal-L",
  projects: "frontal-R",
  habits: "parietal-L",
  finance: "parietal-R",
  notes: "temporal-L",
  journal: "temporal-R",
  learning: "occipital-L",
  calendar: "occipital-R",
  pages: "cerebellum",
}

export const REGION_AREA = Object.fromEntries(
  Object.entries(AREA_REGION).map(([area, region]) => [region, area])
) as Record<RegionId, AreaId>

/** Surface relief in -1..1: ridges (gyri / folia) are positive, grooves negative. */
function relief(body: Body, p: Vec3): number {
  if (body.folds === "folia")
    return Math.sin(1.05 * p[1] + 0.35 * Math.sin(0.12 * p[0]))
  return (
    Math.sin(
      0.21 * p[2] + 1.6 * Math.sin(0.11 * p[1]) + 0.8 * Math.sin(0.07 * p[0])
    ) * Math.cos(0.19 * p[1] + 1.3 * Math.sin(0.09 * p[2]))
  )
}

const FOLD_DEPTH = { gyri: 0.075, folia: 0.06 }

/** Particles in the deepest grooves are skipped so the folds read as gaps. */
const GROOVE = { gyri: -0.55, folia: -0.45 }

/**
 * A point on the body's surface (depth = 1) or inside it (depth < 1) in the
 * direction `d` (a unit vector from the body's centre).
 */
export function bodyPoint(
  body: Body,
  d: Vec3,
  depth = 1,
  withFolds = true
): Vec3 {
  const [cx, cy, cz] = body.center
  const [rx, ry, rz] = body.radii
  let x = d[0] * rx * depth
  let y = d[1] * ry * depth * (d[1] < 0 ? body.flattenBelow : 1)
  let z = d[2] * rz * depth
  if (withFolds) {
    const k =
      1 +
      relief(body, [cx + x, cy + y, cz + z]) * FOLD_DEPTH[body.folds] * depth
    x *= k
    y *= k
    z *= k
  }
  let px = cx + x
  if (body.medial && body.medial * px < 1.6) px = body.medial * 1.6
  return [px, cy + y, cz + z]
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** `count` directions spread over a cap of half-angle `alpha` around `center`. */
export function capDirections(
  center: Vec3,
  count: number,
  alpha: number
): Vec3[] {
  if (count <= 0) return []
  if (count === 1) return [center]
  const up: Vec3 = Math.abs(center[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  const t1 = normalize(cross(up, center))
  const t2 = cross(center, t1)
  return Array.from({ length: count }, (_, i) => {
    const r = alpha * Math.sqrt((i + 0.5) / count)
    const theta = i * GOLDEN_ANGLE
    const s = Math.sin(r)
    return normalize([
      center[0] * Math.cos(r) +
        (t1[0] * Math.cos(theta) + t2[0] * Math.sin(theta)) * s,
      center[1] * Math.cos(r) +
        (t1[1] * Math.cos(theta) + t2[1] * Math.sin(theta)) * s,
      center[2] * Math.cos(r) +
        (t1[2] * Math.cos(theta) + t2[2] * Math.sin(theta)) * s,
    ])
  })
}

function insideBody(body: Body, p: Vec3, margin = 0.97): boolean {
  const [cx, cy, cz] = body.center
  const [rx, ry, rz] = body.radii
  const dy = p[1] - cy
  const ey = ry * (dy < 0 ? body.flattenBelow : 1)
  const v = ((p[0] - cx) / rx) ** 2 + (dy / ey) ** 2 + ((p[2] - cz) / rz) ** 2
  return v < margin * margin
}

/** Evenly spread unit vectors over the whole sphere. */
function sphereDirections(count: number): Vec3[] {
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - ((i + 0.5) / count) * 2
    const r = Math.sqrt(1 - y * y)
    const t = GOLDEN_ANGLE * i
    return [Math.cos(t) * r, y, Math.sin(t) * r] as Vec3
  })
}

/** Outward normal of a body's ellipsoid in direction `d`. */
function bodyNormal(body: Body, d: Vec3): Vec3 {
  return normalize([
    d[0] / body.radii[0],
    d[1] / body.radii[1],
    d[2] / body.radii[2],
  ])
}

export type BrainPoints = {
  positions: Float32Array
  /** Outward surface normal per point, used to fade camera-facing points. */
  normals: Float32Array
  /** Lobe each point belongs to (null for the brainstem). */
  regions: (RegionId | null)[]
  /** Surface relief in -1..1: ridges catch a little more light. */
  relief: Float32Array
}

/** Particles over the brain's surface. Deterministic, so it never "jumps". */
export function sampleBrainPoints(): BrainPoints {
  const positions: number[] = []
  const normals: number[] = []
  const regions: (RegionId | null)[] = []
  const reliefs: number[] = []

  const add = (p: Vec3, n: Vec3, region: RegionId | null, r: number) => {
    positions.push(p[0], p[1], p[2])
    normals.push(n[0], n[1], n[2])
    regions.push(region)
    reliefs.push(r)
  }

  const sampleBody = (
    body: Body,
    count: number,
    regionFor: (d: Vec3) => RegionId,
    hiddenInside: Body[]
  ) => {
    for (const d of sphereDirections(count)) {
      const p = bodyPoint(body, d)
      const r = relief(body, p)
      if (r < GROOVE[body.folds]) continue
      if (hiddenInside.some((other) => insideBody(other, p, 0.99))) continue
      add(p, bodyNormal(body, d), regionFor(d), r)
    }
  }

  for (const side of ["L", "R"] as const) {
    const lobes = (["frontal", "parietal", "occipital"] as const).map(
      (name) => REGIONS[`${name}-${side}`]
    )
    sampleBody(
      HEMI[side],
      5600,
      (d) =>
        lobes.reduce((best, l) => (dot(d, l.dir) > dot(d, best.dir) ? l : best))
          .id,
      []
    )
    sampleBody(TEMPORAL[side], 1400, () => `temporal-${side}`, [HEMI[side]])
  }
  sampleBody(CEREBELLUM, 2200, () => "cerebellum", [HEMI.L, HEMI.R])

  // Brainstem: a tapering column below the middle.
  const stem = 420
  for (let i = 0; i < stem; i++) {
    const t = i / stem
    const radius = 8 - 2.5 * t
    const angle = i * GOLDEN_ANGLE
    add(
      [
        Math.cos(angle) * radius,
        -16 - 40 * t,
        -10 - 10 * t + Math.sin(angle) * radius,
      ],
      [Math.cos(angle), 0, Math.sin(angle)],
      null,
      Math.sin(angle * 3)
    )
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    regions,
    relief: new Float32Array(reliefs),
  }
}
