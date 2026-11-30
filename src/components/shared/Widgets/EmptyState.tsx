import type { LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type EmptyStateProps = {
  icon: LucideIcon
  /** One short line saying what is (not) here. */
  title: string
  /** Optional second line: why it is useful or what to do. */
  description?: string
  /** The primary call to action; it should open the existing add flow. */
  action?: { label: string; onClick: () => void }
  /** Tighter spacing for cards and side panels. */
  compact?: boolean
  className?: string
}

/** A small, consistent "nothing here yet" block: icon, a line of explanation, one action. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "gap-1.5 px-4 py-5" : "gap-2 px-6 py-10",
        className
      )}
    >
      <Icon
        className={cn(
          "text-muted-foreground/60",
          compact ? "h-5 w-5" : "h-7 w-7"
        )}
        aria-hidden="true"
      />
      <p className="text-sm font-semibold">{title}</p>
      {description && (
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action && (
        <Button
          size="sm"
          variant="outline"
          className="mt-1.5 rounded-lg"
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      )}
    </div>
  )
}
