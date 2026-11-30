import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  Activity,
  Flame,
  X,
  Snowflake, // Added Snowflake icon for the streak freeze
} from "lucide-react"
import { useTracker } from "@/hooks/useTracker"
import { useCircleStatsSync } from "@/hooks/useCircles"
import { ErrorBoundary } from "@/components/shared/ErrorBoundary"
import { useToday } from "@/hooks/useToday"
import { useAuth } from "@/contexts/AuthContext"
import { computeShareStats } from "@/lib/circles"
import { subDays, format } from "date-fns"
import { FloatingMenu } from "../Widgets/FloatingMenu"
import * as Icons from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { StatusWindow } from "../Widgets/StatusWindow"
import { FloatingClock } from "../Widgets/FloatingClock"
import { BrainGraphDialog, BrainLauncher } from "../Brain/BrainLauncher"
import { BrainBoundary } from "../Brain/BrainBoundary"
import { Suspense, lazy, useEffect, useMemo, useState } from "react"
import { DashboardView } from "./DashboardView"
import { useWorkspace } from "@/contexts/WorkspaceContext"
import { OPEN_VIEW_KEY, isCustomView, type ActiveView } from "@/lib/workspace"
import { useSecondBrain } from "@/hooks/useSecondBrain"
import { useWorld } from "@/hooks/useWorld"
import { GuidedTour } from "@/components/shared/Widgets/GuidedTour"
import {
  BRAIN_TOUR_STEPS,
  TOUR_STEPS,
  brainOpenedThisSignIn,
  markBrainOpened,
  markBrainToured,
  markToured,
  wasBrainToured,
  wasToured,
} from "@/lib/tour"
import { WorldReturnBar } from "@/components/shared/Widgets/WorldReturnBar"
import { useBrainShortcuts } from "@/hooks/useBrainShortcuts"
import { BRAIN_OPEN_EVENT, consumePendingOpen, type BrainOpenTarget } from "@/lib/brain/items"

// Heavy views load on demand so the first screen (login / dashboard) stays small.
const DsaSheet = lazy(() => import("../Dsa/DsaSheet").then((m) => ({ default: m.DsaSheet })))
const JournalView = lazy(() => import("./JournalView").then((m) => ({ default: m.JournalView })))
const FinanceView = lazy(() => import("./FinanceView").then((m) => ({ default: m.FinanceView })))
const SystemDesignHub = lazy(() => import("./SystemDesignTracker").then((m) => ({ default: m.SystemDesignHub })))
const NotesTracker = lazy(() => import("../Notes").then((m) => ({ default: m.NotesTracker })))
const WorkoutTracker = lazy(() => import("./WorkoutTracker").then((m) => ({ default: m.WorkoutTracker })))
const PlannerView = lazy(() => import("./PlannerView").then((m) => ({ default: m.PlannerView })))
const CalendarView = lazy(() => import("./CalendarView").then((m) => ({ default: m.CalendarView })))
const TimeAuditView = lazy(() => import("./TimeAuditView").then((m) => ({ default: m.TimeAuditView })))
const LearningChecklistView = lazy(() => import("./LearningChecklistView").then((m) => ({ default: m.LearningChecklistView })))
const HabitTrackerView = lazy(() => import("./HabitTrackerView").then((m) => ({ default: m.HabitTrackerView })))
const CustomPageView = lazy(() => import("./CustomPageView").then((m) => ({ default: m.CustomPageView })))
const BrainWorld = lazy(() => import("../Brain/BrainWorld").then((m) => ({ default: m.BrainWorld })))
const CirclesDialog = lazy(() => import("../Widgets/CirclesDialog").then((m) => ({ default: m.CirclesDialog })))
const OnboardingDialog = lazy(() => import("../Widgets/OnboardingDialog").then((m) => ({ default: m.OnboardingDialog })))
const CommandPalette = lazy(() => import("../Brain/CommandPalette").then((m) => ({ default: m.CommandPalette })))
const QuickCapture = lazy(() => import("../Brain/QuickCapture").then((m) => ({ default: m.QuickCapture })))
const WorkspaceSettings = lazy(() => import("../Widgets/WorkspaceSettings").then((m) => ({ default: m.WorkspaceSettings })))

const NEW_ACCOUNT_DAYS = 7
const onboardedKey = (userId: string) => `kaizen:onboarded:${userId}`

function wasOnboarded(userId: string) {
  try {
    return window.localStorage.getItem(onboardedKey(userId)) !== null
  } catch {
    return false
  }
}

