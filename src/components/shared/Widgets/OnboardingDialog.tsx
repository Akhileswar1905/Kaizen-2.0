import { useState } from "react"
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  BookOpen,
  CalendarCheck,
  Check,
  Droplets,
  Dumbbell,
  Flower2,
  Loader2,
  NotebookPen,
  PenLine,
  PhoneOff,
  SlidersHorizontal,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import type { Habit } from "@/hooks/useTracker"
import type { ActiveView } from "@/lib/workspace"

type Starter = {
  id: string
  title: string
  description: string
  /** A lucide-react icon name, stored on the habit (the same field the icon picker writes). */
  icon_name: string
  icon: LucideIcon
  /** Tint for the chip in this dialog only; habits themselves have no colour field. */
  tone: string
  target_days: number
}

const STARTERS: Starter[] = [
  { id: "water", title: "Drink water", description: "Start the day hydrated", icon_name: "Droplets", icon: Droplets, tone: "bg-sky-500/15 text-sky-600 dark:text-sky-400", target_days: 7 },
  { id: "read", title: "Read 20 minutes", description: "A little reading, every day", icon_name: "BookOpen", icon: BookOpen, tone: "bg-amber-500/15 text-amber-600 dark:text-amber-400", target_days: 7 },
  { id: "move", title: "Move for 30 minutes", description: "Walk, stretch or work out", icon_name: "Dumbbell", icon: Dumbbell, tone: "bg-rose-500/15 text-rose-600 dark:text-rose-400", target_days: 5 },
  { id: "journal", title: "Journal", description: "A few lines about your day", icon_name: "PenLine", icon: PenLine, tone: "bg-violet-500/15 text-violet-600 dark:text-violet-400", target_days: 7 },
  { id: "meditate", title: "Meditate", description: "A few quiet minutes", icon_name: "Flower2", icon: Flower2, tone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400", target_days: 7 },
  { id: "sleep", title: "Sleep by 11", description: "Protect your rest", icon_name: "BedDouble", icon: BedDouble, tone: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400", target_days: 7 },
  { id: "phone", title: "No phone for first hour", description: "Own your morning", icon_name: "PhoneOff", icon: PhoneOff, tone: "bg-orange-500/15 text-orange-600 dark:text-orange-400", target_days: 7 },
  { id: "plan", title: "Plan tomorrow", description: "Decide tonight, start easy", icon_name: "CalendarCheck", icon: CalendarCheck, tone: "bg-teal-500/15 text-teal-600 dark:text-teal-400", target_days: 7 },
]

const DEFAULT_PICKS = ["water", "read", "move"]
const STEP_COUNT = 3

type Tip = {
  id: string
  icon: LucideIcon
  title: string
  text: string
  /** Built-in page this opens; hidden when the page is turned off. */
  view?: ActiveView
  action?: "circles" | "settings"
}

const TIPS: Tip[] = [
  { id: "habits", icon: Sparkles, title: "Habits", text: "Check in each day and watch streaks build.", view: "habits" },
  { id: "planner", icon: CalendarCheck, title: "Planner", text: "Plan the day's tasks and time blocks.", view: "planner" },
  { id: "notes", icon: NotebookPen, title: "Notes", text: "Capture ideas and keep them organised.", view: "notes" },
  { id: "circles", icon: Users, title: "Circles", text: "Share weekly progress with friends from the menu bar.", action: "circles" },
  { id: "settings", icon: SlidersHorizontal, title: "Make it yours", text: "Choose pages, dashboard widgets and more in Settings.", action: "settings" },
]

type OnboardingDialogProps = {
  open: boolean
  /** Called when the user finishes, skips or closes: record it so the dialog never returns. */
  onFinish: () => void
  /** The tracker's addHabit. */
  addHabit: (habit: Partial<Habit>) => Promise<void> | void
  isPageVisible: (view: string) => boolean
  onNavigate: (view: ActiveView) => void
  onOpenCircles: () => void
  onOpenSettings: () => void
}

/** A short first-run walkthrough for brand-new accounts (see Kaizen.tsx for when it shows). */
export function OnboardingDialog({
  open,
  onFinish,
  addHabit,
  isPageVisible,
  onNavigate,
  onOpenCircles,
  onOpenSettings,
}: OnboardingDialogProps) {
  const [step, setStep] = useState(0)
  const [picked, setPicked] = useState<string[]>(DEFAULT_PICKS)
  const [saving, setSaving] = useState(false)
  // Habits are created once; Back from step 3 must not create them again.
  const [created, setCreated] = useState(false)

  const toggle = (id: string) =>
    setPicked((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )

  const next = async () => {
    if (step === 1 && !created && picked.length > 0) {
      setSaving(true)
      // One after another: each call appends to the habit list.
      for (const starter of STARTERS.filter((item) => picked.includes(item.id))) {
        await addHabit({
          title: starter.title,
          description: starter.description,
          target_days: starter.target_days,
          icon_name: starter.icon_name,
        })
      }
      setCreated(true)
      setSaving(false)
    }
    setStep((current) => Math.min(STEP_COUNT - 1, current + 1))
  }

  const goTo = (tip: Tip) => {
    onFinish()
    if (tip.view) onNavigate(tip.view)
    else if (tip.action === "circles") onOpenCircles()
    else if (tip.action === "settings") onOpenSettings()
  }

  const tips = TIPS.filter((tip) => !tip.view || isPageVisible(tip.view))
  const isLast = step === STEP_COUNT - 1

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onFinish()}>
      <DialogContent className="max-h-[92svh] gap-5 overflow-y-auto sm:max-w-md">
        <div className="flex items-center gap-1.5 pr-7" aria-hidden="true">
          {Array.from({ length: STEP_COUNT }, (_, index) => (
            <span
              key={index}
              className={cn(
                "h-1.5 flex-1 rounded-full bg-muted transition-colors",
                index <= step && "bg-primary"
              )}
            />
          ))}
        </div>

        {step === 0 && (
          <DialogHeader className="items-start gap-3 text-left">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="h-5 w-5" />
            </span>
            <DialogTitle className="text-xl">Welcome to Kaizen</DialogTitle>
            <DialogDescription className="text-sm leading-relaxed">
              Big change comes from small daily wins. Kaizen gives you one calm place for them: habits
              and streaks, a daily planner, notes and journal, finance trackers, projects, and circles
              to share progress with friends.
            </DialogDescription>
            <p className="text-xs text-muted-foreground">This takes about a minute.</p>
          </DialogHeader>
        )}

        {step === 1 && (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="text-xl">Pick a few starter habits</DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                Start small. You can rename, change or remove any of these later.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2" role="group" aria-label="Starter habits">
              {STARTERS.map((starter) => {
                const on = picked.includes(starter.id)
                const Icon = starter.icon
                return (
                  <button
                    key={starter.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    disabled={created}
                    onClick={() => toggle(starter.id)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default",
                      on ? "border-primary bg-primary/5" : "border-border/70 hover:bg-muted/50"
                    )}
                  >
                    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", starter.tone)}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] leading-tight font-semibold">{starter.title}</span>
                    <span
                      className={cn(
                        "flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"
                      )}
                      aria-hidden="true"
                    >
                      {on && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {created
                ? "Your habits are added."
                : picked.length === 0
                  ? "None selected. You can add your own on the Habits page."
                  : `${picked.length} selected`}
            </p>
          </>
        )}

        {step === 2 && (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="text-xl">Where to go next</DialogTitle>
              <DialogDescription className="text-sm leading-relaxed">
                {created ? "Your habits are ready. " : ""}Tap anywhere to jump in, or just close this and explore.
              </DialogDescription>
            </DialogHeader>
            <ul className="grid gap-2">
              {tips.map((tip) => {
                const Icon = tip.icon
                return (
                  <li key={tip.id}>
                    <button
                      type="button"
                      onClick={() => goTo(tip)}
                      className="flex w-full items-center gap-3 rounded-xl border border-border/70 p-3 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{tip.title}</span>
                        <span className="block text-xs leading-snug text-muted-foreground">{tip.text}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <div className="flex items-center justify-between gap-2">
          {isLast ? (
            <Button variant="ghost" size="sm" onClick={() => setStep(1)} disabled={saving}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Back
            </Button>
          ) : step === 0 ? (
            <Button variant="ghost" size="sm" onClick={onFinish}>
              Skip
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setStep((current) => current - 1)} disabled={saving}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Back
            </Button>
          )}
          <div className="flex items-center gap-2">
            {step === 1 && (
              <Button variant="ghost" size="sm" onClick={onFinish} disabled={saving}>
                Skip
              </Button>
            )}
            {isLast ? (
              <Button size="sm" onClick={onFinish}>
                Done
              </Button>
            ) : (
              <Button size="sm" onClick={() => void next()} disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Adding…
                  </>
                ) : step === 1 && !created && picked.length > 0 ? (
                  `Add ${picked.length} and continue`
                ) : (
                  <>
                    Next <ArrowRight className="ml-1 h-4 w-4" />
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default OnboardingDialog
