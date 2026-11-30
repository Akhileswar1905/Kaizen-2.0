import { useWorkspace } from "@/contexts/WorkspaceContext"
import { worldOf, type World } from "@/lib/workspace"

/**
 * The immersive world the user has switched on: the brain, or none. While one is on it fills the screen and the dock is hidden;
 * leaving it switches it off until the user turns it on again.
 */
export function useWorld() {
  const { settings, setWorld } = useWorkspace()
  return { world: worldOf(settings.dashboard) as World | null, setWorld }
}
