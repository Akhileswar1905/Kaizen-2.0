import { useEffect, useMemo, useRef } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  NormalBlending,
  PerspectiveCamera,
  ShaderMaterial,
  Vector3,
} from "three"
import { AREAS } from "@/lib/brain/graph"
import { BRAIN_TARGET } from "@/lib/brain/anatomy"
import type { AreaId } from "@/lib/brain/types"

/*
 * The "brain world" extras: a far starfield, faint nebula clouds, slow motes
 * drifting around the brain, and an idle orbit. Only the full-screen world
 * uses these; the dialog view stays as it was.
 */

/** Shared clock for the world's shaders. Only this uniform changes per frame. */
const worldTime = { value: 0 }

/** Small deterministic random, so the sky looks the same every visit. */
function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Sits in the background, so everything else draws over it. */
const SKY_ORDER = { nebula: -3, stars: -2, motes: 1 }
/** The sky travels with the camera, so it always reads as infinitely far. */
const SKY_RADIUS = 1000

/* ------------------------------------------------------------------------ */
/* Stars                                                                     */

const starVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aSpeed;
  uniform float uTime;
  uniform float uPixel;
  varying vec3 vColor;
  varying float vTwinkle;
  varying float vSoft;
  void main() {
    vColor = aColor;
    float s = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);
    vTwinkle = 0.4 + 0.6 * s * s;
    // Big stars get a soft glow; small ones stay crisp pin-pricks.
    vSoft = clamp((aSize - 2.5) / 3.0, 0.0, 1.0);
    gl_PointSize = aSize * uPixel;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const starFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vTwinkle;
  varying float vSoft;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float hard = 1.0 - smoothstep(0.45, 1.0, d);
    float soft = pow(max(0.0, 1.0 - d), 2.6) + 0.5 * (1.0 - smoothstep(0.0, 0.22, d));
    float a = mix(hard, soft, vSoft);
    if (a <= 0.01) discard;
    gl_FragColor = vec4(vColor, min(a, 1.0) * vTwinkle * uOpacity);
  }
