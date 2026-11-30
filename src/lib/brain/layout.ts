import {
  AREA_REGION,
  CORE_POSITION,
  REGIONS,
  bodyPoint,
  capDirections,
  type Vec3,
} from "./anatomy"
import { CORE_ID } from "./graph"
import type { BrainEdge, BrainNode } from "./types"

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n))

/**
 * Places every node inside the brain. Each area's hub sits deep in its lobe;
 * the area's items spread over the lobe just under the surface (the "cortex"),
 * and items that have children (folders, projects, topics) get their children
 * clustered around them. Deterministic and fast: no simulation needed.
 */
export function layoutGraph(nodes: BrainNode[], edges: BrainEdge[]): void {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const children = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.kind !== "tree") continue
    const list = children.get(edge.source) ?? []
    list.push(edge.target)
    children.set(edge.source, list)
  }

  const place = (node: BrainNode | undefined, p: Vec3) => {
    if (!node) return
    node.x = p[0]
    node.y = p[1]
    node.z = p[2]
  }
  const placed = new Set<string>()

  place(byId.get(CORE_ID), CORE_POSITION)
  placed.add(CORE_ID)

  for (const hub of nodes) {
    if (hub.kind !== "area" || !hub.area) continue
    const region = REGIONS[AREA_REGION[hub.area]]
    place(hub, bodyPoint(region.body, region.dir, region.hubDepth, false))
    placed.add(hub.id)

    // Bigger groups first so they claim the middle of the lobe.
    const kids = (children.get(hub.id) ?? [])
      .map((id) => byId.get(id)!)
      .filter(Boolean)
      .sort(
        (a, b) =>
          (children.get(b.id)?.length ?? 0) -
            (children.get(a.id)?.length ?? 0) || b.weight - a.weight
      )
    const alpha = clamp(0.22 + 0.055 * Math.sqrt(kids.length), 0.25, 1)
    const directions = capDirections(region.dir, kids.length, alpha)

    kids.forEach((kid, i) => {
      const grandkids = (children.get(kid.id) ?? [])
        .map((id) => byId.get(id)!)
        .filter(Boolean)
      place(
        kid,
        bodyPoint(region.body, directions[i], grandkids.length ? 0.8 : 0.94)
      )
      placed.add(kid.id)
      if (!grandkids.length) return
      const spread = clamp(
        0.05 + 0.028 * Math.sqrt(grandkids.length),
        0.06,
        0.32
      )
      capDirections(directions[i], grandkids.length, spread).forEach(
        (dir, j) => {
          place(grandkids[j], bodyPoint(region.body, dir, 0.97))
          placed.add(grandkids[j].id)
        }
      )
    })
  }

  // Anything left over (shouldn't happen) floats near the core.
  for (const node of nodes) {
    if (!placed.has(node.id)) place(node, CORE_POSITION)
  }
}
