import { useEffect, useRef, useState } from "react"
import { Minus, Palette, Plus, RotateCcw } from "lucide-react"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"

const POSITION_KEY = "kaizen-floating-clock-position"
const SIZE_KEY = "kaizen-floating-clock-size"
const APPEARANCE_KEY = "kaizen-floating-clock-appearance"
const DEFAULT_SIZE = 216
const MIN_SIZE = 160
const MAX_SIZE = 280
const EDGE_GAP = 12
const DOCK_GAP = 112

type Position = { x: number; y: number }

/* ------------------------------------------------------------------------ */
/* Appearance                                                                 */

type ClockStyle = "analog" | "digital" | "minimal"
type ClockLook = "classic" | "glass" | "aurora" | "midnight" | "bare"
type ClockAccent = "blue" | "violet" | "emerald" | "rose" | "amber"

type Appearance = {
  style: ClockStyle
  look: ClockLook
  accent: ClockAccent
  showSeconds: boolean
  hour12: boolean
  showDate: boolean
}

const DEFAULT_APPEARANCE: Appearance = {
  style: "analog",
  look: "classic",
  accent: "blue",
  showSeconds: true,
  hour12: true,
  showDate: true,
}

const STYLES: { value: ClockStyle; label: string }[] = [
  { value: "analog", label: "Analog" },
  { value: "digital", label: "Digital" },
  { value: "minimal", label: "Minimal" },
]
const LOOKS: { value: ClockLook; label: string; swatch: string }[] = [
  {
    value: "classic",
    label: "Classic",
    swatch: "linear-gradient(135deg,#ffffff,#e8ebf3)",
  },
  {
    value: "glass",
    label: "Glass",
    swatch: "linear-gradient(135deg,#dbe7ff,#f3e8ff)",
  },
  {
    value: "aurora",
    label: "Aurora",
    swatch: "linear-gradient(135deg,#6366f1,#ec4899)",
  },
  {
    value: "midnight",
    label: "Midnight",
    swatch: "linear-gradient(135deg,#111827,#1e1b4b)",
  },
  {
    value: "bare",
    label: "Bare",
    swatch: "repeating-conic-gradient(#d4d7e0 0% 25%, #fff 0% 50%) 0 0/8px 8px",
  },
]
const ACCENTS: { value: ClockAccent; color: string; label: string }[] = [
  { value: "blue", color: "#3b82f6", label: "Blue" },
  { value: "violet", color: "#8b5cf6", label: "Violet" },
  { value: "emerald", color: "#10b981", label: "Emerald" },
  { value: "rose", color: "#f43f5e", label: "Rose" },
  { value: "amber", color: "#f59e0b", label: "Amber" },
]
const accentColor = (accent: ClockAccent) =>
  ACCENTS.find((item) => item.value === accent)?.color ?? ACCENTS[0].color

/** What each look changes: the surface, and whether it forces dark colours. */
const LOOK_STYLE: Record<
  ClockLook,
  { surface: string; forceDark: boolean; ring?: boolean }
> = {
  classic: {
    surface:
      "border border-border/70 bg-card shadow-[0_10px_34px_-12px_rgba(20,24,40,0.22)]",
    forceDark: false,
  },
  glass: {
    surface:
      "border border-white/50 bg-white/40 shadow-[0_12px_40px_-14px_rgba(60,70,120,0.35)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/10 dark:bg-white/[0.06]",
    forceDark: false,
  },
  aurora: {
    surface:
      "border border-white/15 shadow-[0_14px_40px_-12px_rgba(99,102,241,0.55)]",
    forceDark: true,
  },
  midnight: {
    surface:
      "border border-white/10 bg-[#0d1020] shadow-[0_14px_40px_-12px_rgba(0,0,0,0.6)]",
    forceDark: true,
  },
  bare: { surface: "", forceDark: false },
}

const isOneOf = <T extends string>(
  options: { value: T }[],
  value: unknown
): value is T => options.some((option) => option.value === value)

function readAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY)
    if (!raw) return DEFAULT_APPEARANCE
    const saved = JSON.parse(raw) as Partial<Appearance>
    return {
      style: isOneOf(STYLES, saved.style)
        ? saved.style
        : DEFAULT_APPEARANCE.style,
      look: isOneOf(LOOKS, saved.look) ? saved.look : DEFAULT_APPEARANCE.look,
      accent: isOneOf(ACCENTS, saved.accent)
        ? saved.accent
        : DEFAULT_APPEARANCE.accent,
      showSeconds:
        typeof saved.showSeconds === "boolean"
          ? saved.showSeconds
          : DEFAULT_APPEARANCE.showSeconds,
      hour12:
        typeof saved.hour12 === "boolean"
          ? saved.hour12
          : DEFAULT_APPEARANCE.hour12,
      showDate:
        typeof saved.showDate === "boolean"
          ? saved.showDate
          : DEFAULT_APPEARANCE.showDate,
    }
  } catch {
    return DEFAULT_APPEARANCE
  }
}

/* ------------------------------------------------------------------------ */
/* Size and position                                                          */

function readSize(): number {
  if (typeof window === "undefined") return DEFAULT_SIZE
  try {
    const saved = Number(localStorage.getItem(SIZE_KEY))
    return Number.isFinite(saved) && saved >= MIN_SIZE && saved <= MAX_SIZE
      ? saved
      : DEFAULT_SIZE
  } catch {
    return DEFAULT_SIZE
  }
}

function defaultPosition(size: number): Position {
  if (typeof window === "undefined") return { x: 0, y: 0 }
  return {
    x: Math.max(EDGE_GAP, window.innerWidth - size - EDGE_GAP),
    y: Math.max(EDGE_GAP, window.innerHeight - size - DOCK_GAP),
  }
}

function clampPosition(position: Position, size: number): Position {
  if (typeof window === "undefined") return position
  return {
    x: Math.min(
      Math.max(EDGE_GAP, position.x),
      Math.max(EDGE_GAP, window.innerWidth - size - EDGE_GAP)
    ),
    y: Math.min(
      Math.max(EDGE_GAP, position.y),
      Math.max(EDGE_GAP, window.innerHeight - size - EDGE_GAP)
    ),
  }
}

function readPosition(size: number): Position {
  if (typeof window === "undefined") return { x: 0, y: 0 }
  try {
    const saved = localStorage.getItem(POSITION_KEY)
    if (saved) {
      const parsed = JSON.parse(saved) as Position
      if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y))
        return clampPosition(parsed, size)
    }
  } catch {
    // Fall back to the default position when saved state is unavailable.
  }
  return defaultPosition(size)
}

/* ------------------------------------------------------------------------ */
/* Faces                                                                      */

function AnalogDial({
  now,
  size,
  accent,
  showSeconds,
}: {
  now: Date
  size: number
  accent: string
  showSeconds: boolean
}) {
  const seconds = now.getSeconds()
  const minutes = now.getMinutes() + seconds / 60
  const hours = (now.getHours() % 12) + minutes / 60
  const dialSize = Math.round(size * 0.49)
  const radius = dialSize * 0.44
  const handStyle = (
    angle: number,
    length: number,
    width: number
  ): React.CSSProperties => ({
    position: "absolute",
    left: "50%",
    top: "50%",
    width,
    height: length,
    borderRadius: 999,
    transform: `translate(-50%, -100%) rotate(${angle}deg)`,
    transformOrigin: "50% 100%",
  })

  return (
    <div
      aria-label={now.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })}
      className="relative shrink-0 rounded-full border border-border/70 bg-background/80 shadow-[inset_0_2px_6px_rgba(0,0,0,0.06)]"
      style={{ width: dialSize, height: dialSize }}
    >
      {Array.from({ length: 60 }, (_, index) => {
        const major = index % 5 === 0
        return (
          <span
            key={index}
            className={`absolute top-1/2 left-1/2 rounded-full ${major ? "bg-foreground/65" : "bg-muted-foreground/35"}`}
            style={{
              width: major ? 1.5 : 1,
              height: major
                ? Math.max(4, dialSize * 0.055)
                : Math.max(2, dialSize * 0.02),
              transform: `translate(-50%, -50%) rotate(${index * 6}deg) translateY(-${radius}px)`,
            }}
          />
        )
      })}
      <span
        className="absolute top-1/2 left-1/2 rounded-full bg-foreground"
        style={handStyle(
          hours * 30,
          dialSize * 0.27,
          Math.max(2.5, dialSize * 0.028)
        )}
      />
      <span
        className="absolute top-1/2 left-1/2 rounded-full bg-foreground/75"
        style={handStyle(
          minutes * 6,
          dialSize * 0.36,
          Math.max(1.5, dialSize * 0.019)
        )}
      />
      {showSeconds && (
        <span
          className="absolute top-1/2 left-1/2 rounded-full"
          style={{
            ...handStyle(seconds * 6, dialSize * 0.4, 1),
            backgroundColor: accent,
          }}
        />
      )}
      <span
        className="absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow-sm"
        style={{ backgroundColor: accent }}
      />
    </div>
  )
}

