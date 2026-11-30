import { useEffect, useLayoutEffect, useMemo, useRef } from "react"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { OrbitControls } from "@react-three/drei"
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Mesh,
  NormalBlending,
  Object3D,
  PerspectiveCamera,
  ShaderMaterial,
  Vector3,
} from "three"
import { AREAS } from "@/lib/brain/graph"
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js"
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js"
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js"
import {
  BRAIN_TARGET,
  CORE_POSITION,
  REGION_AREA,
  sampleBrainPoints,
} from "@/lib/brain/anatomy"
import type { AreaId, BrainGraph, BrainNode } from "@/lib/brain/types"
import { IdleOrbit, SpaceBackdrop } from "./BrainSpace"

/** Per-node display state, aligned with `graph.nodes`. */
export const NODE_HIDDEN = 0
export const NODE_DIM = 1
export const NODE_NORMAL = 2

type SceneProps = {
  graph: BrainGraph
  states: Uint8Array
  /** Areas that have data and aren't filtered out; their lobes light up. */
  activeAreas: Set<AreaId>
  selectedId: string | null
  hoveredId: string | null
  onSelect: (id: string | null) => void
  onHover: (id: string | null) => void
  autoRotate: boolean
  showLinks: boolean
  dark: boolean
  reducedMotion: boolean
  resetSignal: number
  /**
   * Full-screen world: a starfield and drifting motes, a longer intro glide,
   * and an orbit that waits for the user to go quiet. Off for the dialog.
   */
  immersive?: boolean
}

type Palette = ReturnType<typeof palette>

// Light mode can't rely on additive glow, so it uses deeper colours, normal
// blending and a tinted backdrop to keep the same sense of depth.
const palette = (dark: boolean) =>
  dark
    ? {
        dark,
        background: new Color("#0c111b"),
        core: new Color("#fef3c7"),
        brainNeutral: new Color("#a3abe6"),
        brainTint: 0.5,
        brainOpacity: 0.45,
        tree: "#a5b4fc",
        treeOpacity: 0.45,
        link: "#e0e7ff",
        linkOpacity: 0.8,
        signal: new Color("#e0e7ff"),
        glowOpacity: 0.55,
        dust: new Color("#94a3b8"),
        alert: "#fb7185",
        ring: "#ffffff",
      }
    : {
        dark,
        background: new Color("#eef0f8"),
        core: new Color("#4f46e5"),
        brainNeutral: new Color("#cfd3f0"),
        brainTint: 0.4,
        brainOpacity: 0.55,
        tree: "#4f46e5",
        treeOpacity: 0.55,
        link: "#1e1b4b",
        linkOpacity: 0.85,
        signal: new Color("#4f46e5"),
        glowOpacity: 0.32,
        dust: new Color("#a5b4fc"),
        alert: "#e11d48",
        ring: "#1e1b4b",
      }

function areaColor(area: AreaId | null, colors: Palette): Color {
  if (!area) return colors.core.clone()
  const color = new Color(AREAS[area].color)
  // Deeper, slightly richer tones read better on a light background.
  if (!colors.dark) color.offsetHSL(0, 0.08, -0.12)
  return color
}

/* ------------------------------------------------------------------------ */
/* Soft round points with per-point size and colour (sizes in world units). */

const glowVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uScale;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`
const glowFragment = /* glsl */ `
  uniform float uOpacity;
  uniform float uHardness;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(uHardness, 1.0, d);
    if (a <= 0.01) discard;
    gl_FragColor = vec4(vColor, a * uOpacity);
  }
