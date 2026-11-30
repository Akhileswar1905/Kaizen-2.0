import { Brain, LogOut } from "lucide-react"
import type { World } from "@/lib/workspace"

/**
 * While a world is on, the dock is hidden. Pages opened from the world get
 * this instead: go back into the world, or leave it (which brings the dock back).
 */
export function WorldReturnBar({ world, onBack, onExit }: { world: World; onBack: () => void; onExit: () => void }) {
  const name = world === "brain" ? "brain" : "world"
  const Icon = Brain
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:bottom-5 sm:pb-0">
      <nav aria-label={`Back to the ${name}`} className="kaizen-shelf pointer-events-auto flex items-center gap-1">
        <button
          type="button"
          onClick={onBack}
          className="flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold text-foreground transition-colors hover:bg-foreground/[0.07] focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon className="h-4 w-4" aria-hidden />
          Back to the {name}
        </button>
        <span className="kaizen-shelf-divider" aria-hidden />
        <button
          type="button"
          onClick={onExit}
          aria-label={`Leave the ${name} and show the dock`}
          className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden />
          Exit
        </button>
      </nav>
    </div>
  )
}