`

function starGeometry(dark: boolean) {
  const rand = seeded(918273)
  // Fewer on light backgrounds, where dense specks would read as grime.
  const small = dark ? 2400 : 1100
  const bright = 70
  const total = small + bright
  const positions = new Float32Array(total * 3)
  const colors = new Float32Array(total * 3)
  const sizes = new Float32Array(total)
  const phases = new Float32Array(total)
  const speeds = new Float32Array(total)

  const tints = (
    dark
      ? ["#dbe4ff", "#dbe4ff", "#ffffff", "#c7d2fe", "#fff1dc"]
      : ["#6366f1", "#64748b", "#818cf8", "#94a3b8", "#a78bfa"]
  ).map((hex) => new Color(hex))

  // A tilted band, a little like the Milky Way, gives the sky some structure.
  const bandNormal = new Vector3(0.3, 1, 0.45).normalize()
  const u = new Vector3(1, 0, 0).cross(bandNormal).normalize()
  const w = bandNormal.clone().cross(u)
  const dir = new Vector3()

  for (let i = 0; i < total; i++) {
    if (rand() < 0.4) {
      const a = rand() * Math.PI * 2
      const spread = (rand() + rand() + rand() - 1.5) * 0.2
      dir
        .copy(u)
        .multiplyScalar(Math.cos(a))
        .addScaledVector(w, Math.sin(a))
        .addScaledVector(bandNormal, spread)
        .normalize()
    } else {
      const theta = rand() * Math.PI * 2
      const phi = Math.acos(2 * rand() - 1)
      dir.set(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta)
      )
    }
    dir.multiplyScalar(SKY_RADIUS)
    positions.set([dir.x, dir.y, dir.z], i * 3)
    const tint = tints[Math.floor(rand() * tints.length)]
    colors.set([tint.r, tint.g, tint.b], i * 3)
    sizes[i] =
      i >= small ? 3.6 + rand() * 3 : 1.1 + rand() * rand() * (dark ? 1.7 : 1.3)
    phases[i] = rand() * Math.PI * 2
    speeds[i] = 0.5 + rand() * 1.8
  }

  const g = new BufferGeometry()
  g.setAttribute("position", new BufferAttribute(positions, 3))
  g.setAttribute("aColor", new BufferAttribute(colors, 3))
  g.setAttribute("aSize", new BufferAttribute(sizes, 1))
  g.setAttribute("aPhase", new BufferAttribute(phases, 1))
  g.setAttribute("aSpeed", new BufferAttribute(speeds, 1))
  return g
}

function Stars({ dark }: { dark: boolean }) {
  const dpr = useThree((state) => state.viewport.dpr)
  const geometry = useMemo(() => starGeometry(dark), [dark])
  useEffect(() => () => geometry.dispose(), [geometry])

  // Light mode: faint ink specks with normal blending, like a printed star chart.
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: starVertex,
        fragmentShader: starFragment,
        uniforms: {
          uTime: worldTime,
          uPixel: { value: dpr },
          uOpacity: { value: dark ? 0.95 : 0.38 },
        },
        transparent: true,
        depthWrite: false,
        blending: dark ? AdditiveBlending : NormalBlending,
      }),
    [dark, dpr]
  )
  useEffect(() => () => material.dispose(), [material])

  return (
    <points
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={SKY_ORDER.stars}
    />
  )
}

/* ------------------------------------------------------------------------ */
/* Nebulae: a few huge, very faint clouds tinted with area colours.          */

const NEBULAE: {
  dir: [number, number, number]
  scale: number
  area: AreaId
  rotation: number
}[] = [
  // Two sit behind the brain from the opening view, the rest around it.
  { dir: [-0.9, 0.08, -0.55], scale: 980, area: "projects", rotation: 0.4 },
  { dir: [-0.75, -0.45, 0.1], scale: 760, area: "tasks", rotation: 1.9 },
  { dir: [0.2, 0.8, -0.55], scale: 860, area: "journal", rotation: 2.7 },
  { dir: [-0.2, -0.55, 0.8], scale: 900, area: "finance", rotation: 4.1 },
  { dir: [0.85, -0.1, -0.5], scale: 820, area: "calendar", rotation: 5.3 },
]

/** A lumpy soft cloud (white, alpha only); each sprite tints it. */
function cloudTexture() {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (ctx) {
    const rand = seeded(4242)
    // Overlapping blobs, kept inside the canvas so no edge ever shows.
    for (let i = 0; i < 9; i++) {
      const x = size / 2 + (rand() - 0.5) * size * 0.24
      const y = size / 2 + (rand() - 0.5) * size * 0.24
      const r = size * (0.2 + rand() * 0.16)
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, r)
      gradient.addColorStop(0, "rgba(255,255,255,0.3)")
      gradient.addColorStop(0.45, "rgba(255,255,255,0.12)")
      gradient.addColorStop(1, "rgba(255,255,255,0)")
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, size, size)
    }
  }
  return new CanvasTexture(canvas)
}

function Nebulae({ dark }: { dark: boolean }) {
  const texture = useMemo(() => cloudTexture(), [])
  useEffect(() => () => texture.dispose(), [texture])
  const placed = useMemo(
    () =>
      NEBULAE.map((cloud) => ({
        ...cloud,
        position: new Vector3(...cloud.dir)
          .normalize()
          .multiplyScalar(SKY_RADIUS * 0.95)
          .toArray(),
      })),
    []
  )
  return (
    <>
      {placed.map((cloud) => (
        <sprite
          key={cloud.area}
          position={cloud.position}
          scale={[cloud.scale, cloud.scale, 1]}
          renderOrder={SKY_ORDER.nebula}
          frustumCulled={false}
        >
          {/* Additive glow on dark; a faint normal wash on light (no washout). */}
          <spriteMaterial
            map={texture}
            color={AREAS[cloud.area].color}
            rotation={cloud.rotation}
            transparent
            opacity={dark ? 0.14 : 0.12}
            blending={dark ? AdditiveBlending : NormalBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      ))}
    </>
  )
}

/* ------------------------------------------------------------------------ */
/* Motes: slow particles drifting near the brain, animated on the GPU.       */

const moteVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  attribute float aSpeed;
  uniform float uScale;
  uniform float uTime;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    // Each mote rises through its own column, swaying, and fades in and out.
    float life = fract(uTime * aSpeed * 0.012 + aPhase);
    float sway = uTime * 0.25 * aSpeed + aPhase * 6.2832;
    vec3 p = position;
    p.y += (life - 0.5) * 44.0;
    p.x += sin(sway) * 5.0;
    p.z += cos(sway * 0.8) * 5.0;
    vAlpha = sin(life * 3.14159);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = min(aSize * uScale / -mv.z, 40.0);
    gl_Position = projectionMatrix * mv;
  }
`
const moteFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = pow(max(0.0, 1.0 - d), 1.6) * vAlpha;
    if (a <= 0.01) discard;
    gl_FragColor = vec4(vColor, a * uOpacity);
  }