`

function useGlowMaterial(opacity: number, additive: boolean, hardness: number) {
  const height = useThree((state) => state.size.height)
  const dpr = useThree((state) => state.viewport.dpr)
  const fov = useThree((state) => (state.camera as PerspectiveCamera).fov ?? 50)
  // Point sizes are in world units; the scale depends on canvas height and
  // field of view, so the (cheap) material is rebuilt when those change.
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        uniforms: {
          uScale: {
            value: (height * dpr) / (2 * Math.tan((fov * Math.PI) / 360)),
          },
          uOpacity: { value: opacity },
          uHardness: { value: hardness },
        },
        transparent: true,
        depthWrite: false,
        blending: additive ? AdditiveBlending : NormalBlending,
      }),
    [opacity, additive, hardness, height, dpr, fov]
  )
  useEffect(() => () => material.dispose(), [material])
  return material
}

function GlowPoints({
  geometry,
  opacity,
  additive,
  hardness = 0,
  renderOrder = 0,
}: {
  geometry: BufferGeometry
  opacity: number
  additive: boolean
  hardness?: number
  renderOrder?: number
}) {
  const material = useGlowMaterial(opacity, additive, hardness)
  return (
    <points
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={renderOrder}
    />
  )
}

/*
 * Draw order. The brain is drawn first and the data last, so your nodes are
 * never hidden behind the brain's surface.
 */
const ORDER = { brain: 0, paths: 2, glow: 3, nodes: 4, halos: 5 }

/* ------------------------------------------------------------------------ */
/* The brain itself: a soft cloud of dots over its folded surface.           */

// "X-ray" dots: those facing the camera fade almost to nothing and the ones
// on the silhouette stay visible, so the brain keeps its outline while you
// can see straight through it to the nodes inside.
const dotVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute vec3 aNormal;
  uniform float uScale;
  uniform float uFaceAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * aNormal);
    float facing = abs(dot(n, normalize(-mv.xyz)));
    vAlpha = mix(1.0, uFaceAlpha, smoothstep(0.2, 0.8, facing));
    gl_PointSize = aSize * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`
const dotFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(0.35, 1.0, d);
    if (a * vAlpha <= 0.01) discard;
    gl_FragColor = vec4(vColor, a * uOpacity * vAlpha);
  }
