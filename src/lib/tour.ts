import type { TourStep } from "@/components/shared/Widgets/GuidedTour"

/**
 * The guided tour. Each step points at an element carrying the same
 * `data-tour` id; steps whose element is not on screen (a feature switched
 * off, or a control that lives under "More" on a phone) are skipped.
 */
export const TOUR_STEPS: TourStep[] = [
  {
    title: "Welcome to Kaizen",
    body: "A one-minute look around. Use the buttons or the arrow keys to move along, and Esc to skip.",
  },
  {
    target: "quick-actions",
    title: "Quick actions",
    body: "Add a task, log a habit or note an expense in one tap, right from the dashboard.",
    side: "bottom",
  },
  {
    target: "pulse",
    title: "Daily pulse",
    body: "A short read on what needs you today: a streak at risk, overdue tasks, a memory from a year ago. It is part of Second Brain.",
    side: "bottom",
  },
  {
    target: "dock",
    title: "Your dock",
    body: "Every page lives here: habits, finance, notes, planner and more. “More” holds the rest.",
    side: "top",
  },
  {
    target: "circles",
    title: "Circles",
    body: "Share your week with friends and see theirs. Start a circle, or join one with an invite code.",
    side: "top",
  },
  {
    target: "reminders",
    title: "Reminders",
    body: "Your reminders and notifications are collected here.",
    side: "top",
  },
  {
    target: "customize",
    title: "Make it yours",
    body: "Choose which pages show and in what order, build your dashboard, and switch Second Brain features on or off.",
    side: "top",
  },
  {
    target: "brain-fab",
    title: "Second Brain",
    body: "Capture a thought, search everything with Ctrl or Cmd + K, or open the brain to explore how your notes, tasks and habits connect.",
    side: "left",
  },
  {
    target: "clock",
    title: "Floating clock",
    body: "Drag it anywhere, resize it, or change how it looks. Hover over it for its controls.",
    side: "left",
  },
  {
    title: "You are all set",
    body: "You can replay this any time from Customize → General → Take the tour.",
  },
]

const key = (userId: string) => `kaizen:toured:${userId}`

export function wasToured(userId: string) {
  try {
    return window.localStorage.getItem(key(userId)) !== null
  } catch {
    // Storage blocked: never auto-start, so the tour cannot nag on every load.
    return true
  }
}

export function markToured(userId: string) {
  try {
    window.localStorage.setItem(key(userId), new Date().toISOString())
  } catch {
    // Storage blocked: it just will not remember.
  }
}

/** The tour inside the full-screen brain. Same rules as TOUR_STEPS. */
export const BRAIN_TOUR_STEPS: TourStep[] = [
  {
    title: "Welcome to your Second Brain",
    body: "Every note, task, habit, journal entry and expense is a light. Each area of Kaizen is a lobe, and the lines show what connects to what.",
  },
  {
    title: "Look around",
    body: "Drag to turn the brain, scroll or pinch to zoom, and click a light to focus it. Its neighbours stay bright and everything else fades.",
  },
  {
    target: "brain-search",
    title: "Find anything",
    body: "Type to dim everything that does not match, then pick a result to fly straight to it. From a focused item you can open its page.",
    side: "bottom",
  },
  {
    target: "brain-tools",
    title: "Tools",
    body: "Show only what needs attention, hide or show connections, pause the slow spin, reset the view, refresh your data, or open Insights.",
    side: "bottom",
  },
  {
    target: "brain-legend",
    title: "Lobes",
    body: "Each colour is one area. Click one to hide or show it and see how the rest fits together.",
    side: "top",
  },
  {
    target: "brain-help",
    title: "Replay this tour",
    body: "Tap this question mark whenever you want the tour again.",
    side: "bottom",
  },
  {
    target: "brain-exit",
    title: "Leaving the brain",
    body: "Exit brings back your dashboard and dock. The brain then stays closed until you open it again from the brain button, and it opens by itself the next time you sign in.",
    side: "bottom",
  },
]

const brainKey = (userId: string) => `kaizen:brain-toured:${userId}`

export function wasBrainToured(userId: string) {
  try {
    return window.localStorage.getItem(brainKey(userId)) !== null
  } catch {
    return true
  }
}

export function markBrainToured(userId: string) {
  try {
    window.localStorage.setItem(brainKey(userId), new Date().toISOString())
  } catch {
    // Storage blocked: it just will not remember.
  }
}

/**
 * The brain opens by itself once per sign-in. The sign-in time stamps the
 * visit, so a new sign-in opens it again while a reload or a new tab within
 * the same sign-in does not bring it back after the user exited.
 */
const enteredKey = (userId: string) => `kaizen:brain-entered:${userId}`

export function brainOpenedThisSignIn(userId: string, signIn: string | undefined) {
  try {
    return window.localStorage.getItem(enteredKey(userId)) === (signIn ?? "")
  } catch {
    // Storage blocked: never force it open on every load.
    return true
  }
}

export function markBrainOpened(userId: string, signIn: string | undefined) {
  try {
    window.localStorage.setItem(enteredKey(userId), signIn ?? "")
  } catch {
    // Storage blocked: it just will not remember.
  }
}