/** How far through the day we are, 0..1. */
const dayProgress = (now: Date) =>
  (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400

function formatClock(now: Date, appearance: Appearance) {
  const text = now.toLocaleTimeString([], {
    hour: appearance.hour12 ? "numeric" : "2-digit",
    minute: "2-digit",
    second: appearance.showSeconds ? "2-digit" : undefined,
    hour12: appearance.hour12,
  })
  if (!appearance.hour12) return { time: text, period: "" }
  const [time, period = ""] = text.split(/\s+/)
  return { time, period }
}

/* ------------------------------------------------------------------------ */
/* Appearance picker                                                          */

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <div className="flex rounded-lg bg-muted p-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex-1 rounded-md px-2 py-1.5 text-xs font-semibold transition-all",
              value === option.value
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-xs font-semibold hover:bg-muted/60"
    >
      <span>{label}</span>
      <span
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          checked ? "bg-primary" : "bg-muted-foreground/30"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all",
            checked ? "left-[18px]" : "left-0.5"
          )}
        />
      </span>
    </button>
  )
}

function AppearancePicker({
  appearance,
  onChange,
  onReset,
}: {
  appearance: Appearance
  onChange: (patch: Partial<Appearance>) => void
  onReset: () => void
}) {
  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold">Clock appearance</h3>
        <button
          type="button"
          onClick={onReset}
          className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
        >
          Reset
        </button>
      </div>
      <Segmented
        label="Face"
        value={appearance.style}
        options={STYLES}
        onChange={(style) => onChange({ style })}
      />
      <div>
        <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Look
        </p>
        <div className="grid grid-cols-5 gap-1.5">
          {LOOKS.map((look) => (
            <button
              key={look.value}
              type="button"
              aria-pressed={appearance.look === look.value}
              onClick={() => onChange({ look: look.value })}
              className="group flex flex-col items-center gap-1"
            >
              <span
                className={cn(
                  "h-9 w-full rounded-lg border border-border/70 transition-all group-hover:scale-105",
                  appearance.look === look.value &&
                    "ring-2 ring-primary ring-offset-2 ring-offset-popover"
                )}
                style={{ background: look.swatch }}
              />
              <span className="text-[10px] font-semibold text-muted-foreground">
                {look.label}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          Accent
        </p>
        <div className="flex gap-2">
          {ACCENTS.map((accent) => (
            <button
              key={accent.value}
              type="button"
              aria-label={accent.label}
              aria-pressed={appearance.accent === accent.value}
              onClick={() => onChange({ accent: accent.value })}
              className={cn(
                "h-7 w-7 rounded-full transition-transform hover:scale-110",
                appearance.accent === accent.value &&
                  "ring-2 ring-foreground/70 ring-offset-2 ring-offset-popover"
              )}
              style={{ backgroundColor: accent.color }}
            />
          ))}
        </div>
      </div>
      <div className="space-y-0.5 border-t border-border/60 pt-2.5">
        <Toggle
          label="Show seconds"
          checked={appearance.showSeconds}
          onChange={(showSeconds) => onChange({ showSeconds })}
        />
        <Toggle
          label="12-hour time"
          checked={appearance.hour12}
          onChange={(hour12) => onChange({ hour12 })}
        />
        <Toggle
          label="Show date"
          checked={appearance.showDate}
          onChange={(showDate) => onChange({ showDate })}
        />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------ */

export function FloatingClock() {
  const { settings } = useWorkspace()
  const [isMobile, setIsMobile] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 767px)").matches
  )
  const [now, setNow] = useState(() => new Date())
  const [size, setSize] = useState(readSize)
  const [appearance, setAppearance] = useState<Appearance>(readAppearance)
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 1024 : window.innerWidth,
    height: typeof window === "undefined" ? 768 : window.innerHeight,
  }))
  const effectiveSize = Math.max(
    MIN_SIZE,
    Math.min(
      size,
      viewport.width - EDGE_GAP * 2,
      viewport.height - EDGE_GAP * 2
    )
  )
  const [position, setPosition] = useState<Position>(() =>
    readPosition(readSize())
  )
  const dragOffset = useRef<Position | null>(null)

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)")
    const updateDevice = () => setIsMobile(media.matches)
    media.addEventListener("change", updateDevice)
    return () => media.removeEventListener("change", updateDevice)
  }, [])

  useEffect(() => {
    // Without seconds on screen there is no need to wake up every second.
    const needsSeconds =
      appearance.showSeconds || appearance.style === "digital"
    const timer = window.setInterval(
      () => setNow(new Date()),
      needsSeconds ? 1000 : 10000
    )
    return () => window.clearInterval(timer)
  }, [appearance.showSeconds, appearance.style])

  useEffect(() => {
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify(position))
    } catch {
      // The clock remains movable when storage is unavailable.
    }
  }, [position])

  useEffect(() => {
    try {
      localStorage.setItem(SIZE_KEY, String(size))
    } catch {
      // Size remains adjustable for the current session.
    }
  }, [size])

  useEffect(() => {
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance))
    } catch {
      // Appearance still applies for the current session.
    }
  }, [appearance])

  useEffect(() => {
    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }
    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])

  // Re-clamp the position whenever the effective size changes (including the
  // first render), adjusting state during render instead of in an effect.
  const [clampedForSize, setClampedForSize] = useState<number | null>(null)
  if (clampedForSize !== effectiveSize) {
    setClampedForSize(effectiveSize)
    setPosition((current) => clampPosition(current, effectiveSize))
  }

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragOffset.current = {
      x: event.clientX - position.x,
      y: event.clientY - position.y,
    }
  }

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOffset.current) return
    setPosition(
      clampPosition(
        {
          x: event.clientX - dragOffset.current.x,
          y: event.clientY - dragOffset.current.y,
        },
        effectiveSize
      )
    )
  }

  const stopDrag = () => {
    dragOffset.current = null
  }
  const adjustSize = (delta: number) => {
    setSize((current) =>
      Math.min(MAX_SIZE, Math.max(MIN_SIZE, current + delta))
    )
  }
  const patchAppearance = (patch: Partial<Appearance>) =>
    setAppearance((current) => ({ ...current, ...patch }))

  const { time, period } = formatClock(now, appearance)
  const compact = effectiveSize < 190
  const accent = accentColor(appearance.accent)
  const look = LOOK_STYLE[appearance.look]
  const dateText = now.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  })
  const clockVisible = isMobile
    ? (settings.dashboard.clockVisibility?.mobile ?? true)
    : (settings.dashboard.clockVisibility?.desktop ?? true)

  if (!clockVisible) return null

  const surfaceStyle: React.CSSProperties =
    appearance.look === "aurora"
      ? {
          background: `radial-gradient(120% 120% at 0% 0%, ${accent} 0%, #4338ca 55%, #1e1b4b 100%)`,
        }
      : appearance.look === "midnight"
        ? {
            backgroundImage: `radial-gradient(90% 70% at 85% 0%, ${accent}33, transparent 60%)`,
          }
        : {}

  const timeSize =
    appearance.style === "digital"
      ? Math.min(46, effectiveSize * (appearance.showSeconds ? 0.19 : 0.24))
      : appearance.style === "minimal"
        ? Math.min(54, effectiveSize * (appearance.showSeconds ? 0.2 : 0.27))
        : compact
          ? 22
          : Math.min(30, effectiveSize * 0.14)

  const quietHeader =
    appearance.style === "minimal" || appearance.look === "bare"

  return (
    <section data-tour="clock"
      aria-label="Floating clock"
      className={cn(
        "group/clock fixed z-[45] flex flex-col items-center rounded-[26px] text-card-foreground transition-[box-shadow,background-color] duration-300",
        look.surface,
        look.forceDark && "dark text-foreground"
      )}
      style={{
        left: position.x,
        top: position.y,
        width: effectiveSize,
        height: effectiveSize,
        paddingBottom: compact ? 8 : 12,
        ...surfaceStyle,
      }}
    >
      <div
        className="flex w-full shrink-0 cursor-grab touch-none items-center justify-between px-3 pt-3 pb-2 text-muted-foreground active:cursor-grabbing"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        role="button"
        tabIndex={0}
        aria-label="Move clock. Use arrow keys to reposition."
        title="Drag to move"
        onKeyDown={(event) => {
          const step = event.shiftKey ? 20 : 5
          if (event.key === "ArrowLeft")
            setPosition((p) =>
              clampPosition({ ...p, x: p.x - step }, effectiveSize)
            )
          if (event.key === "ArrowRight")
            setPosition((p) =>
              clampPosition({ ...p, x: p.x + step }, effectiveSize)
            )
          if (event.key === "ArrowUp")
            setPosition((p) =>
              clampPosition({ ...p, y: p.y - step }, effectiveSize)
            )
          if (event.key === "ArrowDown")
            setPosition((p) =>
              clampPosition({ ...p, y: p.y + step }, effectiveSize)
            )
        }}
      >
        <span className="h-1 w-7 rounded-full bg-muted-foreground/25" />
        <div
          className={cn(
            "flex items-center gap-0.5 transition-opacity",
            quietHeader &&
              "opacity-0 group-focus-within/clock:opacity-100 group-hover/clock:opacity-100"
          )}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Change clock appearance"
                title="Appearance"
                className="rounded-md p-1 transition-colors hover:bg-muted/70"
              >
                <Palette className="h-3 w-3" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="top"
              className="w-72 rounded-2xl p-4"
            >
              <AppearancePicker
                appearance={appearance}
                onChange={patchAppearance}
                onReset={() => setAppearance(DEFAULT_APPEARANCE)}
              />
            </PopoverContent>
          </Popover>
          <button
            type="button"
            aria-label="Decrease clock size"
            title="Make smaller"
            disabled={size <= MIN_SIZE}
            onClick={() => adjustSize(-12)}
            className="rounded-md p-1 transition-colors hover:bg-muted/70 disabled:opacity-30"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            aria-label="Increase clock size"
            title="Make larger"
            disabled={size >= MAX_SIZE}
            onClick={() => adjustSize(12)}
            className="rounded-md p-1 transition-colors hover:bg-muted/70 disabled:opacity-30"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            type="button"
            aria-label="Reset clock size and position"
            title="Reset size and position"
            onClick={() => {
              setSize(DEFAULT_SIZE)
              setPosition(defaultPosition(DEFAULT_SIZE))
            }}
            className="rounded-md p-1 transition-colors hover:bg-muted/70"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {appearance.style === "analog" && (
        <AnalogDial
          now={now}
          size={effectiveSize}
          accent={accent}
          showSeconds={appearance.showSeconds}
        />
      )}

      <div
        className={cn(
          "flex min-h-0 flex-col items-center px-2 text-center",
          appearance.style === "analog"
            ? "mt-auto justify-center pt-2"
            : "my-auto justify-center"
        )}
      >
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <time
            dateTime={now.toISOString()}
            className={cn(
              "leading-none tabular-nums",
              appearance.style === "analog"
                ? "font-medium tracking-[-0.075em]"
                : "font-semibold tracking-[-0.045em]"
            )}
            style={{ fontSize: timeSize }}
          >
            {time}
          </time>
          {period && (
            <span className="text-[10px] font-semibold tracking-wide text-muted-foreground">
              {period}
            </span>
          )}
        </div>
        {appearance.showDate && (
          <p className="mt-1.5 text-[10px] font-medium text-muted-foreground">
            {dateText}
          </p>
        )}
        {appearance.style === "digital" && (
          <div
            className="mt-3 h-1 rounded-full bg-muted-foreground/20"
            style={{ width: Math.min(effectiveSize * 0.6, 140) }}
            role="img"
            aria-label={`${Math.round(dayProgress(now) * 100)}% of the day has passed`}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${dayProgress(now) * 100}%`,
                backgroundColor: accent,
              }}
            />
          </div>
        )}
      </div>
    </section>
  )
}