`

function useDotMaterial(opacity: number, additive: boolean) {
  const height = useThree((state) => state.size.height)
  const dpr = useThree((state) => state.viewport.dpr)
  const fov = useThree((state) => (state.camera as PerspectiveCamera).fov ?? 50)
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: dotVertex,
        fragmentShader: dotFragment,
        uniforms: {
          uScale: {
            value: (height * dpr) / (2 * Math.tan((fov * Math.PI) / 360)),
          },
          uOpacity: { value: opacity },
          uFaceAlpha: { value: 0.1 },
        },
        transparent: true,
        depthWrite: false,
        blending: additive ? AdditiveBlending : NormalBlending,
      }),
    [opacity, additive, height, dpr, fov]
  )
  useEffect(() => () => material.dispose(), [material])
  return material
}

function BrainDots({
  colors,
  activeAreas,
}: {
  colors: Palette
  activeAreas: Set<AreaId>
}) {
  const dots = useMemo(() => sampleBrainPoints(), [])

  const geometry = useMemo(() => {
    const count = dots.regions.length
    const g = new BufferGeometry()
    g.setAttribute("position", new BufferAttribute(dots.positions, 3))
    g.setAttribute("aNormal", new BufferAttribute(dots.normals, 3))
    g.setAttribute(
      "aColor",
      new BufferAttribute(new Float32Array(count * 3), 3)
    )
    g.setAttribute("aSize", new BufferAttribute(new Float32Array(count), 1))
    return g
  }, [dots])
  useEffect(() => () => geometry.dispose(), [geometry])

  // Lobes that hold data take on their area's colour; ridges catch the light.
  useLayoutEffect(() => {
    const colorAttr = geometry.getAttribute("aColor") as BufferAttribute
    const sizeAttr = geometry.getAttribute("aSize") as BufferAttribute
    const tint = new Color()
    const c = new Color()
    dots.regions.forEach((region, i) => {
      const area = region ? REGION_AREA[region] : null
      const lit = !!area && activeAreas.has(area)
      const ridge = dots.relief[i]
      c.copy(colors.brainNeutral)
      if (area)
        c.lerp(tint.set(AREAS[area].color), lit ? colors.brainTint : 0.05)
      if (colors.dark)
        c.multiplyScalar(lit ? 0.75 + 0.2 * ridge : 0.5 + 0.15 * ridge)
      else c.offsetHSL(0, 0, (lit ? 0.06 : 0.1) - 0.03 * ridge)
      colorAttr.setXYZ(i, c.r, c.g, c.b)
      sizeAttr.setX(i, (lit ? 0.8 : 0.65) + 0.2 * Math.max(0, ridge))
    })
    colorAttr.needsUpdate = true
    sizeAttr.needsUpdate = true
  }, [geometry, dots, colors, activeAreas])

  const material = useDotMaterial(colors.brainOpacity, colors.dark)

  return (
    <points
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={ORDER.brain}
    />
  )
}

/* ------------------------------------------------------------------------ */
/* Nodes                                                                     */

function Nodes({
  graph,
  states,
  colors,
  onSelect,
  onHover,
}: Pick<SceneProps, "graph" | "states" | "onSelect" | "onHover"> & {
  colors: Palette
}) {
  const meshRef = useRef<InstancedMesh>(null)
  const { nodes } = graph

  const glow = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute(
      "position",
      new Float32BufferAttribute(new Float32Array(nodes.length * 3), 3)
    )
    g.setAttribute(
      "aColor",
      new Float32BufferAttribute(new Float32Array(nodes.length * 3), 3)
    )
    g.setAttribute(
      "aSize",
      new Float32BufferAttribute(new Float32Array(nodes.length), 1)
    )
    return g
  }, [nodes.length])
  useEffect(() => () => glow.dispose(), [glow])

  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    const dummy = new Object3D()
    const pos = glow.getAttribute("position") as BufferAttribute
    const col = glow.getAttribute("aColor") as BufferAttribute
    const size = glow.getAttribute("aSize") as BufferAttribute
    nodes.forEach((node, i) => {
      const state = states[i]
      dummy.position.set(node.x, node.y, node.z)
      dummy.scale.setScalar(
        state === NODE_HIDDEN
          ? 0.0001
          : node.radius * (state === NODE_DIM ? 0.55 : 1)
      )
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      const color =
        node.kind === "core"
          ? colors.core.clone()
          : areaColor(node.area, colors)
      const glowColor = color.clone()
      if (state === NODE_DIM) color.lerp(colors.background, 0.8)
      mesh.setColorAt(i, color)
      pos.setXYZ(i, node.x, node.y, node.z)
      col.setXYZ(i, glowColor.r, glowColor.g, glowColor.b)
      size.setX(
        i,
        state === NODE_NORMAL ? node.radius * (node.kind === "core" ? 7 : 5) : 0
      )
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    pos.needsUpdate = true
    col.needsUpdate = true
    size.needsUpdate = true
  }, [nodes, states, colors, glow])

  return (
    <>
      <GlowPoints
        geometry={glow}
        opacity={colors.glowOpacity}
        additive={colors.dark}
        renderOrder={ORDER.glow}
      />
      <instancedMesh
        key={nodes.length}
        ref={meshRef}
        args={[undefined, undefined, nodes.length]}
        renderOrder={ORDER.nodes}
        onPointerMove={(event) => {
          event.stopPropagation()
          const index = event.instanceId
          if (index === undefined || states[index] !== NODE_NORMAL)
            return onHover(null)
          onHover(nodes[index].id)
        }}
        onPointerOut={() => onHover(null)}
        onClick={(event) => {
          // A drag that ends over a node is an orbit gesture, not a click.
          if (event.delta > 4) return
          event.stopPropagation()
          const index = event.instanceId
          if (index === undefined || states[index] !== NODE_NORMAL) return
          onSelect(nodes[index].id)
        }}
      >
        <sphereGeometry args={[1, 20, 14]} />
        {/* Transparent (at full opacity) so it's drawn in the same pass
            as the brain, after it, and therefore always on top of it. */}
        <meshStandardMaterial roughness={0.35} metalness={0.15} transparent />
      </instancedMesh>
    </>
  )
}

/* ------------------------------------------------------------------------ */
/* Pathways: curved like white-matter tracts, bending toward the core.       */

type Curve = { a: Vec; c: Vec; b: Vec }
type Vec = [number, number, number]

const bezier = ({ a, c, b }: Curve, t: number): Vec => {
  const u = 1 - t
  return [
    u * u * a[0] + 2 * u * t * c[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * c[1] + t * t * b[1],
    u * u * a[2] + 2 * u * t * c[2] + t * t * b[2],
  ]
}

function curveFor(
  from: BrainNode,
  to: BrainNode,
  kind: "tree" | "link"
): Curve {
  const a: Vec = [from.x, from.y, from.z]
  const b: Vec = [to.x, to.y, to.z]
  const mid: Vec = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
  // Cross-links dive through the middle of the brain; structure bends gently.
  const pull =
    kind === "link"
      ? 0.6
      : from.kind === "core" || to.kind === "core"
        ? 0.25
        : 0.1
  const c: Vec = [
    mid[0] + (CORE_POSITION[0] - mid[0]) * pull,
    mid[1] + (CORE_POSITION[1] - mid[1]) * pull,
    mid[2] + (CORE_POSITION[2] - mid[2]) * pull,
  ]
  return { a, c, b }
}

const SEGMENTS = 14

function curvePositions(curves: Curve[]) {
  const positions = new Float32Array(curves.length * SEGMENTS * 6)
  let o = 0
  for (const curve of curves) {
    let prev = curve.a
    for (let s = 1; s <= SEGMENTS; s++) {
      const next = bezier(curve, s / SEGMENTS)
      positions.set(prev, o)
      positions.set(next, o + 3)
      o += 6
      prev = next
    }
  }
  return positions
}

/**
 * Screen-space lines with a real width. Plain WebGL lines are always 1px,
 * which made connections hard to see.
 */
function FatLines({
  positions,
  color,
  width,
  opacity,
}: {
  positions: Float32Array
  color: string
  width: number
  opacity: number
}) {
  const w = useThree((state) => state.size.width)
  const h = useThree((state) => state.size.height)
  const line = useMemo(() => {
    if (positions.length === 0) return null
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(positions)
    const material = new LineMaterial({
      color: new Color(color).getHex(),
      linewidth: width,
      transparent: true,
      opacity,
      depthWrite: false,
    })
    material.resolution.set(w, h)
    const segments = new LineSegments2(geometry, material)
    segments.renderOrder = ORDER.paths
    // Lines aren't clickable; skip the hit-testing cost.
    segments.raycast = () => {}
    return segments
  }, [positions, color, width, opacity, w, h])
  useEffect(
    () => () => {
      line?.geometry.dispose()
      line?.material.dispose()
    },
    [line]
  )
  return line ? <primitive object={line} /> : null
}

function Pathways({
  graph,
  states,
  selectedId,
  showLinks,
  colors,
  reducedMotion,
}: Pick<
  SceneProps,
  "graph" | "states" | "selectedId" | "showLinks" | "reducedMotion"
> & {
  colors: Palette
}) {
  const index = useMemo(
    () => new Map(graph.nodes.map((n, i) => [n.id, i])),
    [graph]
  )
  const selectedIndex = selectedId ? index.get(selectedId) : undefined

  const { tree, links, focus, signalPaths } = useMemo(() => {
    const treeCurves: Curve[] = []
    const linkCurves: Curve[] = []
    const focusCurves: Curve[] = []
    const signal: Curve[] = []
    for (const edge of graph.edges) {
      const ai = index.get(edge.source)
      const bi = index.get(edge.target)
      if (ai === undefined || bi === undefined) continue
      const a = graph.nodes[ai]
      const b = graph.nodes[bi]
      const curve = curveFor(a, b, edge.kind)
      const visible = states[ai] !== NODE_HIDDEN && states[bi] !== NODE_HIDDEN
      if (
        selectedIndex !== undefined &&
        (ai === selectedIndex || bi === selectedIndex) &&
        visible
      )
        focusCurves.push(curve)
      if (states[ai] !== NODE_NORMAL || states[bi] !== NODE_NORMAL) continue
      if (edge.kind === "link") {
        if (!showLinks) continue
        linkCurves.push(curve)
        signal.push(curve)
      } else {
        treeCurves.push(curve)
        if (a.kind === "core" || b.kind === "core") signal.push(curve)
      }
    }
    return {
      tree: curvePositions(treeCurves),
      links: curvePositions(linkCurves),
      focus: curvePositions(focusCurves),
      signalPaths: signal,
    }
  }, [graph, index, states, selectedIndex, showLinks])

  const focusColor =
    selectedIndex !== undefined
      ? `#${areaColor(graph.nodes[selectedIndex].area, colors).getHexString()}`
      : "#ffffff"

  return (
    <>
      <FatLines
        positions={tree}
        color={colors.tree}
        width={1.1}
        opacity={colors.treeOpacity}
      />
      <FatLines
        positions={links}
        color={colors.link}
        width={1.8}
        opacity={colors.linkOpacity}
      />
      <FatLines
        positions={focus}
        color={focusColor}
        width={2.8}
        opacity={0.95}
      />
      {!reducedMotion && signalPaths.length > 0 && (
        <Signals paths={signalPaths} colors={colors} />
      )}
    </>
  )
}

