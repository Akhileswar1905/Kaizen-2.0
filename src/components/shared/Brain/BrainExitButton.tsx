import { LogOut } from "lucide-react"
import { cn } from "@/lib/utils"
import { GLASS_PANEL } from "./world"

/** The one way out of the full-screen brain world. */
export function BrainExitButton({
  onClick,
  className,
}: {
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Exit the brain"
      title="Exit the brain"
      className={cn(
        GLASS_PANEL,
        "inline-flex h-12 shrink-0 items-center gap-2 px-4 text-sm font-bold text-foreground transition-colors hover:bg-background/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
        className
      )}
    >
      <LogOut className="h-4 w-4" aria-hidden />
      Exit
    </button>
  )
}