`

const MOTE_AREAS: AreaId[] = ["projects", "tasks", "journal", "habits", "notes"]

function moteGeometry(dark: boolean) {
  const rand = seeded(5150)
  const count = 380
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const phases = new Float32Array(count)
  const speeds = new Float32Array(count)
  const neutral = new Color(dark ? "#c7d2fe" : "#6366f1")
  const c = new Color()
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2
    const phi = Math.acos(2 * rand() - 1)
    const r = 60 + rand() * 115
    positions.set(
      [
        BRAIN_TARGET[0] + r * Math.sin(phi) * Math.cos(theta),
        BRAIN_TARGET[1] + r * Math.cos(phi) * 0.8,
        BRAIN_TARGET[2] + r * Math.sin(phi) * Math.sin(theta),
      ],
      i * 3
    )
    if (rand() < 0.6) c.copy(neutral)
    else {
      c.set(AREAS[MOTE_AREAS[Math.floor(rand() * MOTE_AREAS.length)]].color)
      if (!dark) c.offsetHSL(0, 0.05, -0.15)
    }
    colors.set([c.r, c.g, c.b], i * 3)
    sizes[i] = 0.5 + rand() * 0.9
    phases[i] = rand()
    speeds[i] = 0.6 + rand() * 0.8
  }
  const g = new BufferGeometry()
  g.setAttribute("position", new BufferAttribute(positions, 3))
  g.setAttribute("aColor", new BufferAttribute(colors, 3))
  g.setAttribute("aSize", new BufferAttribute(sizes, 1))
  g.setAttribute("aPhase", new BufferAttribute(phases, 1))
  g.setAttribute("aSpeed", new BufferAttribute(speeds, 1))
  return g
}

function Motes({ dark }: { dark: boolean }) {
  const height = useThree((state) => state.size.height)
  const dpr = useThree((state) => state.viewport.dpr)
  const fov = useThree((state) => (state.camera as PerspectiveCamera).fov ?? 50)
  const geometry = useMemo(() => moteGeometry(dark), [dark])
  useEffect(() => () => geometry.dispose(), [geometry])

  // Sizes are in world units, like the node glow.
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: moteVertex,
        fragmentShader: moteFragment,
        uniforms: {
          uTime: worldTime,
          uScale: {
            value: (height * dpr) / (2 * Math.tan((fov * Math.PI) / 360)),
          },
          uOpacity: { value: dark ? 0.6 : 0.4 },
        },
        transparent: true,
        depthWrite: false,
        blending: dark ? AdditiveBlending : NormalBlending,
      }),
    [dark, height, dpr, fov]
  )
  useEffect(() => () => material.dispose(), [material])

  return (
    <points
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={SKY_ORDER.motes}
    />
  )
}

/**
 * Stars, nebulae and motes. Render it after anything that moves the camera,
 * so the sky follows the camera on the same frame.
 */
export function SpaceBackdrop({
  dark,
  animate,
}: {
  dark: boolean
  /** False for reduced motion: everything holds still. */
  animate: boolean
}) {
  const sky = useRef<Group>(null)
  useFrame(({ camera, clock }) => {
    if (animate) worldTime.value = clock.elapsedTime
    sky.current?.position.copy(camera.position)
  })
  return (
    <>
      <group ref={sky}>
        <Nebulae dark={dark} />
        <Stars dark={dark} />
      </group>
      <Motes dark={dark} />
    </>
  )
}

/* ------------------------------------------------------------------------ */
/* Idle orbit                                                                */

type OrbitLike = {
  target: Vector3
  update: () => void
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

const UP = new Vector3(0, 1, 0)
const orbitOffset = new Vector3()
/** Radians per second at full speed (a lap takes about two minutes). */
const ORBIT_RATE = 0.05
/** Quiet time before the orbit picks up again. */
const IDLE_MS = 6000
/** The first orbit starts sooner, as soon as the intro glide lands. */
const FIRST_IDLE_MS = 1500

/**
 * Slowly circles the brain once nobody has touched it for a while. Dragging,
 * zooming, selecting or resetting all count as input. The speed eases in and
 * out instead of snapping.
 */
export function IdleOrbit({
  enabled,
  inputKey,
  busyRef,
}: {
  enabled: boolean
  /** Changes whenever the selection or view is reset; counts as input. */
  inputKey: string
  /** True while another rig is flying the camera somewhere. */
  busyRef: { current: boolean }
}) {
  const controls = useThree(
    (state) => state.controls
  ) as unknown as OrbitLike | null
  const lastInput = useRef<number | null>(null)
  const holding = useRef(false)
  const speed = useRef(0)

  useEffect(() => {
    const now = performance.now()
    lastInput.current =
      lastInput.current === null ? now - (IDLE_MS - FIRST_IDLE_MS) : now
  }, [inputKey])

  useEffect(() => {
    if (!controls) return
    const start = () => {
      holding.current = true
      lastInput.current = performance.now()
    }
    const end = () => {
      holding.current = false
      lastInput.current = performance.now()
    }
    controls.addEventListener("start", start)
    controls.addEventListener("end", end)
    return () => {
      controls.removeEventListener("start", start)
      controls.removeEventListener("end", end)
    }
  }, [controls])

  useFrame(({ camera }, delta) => {
    if (!controls) return
    // A camera flight (focus, reset, intro) takes over at once.
    if (busyRef.current) {
      speed.current = 0
      return
    }
    const quiet =
      lastInput.current !== null &&
      performance.now() - lastInput.current > IDLE_MS
    const want = enabled && quiet && !holding.current
    speed.current +=
      ((want ? 1 : 0) - speed.current) * (1 - Math.exp(-1.2 * delta))
    if (speed.current < 0.002) return
    orbitOffset
      .copy(camera.position)
      .sub(controls.target)
      .applyAxisAngle(UP, -ORBIT_RATE * speed.current * delta)
    camera.position.copy(controls.target).add(orbitOffset)
    controls.update()
  })
  return null
}