/** Little sparks travelling along pathways, like signals firing. */
function Signals({ paths, colors }: { paths: Curve[]; colors: Palette }) {
  const count = Math.min(90, paths.length * 2)
  const pulses = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        path: paths[i % paths.length],
        offset: (i * 0.618034) % 1,
        speed: 0.12 + ((i * 37) % 10) / 60,
      })),
    [paths, count]
  )
  const geometry = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(count * 3), 3)
    )
    const colorsArr = new Float32Array(count * 3)
    for (let i = 0; i < count; i++)
      colorsArr.set([colors.signal.r, colors.signal.g, colors.signal.b], i * 3)
    g.setAttribute("aColor", new BufferAttribute(colorsArr, 3))
    g.setAttribute(
      "aSize",
      new BufferAttribute(new Float32Array(count).fill(2.4), 1)
    )
    return g
  }, [count, colors])
  useEffect(() => () => geometry.dispose(), [geometry])

  useFrame(({ clock }) => {
    const attr = geometry.getAttribute("position") as BufferAttribute
    const t = clock.elapsedTime
    pulses.forEach((pulse, i) => {
      const p = bezier(pulse.path, (t * pulse.speed + pulse.offset) % 1)
      attr.setXYZ(i, p[0], p[1], p[2])
    })
    attr.needsUpdate = true
  })

  return (
    <GlowPoints
      geometry={geometry}
      opacity={colors.dark ? 0.9 : 0.75}
      additive={colors.dark}
      renderOrder={ORDER.paths}
    />
  )
}