function markOnboarded(userId: string) {
  try {
    window.localStorage.setItem(onboardedKey(userId), new Date().toISOString())
  } catch {
    // Storage blocked: the dialog may show again after a reload, but only
    // while the account is new and has no habits.
  }
}

function ViewFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
      Loading…
    </div>
  )
}

export default function KaizenTracker() {
  const [isStatusOpen, setIsStatusOpen] = useState(false)
  const [isStreaksModalOpen, setIsStreaksModalOpen] = useState(false)
  const [isMultiplayerOpen, setIsMultiplayerOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<"pages" | "dashboard" | "general">("pages")
  const openSettings = (tab: "pages" | "dashboard" | "general" = "pages") => {
    setSettingsTab(tab)
    setIsSettingsOpen(true)
  }
  const [financeInitialTab, setFinanceInitialTab] = useState<"income" | "expenses" | "courses">("expenses")
  const { isLoading: isWorkspaceLoading, isPageVisible, customPages, visiblePages } = useWorkspace()
  const { user } = useAuth()
  const { world, setWorld } = useWorld()

  // Second Brain: search palette (Ctrl/Cmd+K), quick capture, graph. When the
  // suite is switched off none of it renders or binds keys.
  const { enabled: secondBrain } = useSecondBrain()
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)
  const [isCaptureOpen, setIsCaptureOpen] = useState(false)
  const [isGraphOpen, setIsGraphOpen] = useState(false)
  // The dialogs download on first use (or shortly after start-up), not before.
  const [paletteMounted, setPaletteMounted] = useState(false)
  const [captureMounted, setCaptureMounted] = useState(false)
  if (!secondBrain && (isPaletteOpen || isCaptureOpen || isGraphOpen)) {
    setIsPaletteOpen(false)
    setIsCaptureOpen(false)
    setIsGraphOpen(false)
  }
  const openCapture = () => {
    setCaptureMounted(true)
    setIsPaletteOpen(false)
    setIsCaptureOpen(true)
  }
  const openSearch = () => {
    setPaletteMounted(true)
    setIsCaptureOpen(false)
    setIsPaletteOpen(true)
  }
  const toggleSearch = () => {
    if (isPaletteOpen) setIsPaletteOpen(false)
    else openSearch()
  }
  useBrainShortcuts({ enabled: secondBrain, onToggleSearch: toggleSearch, onCapture: openCapture })

  useEffect(() => {
    if (!secondBrain) return
    const id = window.setTimeout(() => {
      void import("../Brain/CommandPalette").catch(() => {})
      void import("../Brain/QuickCapture").catch(() => {})
    }, 4000)
    return () => window.clearTimeout(id)
  }, [secondBrain])

  const {
    habits,
    logs,
    miniLogs,
    habitUpgradeNeeded,
    currentWeekStart,
    isLoading,
    toggleHabit,
    nextWeek,
    prevWeek,
    checksThisWeek,
    weekCompletionPct,
    currentWeekDays,
    addHabit,
    updateHabit,
    deleteHabit,
    sundayReview,
    setSundayReview,
    saveWeeklyReview,
    isSavingReview,
    activeView,
    setActiveView,
    playerStats,
    dsaData,
    dsaCompleted,
  } = useTracker()

  // Start of the current local day; changes at midnight so streaks and the
  // weekly circle summary roll over without a reload.
  const today = useToday()

  // NEW LOGIC: Advanced streak calculator with 21-day Streak Freeze
  const getHabitStreakDetails = (habitId: string) => {
    let streak = 0
    let freezeUsed = false
    let frozenDateStr: string | null = null // Track the exact frozen date
    let currentDate = today

    // 1. Grace period: Check if today is logged
    let dateStr = format(currentDate, "yyyy-MM-dd")
    if (!logs[`${habitId}-${dateStr}`]) {
      currentDate = subDays(currentDate, 1)
    }

    // 2. Iterate backward through history
    while (true) {
      dateStr = format(currentDate, "yyyy-MM-dd")
      if (logs[`${habitId}-${dateStr}`]) {
        streak++
        currentDate = subDays(currentDate, 1)
      } else {
        // Missed a day! Can we apply a Streak Freeze?
        if (!freezeUsed) {
          let tempDate = subDays(currentDate, 1)
          let historicalStreak = 0

          // Calculate the historical contiguous streak BEFORE this missed day
          while (true) {
            const tempStr = format(tempDate, "yyyy-MM-dd")
            if (logs[`${habitId}-${tempStr}`]) {
              historicalStreak++
              tempDate = subDays(tempDate, 1)
            } else {
              break
            }
          }

          // If the user maintained at least a 21-day streak, trigger the freeze for 1 day
          if (historicalStreak >= 21) {
            freezeUsed = true
            frozenDateStr = dateStr // Remember which date was saved by the freeze
            streak += historicalStreak // Bridge the streak
            currentDate = tempDate // Skip past the historical streak
          } else {
            break // Not enough days maintained for a freeze; streak breaks
          }
        } else {
          break // Missed multiple days, or freeze already consumed
        }
      }
    }

    return { streak, freezeUsed, frozenDateStr }
  }

  // Wrapper helper to keep the sort logic working simply
  const getHabitStreak = (habitId: string) =>
    getHabitStreakDetails(habitId).streak

  // Calculate the Highest Active Streak for the KPI Card
  const highestActiveStreak =
    habits.filter((h) => !h.is_archived).length > 0
      ? Math.max(
          ...habits
            .filter((h) => !h.is_archived)
            .map((h) => getHabitStreak(h.id))
        )
      : 0

  // The weekly summary friends see in your circles. Rebuilt only when its inputs change.
  const circleStats = useMemo(
    () =>
      isLoading
        ? null
        : computeShareStats({
            habits,
            logs,
            streak: highestActiveStreak,
            level: playerStats?.level,
            today,
          }),
    [isLoading, habits, logs, highestActiveStreak, playerStats?.level, today]
  )
  useCircleStatsSync(circleStats)

  // First-run walkthrough: only for brand-new accounts (created in the last
  // week) that have loaded and have no habits, and only until finished or
  // skipped. Once it has started it stays open even as habits get added.
  const userId = user?.id
  const createdAt = user?.created_at
  const [startedFor, setStartedFor] = useState<string | null>(null)
  const [finishedFor, setFinishedFor] = useState<string | null>(null)
  const isNewAccount = useMemo(() => {
    const created = createdAt ? new Date(createdAt).getTime() : NaN
    return Number.isFinite(created) && new Date().getTime() - created < NEW_ACCOUNT_DAYS * 86_400_000
  }, [createdAt])
  if (
    startedFor !== userId &&
    userId &&
    isNewAccount &&
    !isLoading &&
    !isWorkspaceLoading &&
    habits.length === 0 &&
    finishedFor !== userId &&
    !wasOnboarded(userId)
  ) {
    setStartedFor(userId)
  }
  const showOnboarding = Boolean(userId) && startedFor === userId && finishedFor !== userId

  // Guided tour: offered once per account, after onboarding and when nothing else
  // is open; replayable from Customize > General.
  const [tourOpen, setTourOpen] = useState(false)
  const nothingOpen = !(isSettingsOpen || isMultiplayerOpen || isStreaksModalOpen || isStatusOpen || isPaletteOpen || isCaptureOpen || isGraphOpen)
  useEffect(() => {
    if (!userId || isLoading || isWorkspaceLoading || showOnboarding || world || tourOpen || !nothingOpen) return
    if (activeView !== "dashboard" || wasToured(userId)) return
    const id = window.setTimeout(() => setTourOpen(true), 1800)
    return () => window.clearTimeout(id)
  }, [userId, isLoading, isWorkspaceLoading, showOnboarding, world, tourOpen, nothingOpen, activeView])
  const closeTour = () => {
    setTourOpen(false)
    if (userId) markToured(userId)
  }
  const startTour = () => {
    setIsSettingsOpen(false)
    setActiveView("dashboard")
    window.setTimeout(() => setTourOpen(true), 450)
  }
  const finishOnboarding = () => {
    if (userId) {
      markOnboarded(userId)
      setFinishedFor(userId)
    }
  }

  // Notifications ask for a page (e.g. "Open planner") through a window event.
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const view = (event as CustomEvent<string>).detail
      if (view === "dashboard" || isPageVisible(view)) setActiveView(view as typeof activeView)
    }
    window.addEventListener("kaizen:navigate", onNavigate)
    return () => window.removeEventListener("kaizen:navigate", onNavigate)
  }, [isPageVisible, setActiveView])

  // Something from the Second Brain (search, related items) asked to be opened:
  // go to its page; the page picks the item up with consumePendingOpen().
  useEffect(() => {
    if (!secondBrain) return
    const onOpen = (event: Event) => {
      const { view, kind } = (event as CustomEvent<BrainOpenTarget>).detail
      setIsGraphOpen(false)
      if (view === "dashboard" || isPageVisible(view)) {
        setActiveView(view)
      } else {
        // The page is hidden or gone: don't leave the request waiting for a later visit.
        consumePendingOpen(kind)
        setActiveView("dashboard")
      }
    }
    window.addEventListener(BRAIN_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(BRAIN_OPEN_EVENT, onOpen)
  }, [secondBrain, isPageVisible, setActiveView])

  // The immersive brain replaces the dock: switching it on, or arriving with
  // it on, opens it; switching it off goes back to the dashboard. Leaving it
  // switches it off until it is chosen again.
  const worldView: ActiveView | null = world === "brain" ? "brain" : null
  const inWorldView = worldView !== null && activeView === worldView
  const [seenWorld, setSeenWorld] = useState<typeof world>(null)
  if (!isWorkspaceLoading && seenWorld !== world) {
    setSeenWorld(world)
    if (worldView) setActiveView(worldView)
    else if (activeView === "brain") setActiveView("dashboard")
  }
  const exitWorld = () => {
    setActiveView("dashboard")
    void setWorld(null)
  }

  // The brain opens by itself once per sign-in (when Second Brain is on and
  // nothing like first-run onboarding is in the way). Exiting closes it until
  // the next sign-in or until the user opens it again.
  const signIn = user?.last_sign_in_at
  useEffect(() => {
    if (!userId || isLoading || isWorkspaceLoading || showOnboarding || !secondBrain) return
    if (brainOpenedThisSignIn(userId, signIn)) return
    markBrainOpened(userId, signIn)
    if (world !== "brain") void setWorld("brain")
  }, [userId, signIn, isLoading, isWorkspaceLoading, showOnboarding, secondBrain, world, setWorld])

  // The brain's own tour: once per account the first time it is open, and
  // replayable from the "?" in its toolbar. It waits for the toolbar to exist
  // so every step has something to point at.
  const [brainTourOpen, setBrainTourOpen] = useState(false)
  useEffect(() => {
    if (!userId || !inWorldView || brainTourOpen || !nothingOpen || wasBrainToured(userId)) return
    let tries = 0
    const id = window.setInterval(() => {
      tries += 1
      if (document.querySelector('[data-tour="brain-tools"]')) {
        window.clearInterval(id)
        window.setTimeout(() => setBrainTourOpen(true), 700)
      } else if (tries > 40) window.clearInterval(id)
    }, 500)
    return () => window.clearInterval(id)
  }, [userId, inWorldView, brainTourOpen, nothingOpen])
  const closeBrainTour = () => {
    setBrainTourOpen(false)
    if (userId) markBrainToured(userId)
  }
  const openExplore = () => {
    if (world === "brain") setActiveView("brain")
    else setIsGraphOpen(true)
  }

  // Open a page requested before we got here (e.g. a shared page just saved to this workspace).
  useEffect(() => {
    if (isWorkspaceLoading) return
    const pending = sessionStorage.getItem(OPEN_VIEW_KEY)
    if (!pending) return
    sessionStorage.removeItem(OPEN_VIEW_KEY)
    if (isPageVisible(pending)) setActiveView(pending as typeof activeView)
  }, [isWorkspaceLoading, isPageVisible, setActiveView])

  // If the current page gets hidden or deleted, fall back to the dashboard.
  useEffect(() => {
    if (!isWorkspaceLoading && !isPageVisible(activeView)) setActiveView("dashboard")
  }, [isWorkspaceLoading, isPageVisible, activeView, setActiveView])

  // The browser tab carries the page name now that there is no top bar.
  const pageTitle =
    activeView === "dashboard" ? "Dashboard" : activeView === "brain" ? "Second Brain" : (visiblePages.find((page) => page.id === activeView)?.label ?? "Kaizen")
  useEffect(() => {
    document.title = pageTitle === "Kaizen" ? "Kaizen" : `${pageTitle} · Kaizen`
    return () => {
      document.title = "Kaizen"
    }
  }, [pageTitle])

  const renderContent = () => {
    if (isCustomView(activeView)) {
      const page = customPages.find((item) => `custom:${item.id}` === activeView)
      if (page) return <div className="kaizen-page kaizen-page--custom"><CustomPageView key={page.id} page={page} onOpenSettings={() => openSettings()} /></div>
    }
    if (activeView === "brain") {
      return <BrainWorld onNavigate={setActiveView} onExit={exitWorld} onStartTour={() => setBrainTourOpen(true)} />
    }
    if (activeView === "habits") {
      return <div className="kaizen-page kaizen-page--habits"><HabitTrackerView habits={habits} logs={logs} miniLogs={miniLogs} habitUpgradeNeeded={habitUpgradeNeeded} currentWeekStart={currentWeekStart} isLoading={isLoading} toggleHabit={toggleHabit} nextWeek={nextWeek} prevWeek={prevWeek} checksThisWeek={checksThisWeek} weekCompletionPct={weekCompletionPct} currentWeekDays={currentWeekDays} addHabit={addHabit} updateHabit={updateHabit} deleteHabit={deleteHabit} sundayReview={sundayReview} setSundayReview={setSundayReview} saveWeeklyReview={saveWeeklyReview} isSavingReview={isSavingReview} getHabitStreakDetails={getHabitStreakDetails} highestActiveStreak={highestActiveStreak} onOpenStatus={() => setIsStatusOpen(true)} onOpenMultiplayer={() => setIsMultiplayerOpen(true)} onOpenStreaks={() => setIsStreaksModalOpen(true)} /></div>
    }
    if (activeView === "dsa") {
      return <div className="kaizen-page kaizen-page--dsa"><DsaSheet /></div>
    }
    if (activeView === "journal") {
      return <div className="kaizen-page kaizen-page--journal"><JournalView onBack={() => setActiveView("dashboard")} /></div>
    }
    if (activeView === "finance") {
      return <div className="kaizen-page kaizen-page--finance"><FinanceView initialTab={financeInitialTab} /></div>
    }
    if (activeView === "system-design") {
      return <div className="kaizen-page kaizen-page--system-design"><SystemDesignHub onBack={() => setActiveView("dashboard")} /></div>
    }
    if (activeView === "notes") {
      return <div className="kaizen-page kaizen-page--notes"><NotesTracker /></div>
    }
    if (activeView === "workout-tracker") {
      return <div className="kaizen-page kaizen-page--workout"><WorkoutTracker onBack={() => setActiveView("dashboard")} /></div>
    }
    if (activeView === "planner") {
      return <div className="kaizen-page kaizen-page--planner"><PlannerView /></div>
    }
    if (activeView === "calendar") {
      return <div className="kaizen-page kaizen-page--calendar"><CalendarView /></div>
    }
    if (activeView === "time-audit") {
      return <div className="kaizen-page kaizen-page--time-audit"><TimeAuditView onBack={() => setActiveView("dashboard")} /></div>
    }
    if (activeView === "learning-checklist") {
      return <div className="kaizen-page kaizen-page--learning"><LearningChecklistView /></div>
    }

    return (
      <DashboardView
        habits={habits}
        logs={logs}
        toggleHabit={toggleHabit}
        highestActiveStreak={highestActiveStreak}
        dsaData={dsaData}
        dsaCompleted={dsaCompleted}
        setActiveView={setActiveView}
        onOpenStatus={() => setIsStatusOpen(true)}
        onOpenSettings={openSettings}
        onOpenFinanceTab={(tab) => { setFinanceInitialTab(tab); setActiveView("finance") }}
      />
    )
  }

  return (
    <div className="relative min-h-screen bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-muted/20 via-background to-background">

      <StatusWindow
        isOpen={isStatusOpen}
        onClose={() => setIsStatusOpen(false)}
        stats={playerStats}
      />

      {isMultiplayerOpen && (
        <Suspense fallback={null}>
          <CirclesDialog
            open={isMultiplayerOpen}
            onOpenChange={setIsMultiplayerOpen}
            stats={circleStats}
          />
        </Suspense>
      )}

      {/* Habit Streaks Modal WITH FREEZE INDICATORS */}
      {isStreaksModalOpen && (
        <div className="fixed inset-0 z-50 flex animate-in items-center justify-center bg-background/80 p-4 backdrop-blur-sm duration-200 fade-in">
          <Card className="relative w-full max-w-md overflow-hidden border-border/50 bg-card/95 shadow-xl backdrop-blur-md">
            <CardHeader className="border-b border-border/20 pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-lg font-bold">
                  <Flame className="h-5 w-5 text-orange-500" />
                  Active Streaks
                </CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsStreaksModalOpen(false)}
                  className="h-8 w-8 rounded-full hover:bg-muted"
                >
                  <X className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="max-h-[60vh] space-y-3 overflow-y-auto p-4">
                {habits
                  .filter((h) => !h.is_archived)
                  .sort((a, b) => getHabitStreak(b.id) - getHabitStreak(a.id))
                  .map((habit) => {
                    const { streak, freezeUsed } = getHabitStreakDetails(
                      habit.id
                    )
                    const IconComponent =
                      (Icons as unknown as Record<string, LucideIcon | undefined>)[habit.icon_name] || Activity

                    return (
                      <div
                        key={habit.id}
                        className="flex flex-col gap-2 rounded-xl border border-border/30 bg-muted/20 p-3 transition-colors hover:bg-muted/40"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="rounded-lg border border-border/50 bg-background p-2 text-foreground/80 shadow-sm">
                              <IconComponent className="h-4 w-4" />
                            </div>
                            <span className="text-sm font-semibold">
                              {habit.title}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {/* Streak Freeze Indicator Badge */}
                            {freezeUsed && (
                              <div
                                className="flex items-center gap-1 rounded-full border border-blue-500/20 bg-blue-500/10 px-2 py-1"
                                title="A Streak Freeze was automatically applied to save this streak."
                              >
                                <Snowflake className="h-3.5 w-3.5 text-blue-500" />
                                <span className="text-[10px] font-bold text-blue-600 uppercase dark:text-blue-400">
                                  Frozen
                                </span>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 rounded-full border border-orange-500/20 bg-orange-500/10 px-3 py-1">
                              <Flame className="h-3.5 w-3.5 text-orange-500" />
                              <span className="text-xs font-bold text-orange-600 dark:text-orange-400">
                                {streak} {streak === 1 ? "Day" : "Days"}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })}

                {habits.filter((h) => !h.is_archived).length === 0 && (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No active habits to track.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <ErrorBoundary resetKeys={[activeView]}>
        <Suspense fallback={<ViewFallback />}>{renderContent()}</Suspense>
      </ErrorBoundary>

      <Suspense fallback={null}>
        <WorkspaceSettings
          key={`${settingsTab}-${isSettingsOpen}`}
          isOpen={isSettingsOpen}
          initialTab={settingsTab}
          onClose={() => setIsSettingsOpen(false)}
          onOpenPage={setActiveView}
          onStartTour={startTour}
        />
      </Suspense>

      {tourOpen && <GuidedTour steps={TOUR_STEPS} onClose={closeTour} />}
      {brainTourOpen && inWorldView && <GuidedTour steps={BRAIN_TOUR_STEPS} onClose={closeBrainTour} />}

      {showOnboarding && (
        <Suspense fallback={null}>
          <OnboardingDialog
            open
            onFinish={finishOnboarding}
            addHabit={addHabit}
            isPageVisible={isPageVisible}
            onNavigate={setActiveView}
            onOpenCircles={() => setIsMultiplayerOpen(true)}
            onOpenSettings={() => openSettings()}
          />
        </Suspense>
      )}

      {!inWorldView && <FloatingClock />}

      {secondBrain && (
        <>
          {!world && (
            <BrainLauncher
              onCapture={openCapture}
              onSearch={openSearch}
              onExplore={openExplore}
            />
          )}
          <BrainGraphDialog
            open={isGraphOpen}
            onOpenChange={setIsGraphOpen}
            onNavigate={setActiveView}
          />
          {paletteMounted && (
            <BrainBoundary label="Search">
              <Suspense fallback={null}>
                <CommandPalette
                  open={isPaletteOpen}
                  onOpenChange={setIsPaletteOpen}
                  onNavigate={(view: ActiveView) => {
                    setIsGraphOpen(false)
                    setActiveView(view)
                  }}
                  onOpenSettings={() => openSettings()}
                  onOpenCircles={() => setIsMultiplayerOpen(true)}
                  onCapture={openCapture}
                  onExplore={openExplore}
                />
              </Suspense>
            </BrainBoundary>
          )}
          {captureMounted && (
            <BrainBoundary label="Quick capture">
              <Suspense fallback={null}>
                <QuickCapture open={isCaptureOpen} onOpenChange={setIsCaptureOpen} />
              </Suspense>
            </BrainBoundary>
          )}
        </>
      )}

      {world ? (
        // In a world the dock is hidden; pages opened from it lead back in, or out.
        !inWorldView && <WorldReturnBar world={world} onBack={() => worldView && setActiveView(worldView)} onExit={exitWorld} />
      ) : (
        <FloatingMenu
          pages={visiblePages}
          activeView={activeView}
          onNavigate={setActiveView}
          onOpenSettings={() => openSettings()}
          onOpenCircles={() => setIsMultiplayerOpen(true)}
        />
      )}
    </div>
  )
}
