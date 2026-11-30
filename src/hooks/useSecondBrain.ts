import { useWorkspace } from "@/contexts/WorkspaceContext"

/**
 * Whether the Second Brain suite (search, quick capture, related items,
 * daily pulse and the explore graph) is switched on. On by default; the
 * choice is saved with the workspace settings, so it follows the user.
 */
export function useSecondBrain() {
  const { settings, setSecondBrainEnabled } = useWorkspace()
  return {
    enabled: settings.dashboard.secondBrain ?? true,
    setEnabled: setSecondBrainEnabled,
  }
}