/* ------------------------------------------------------------------------ */
/* Halos, labels, dust, camera                                               */

function Halo({
  node,
  color,
  pulse = false,
  grow = 1.35,
}: {
  node: BrainNode
  color: string
  pulse?: boolean
  grow?: number
}) {
  const ref = useRef<Mesh>(null)
  const base = node.radius * grow
  useFrame(({ camera, clock }) => {
    const mesh = ref.current
    if (!mesh) return
    mesh.quaternion.copy(camera.quaternion)
    mesh.scale.setScalar(
      pulse
        ? base * (1 + 0.16 * Math.sin(clock.elapsedTime * 3 + node.x))
        : base
    )
  })
  return (
    <mesh
      ref={ref}
      position={[node.x, node.y, node.z]}
      scale={base}
      renderOrder={ORDER.halos}
    >
      <ringGeometry args={[1, 1.18, 40]} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={0.9}
        side={DoubleSide}
        depthWrite={false}
      />
    </mesh>
  )
}

/**
 * Labels are plain DOM elements over the canvas, positioned every frame.
 * (drei's <Html> mounts a React root per label, which misbehaves on unmount
 * under React 19 and costs more than this single overlay.)
 */
function useLabelNodes(
  graph: BrainGraph,
  states: Uint8Array,
  selectedId: string | null,
  hoveredId: string | null
) {
  return useMemo(() => {
    const ids = new Set<string>()
    graph.nodes.forEach((node, i) => {
      if (
        states[i] !== NODE_HIDDEN &&
        (node.kind === "core" || node.kind === "area")
      )
        ids.add(node.id)
    })
    if (selectedId) ids.add(selectedId)
    if (hoveredId) ids.add(hoveredId)
    return graph.nodes.filter(
      (n, i) => ids.has(n.id) && states[i] !== NODE_HIDDEN
    )
  }, [graph, states, selectedId, hoveredId])
}

type LabelRefs = { current: Map<string, HTMLDivElement> }

function LabelProjector({
  nodes,
  refs,
}: {
  nodes: BrainNode[]
  refs: LabelRefs
}) {
  const v = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size }) => {
    for (const node of nodes) {
      const el = refs.current.get(node.id)
      if (!el) continue
      v.set(node.x, node.y + node.radius + 1.6, node.z).project(camera)
      const x = ((v.x + 1) / 2) * size.width
      const y = ((1 - v.y) / 2) * size.height
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`
      el.style.opacity = v.z < 1 ? "1" : "0"
    }
  })
  return null
}

function LabelLayer({
  nodes,
  refs,
  selectedId,
  hoveredId,
  glass,
}: {
  nodes: BrainNode[]
  refs: LabelRefs
  selectedId: string | null
  hoveredId: string | null
  glass: boolean
}) {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden
    >
      {nodes.map((node) => {
        const big = node.kind === "core" || node.kind === "area"
        const active = node.id === selectedId || node.id === hoveredId
        return (
          <div
            key={node.id}
            ref={(el) => {
              if (el) refs.current.set(node.id, el)
              else refs.current.delete(node.id)
            }}
            className={
              "absolute top-0 left-0 rounded-full border px-2.5 py-0.5 whitespace-nowrap text-foreground will-change-transform " +
              (glass
                ? "border-border/60 bg-background/70 shadow-lg backdrop-blur-md "
                : "border-border/70 bg-background/85 shadow-sm backdrop-blur ") +
              (big
                ? "text-[11px] font-bold "
                : "max-w-56 truncate text-[11px] font-medium ") +
              (active ? "z-10 ring-1 ring-primary/60" : "")
            }
            style={{ transform: "translate(-9999px, -9999px)" }}
          >
            {node.label}
          </div>
        )
      })}
    </div>
  )
}

function Dust({ colors }: { colors: Palette }) {
  const geometry = useMemo(() => {
    let seed = 1234567
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const count = 600
    const positions = new Float32Array(count * 3)
    const color = new Float32Array(count * 3)
    const size = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2
      const phi = Math.acos(2 * rand() - 1)
      const r = 190 + rand() * 260
      positions.set(
        [
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi),
          r * Math.sin(phi) * Math.sin(theta),
        ],
        i * 3
      )
      color.set([colors.dust.r, colors.dust.g, colors.dust.b], i * 3)
      size[i] = 1.2 + rand() * 1.8
    }
    const g = new BufferGeometry()
    g.setAttribute("position", new BufferAttribute(positions, 3))
    g.setAttribute("aColor", new BufferAttribute(color, 3))
    g.setAttribute("aSize", new BufferAttribute(size, 1))
    return g
  }, [colors])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <GlowPoints
      geometry={geometry}
      opacity={colors.dark ? 0.5 : 0.55}
      additive={colors.dark}
    />
  )
}

type ControlsLike = {
  target: Vector3
  update: () => void
  addEventListener: (type: string, listener: () => void) => void
  removeEventListener: (type: string, listener: () => void) => void
}

const HOME_TARGET = new Vector3(...BRAIN_TARGET)
/** A three-quarter side view: the classic brain profile (front on the left). */
const HOME_DIRECTION = new Vector3(0.93, 0.26, 0.3).normalize()
const FOV = 50

/** Far enough back to fit the whole brain, whatever the screen's shape. */
function homePosition(aspect: number) {
  const t = Math.tan((FOV * Math.PI) / 360)
  const distance = Math.max(78 / t, 88 / (t * Math.max(aspect, 0.3))) * 1.1
  return HOME_TARGET.clone().add(
    HOME_DIRECTION.clone().multiplyScalar(distance)
  )
}
/** The camera starts far away and glides in when the brain opens. */
const INTRO_POSITION = HOME_TARGET.clone().add(
  HOME_DIRECTION.clone().multiplyScalar(460)
)
/** The world opens from deeper space, high and in front, and swoops round. */
const WORLD_INTRO_POSITION = HOME_TARGET.clone().add(
  new Vector3(0.35, 0.55, 1).normalize().multiplyScalar(620)
)
/** The world lets you pull back far enough to see the brain among the stars. */
const WORLD_MAX_DISTANCE = 640
/** How quickly flights close the gap (per second); the world's intro is slower. */
const GLIDE_RATE = 4
const WORLD_INTRO_RATE = 1.8

type Goal = { target: Vector3; position: Vector3; rate: number }

/** Flies the camera to the selected node, or back home when reset. */
function CameraRig({
  focus,
  resetSignal,
  introRate = GLIDE_RATE,
  instant = false,
  busyRef,
}: {
  focus: Vector3 | null
  resetSignal: number
  introRate?: number
  /** Jump straight there (reduced motion). */
  instant?: boolean
  /** Set while a flight is in progress, so the idle orbit stays out of the way. */
  busyRef?: { current: boolean }
}) {
  const controls = useThree(
    (state) => state.controls
  ) as unknown as ControlsLike | null
  const camera = useThree((state) => state.camera)
  const aspect = useThree(
    (state) => state.size.width / Math.max(1, state.size.height)
  )
  const goal = useRef<Goal | null>(null)
  const aspectRef = useRef(aspect)
  useEffect(() => {
    aspectRef.current = aspect
  }, [aspect])

  useEffect(() => {
    goal.current = {
      target: HOME_TARGET.clone(),
      position: homePosition(aspectRef.current),
      rate: introRate,
    }
  }, [introRate])

  useEffect(() => {
    if (!focus) return
    const direction = camera.position.clone().sub(focus).normalize()
    goal.current = {
      target: focus.clone(),
      position: focus.clone().add(direction.multiplyScalar(62)),
      rate: GLIDE_RATE,
    }
  }, [focus, camera])

  useEffect(() => {
    if (resetSignal === 0) return
    goal.current = {
      target: HOME_TARGET.clone(),
      position: homePosition(aspectRef.current),
      rate: GLIDE_RATE,
    }
  }, [resetSignal])

  useEffect(() => {
    if (!controls) return
    const stop = () => {
      goal.current = null
    }
    controls.addEventListener("start", stop)
    return () => controls.removeEventListener("start", stop)
  }, [controls])

  useFrame((_, delta) => {
    const g = goal.current
    if (busyRef) busyRef.current = g !== null
    if (!g || !controls) return
    const k = instant ? 1 : 1 - Math.exp(-g.rate * delta)
    controls.target.lerp(g.target, k)
    camera.position.lerp(g.position, k)
    controls.update()
    if (
      camera.position.distanceTo(g.position) < 0.3 &&
      controls.target.distanceTo(g.target) < 0.3
    )
      goal.current = null
  })
  return null
}

export function BrainScene({
  graph,
  states,
  activeAreas,
  selectedId,
  hoveredId,
  onSelect,
  onHover,
  autoRotate,
  showLinks,
  dark,
  reducedMotion,
  resetSignal,
  immersive = false,
}: SceneProps) {
  const colors = useMemo(() => palette(dark), [dark])
  const byId = useMemo(
    () => new Map(graph.nodes.map((n, i) => [n.id, { node: n, i }])),
    [graph]
  )
  const selected = selectedId ? byId.get(selectedId) : undefined
  const hovered = hoveredId ? byId.get(hoveredId) : undefined

  const focus = useMemo(
    () =>
      selected
        ? new Vector3(selected.node.x, selected.node.y, selected.node.z)
        : null,
    [selected]
  )

  const alerts = useMemo(
    () =>
      graph.nodes
        .filter((n, i) => n.alert && states[i] === NODE_NORMAL)
        .slice(0, 40),
    [graph, states]
  )

  const labelNodes = useLabelNodes(graph, states, selectedId, hoveredId)
  const labelRefs = useRef(new Map<string, HTMLDivElement>())

  // The world's idle orbit waits out any camera flight and any input.
  const cameraBusyRef = useRef(false)
  const inputKey = `${selectedId ?? ""}|${resetSignal}`

  // Pointer cursor while over a node.
  useEffect(() => {
    document.body.style.cursor = hoveredId ? "pointer" : ""
    return () => {
      document.body.style.cursor = ""
    }
  }, [hoveredId])

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{
          position: (immersive ? WORLD_INTRO_POSITION : INTRO_POSITION).toArray(),
          fov: FOV,
          near: 0.5,
          far: immersive ? 2400 : 1500,
        }}
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true }}
        onPointerMissed={() => onSelect(null)}
      >
        <ambientLight intensity={dark ? 1.1 : 1.6} />
        <directionalLight
          position={[60, 90, 70]}
          intensity={dark ? 1.6 : 1.3}
        />
        <pointLight
          position={CORE_POSITION}
          intensity={dark ? 2600 : 900}
          distance={220}
          decay={1.6}
        />

        {dark && <Dust colors={colors} />}
        <BrainDots colors={colors} activeAreas={activeAreas} />
        <Pathways
          graph={graph}
          states={states}
          selectedId={selectedId}
          showLinks={showLinks}
          colors={colors}
          reducedMotion={reducedMotion}
        />
        <Nodes
          graph={graph}
          states={states}
          colors={colors}
          onSelect={onSelect}
          onHover={onHover}
        />

        {alerts.map((node) => (
          <Halo
            key={node.id}
            node={node}
            color={colors.alert}
            pulse={!reducedMotion}
          />
        ))}
        {selected && (
          <Halo node={selected.node} color={colors.ring} grow={1.7} />
        )}
        {hovered && hovered.node.id !== selectedId && (
          <Halo node={hovered.node} color={colors.link} grow={1.45} />
        )}

        <OrbitControls
          makeDefault
          target={HOME_TARGET.toArray()}
          enableDamping
          dampingFactor={0.08}
          // The world runs its own, gentler orbit (IdleOrbit below).
          autoRotate={!immersive && autoRotate && !selectedId}
          autoRotateSpeed={0.45}
          minDistance={20}
          maxDistance={immersive ? WORLD_MAX_DISTANCE : 420}
          rotateSpeed={0.7}
        />
        <CameraRig
          focus={focus}
          resetSignal={resetSignal}
          introRate={immersive ? WORLD_INTRO_RATE : GLIDE_RATE}
          instant={immersive && reducedMotion}
          busyRef={cameraBusyRef}
        />
        {immersive && (
          <>
            <IdleOrbit
              enabled={autoRotate && !selectedId && !hoveredId}
              inputKey={inputKey}
              busyRef={cameraBusyRef}
            />
            {/* After everything that moves the camera, so the sky keeps up. */}
            <SpaceBackdrop dark={dark} animate={!reducedMotion} />
          </>
        )}

        {/* Last, so labels use this frame's camera. */}
        <LabelProjector nodes={labelNodes} refs={labelRefs} />
      </Canvas>
      <LabelLayer
        nodes={labelNodes}
        refs={labelRefs}
        selectedId={selectedId}
        hoveredId={hoveredId}
        glass={immersive}
      />
    </div>
  )
}
