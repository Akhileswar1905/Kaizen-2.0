import { addDays, format } from "date-fns"
import {
  newId,
  type CustomPageContent,
  type CustomPageKind,
  type TableColumn,
  type TrackerContent,
} from "@/lib/workspace"

export const TEMPLATE_CATEGORIES = [
  "Productivity",
  "Work",
  "Health",
  "Learning",
  "Money",
  "Life",
] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]

export type PageTemplate = {
  id: string
  name: string
  description: string
  icon: string
  kind: Exclude<CustomPageKind, "notes" | "checklist">
  /** Apps do something; documents are free-form pages you fill in. */
  group: "app" | "document"
  category: TemplateCategory
  build: () => CustomPageContent
}

const todo = (items: string[]) =>
  `<ul data-type="taskList">${items.map((item) => `<li data-type="taskItem" data-checked="false"><p>${item}</p></li>`).join("")}</ul>`

const column = (
  name: string,
  type: TableColumn["type"],
  options?: string[]
): TableColumn => ({
  id: newId(),
  name,
  type,
  ...(options ? { options } : {}),
})

const table = (
  columns: TableColumn[],
  rows: Record<string, string | number | boolean | null>[] = []
): CustomPageContent => ({
  table: {
    columns,
    rows: rows.map((row) => ({
      id: newId(),
      cells: Object.fromEntries(
        columns.map((col) => [col.id, row[col.name] ?? null])
      ),
    })),
  },
})

const board = (
  columns: string[],
  cards: [number, string][] = []
): CustomPageContent => {
  const cols = columns.map((title) => ({ id: newId(), title }))
  return {
    board: {
      columns: cols,
      cards: cards.map(([index, title]) => ({
        id: newId(),
        columnId: cols[index].id,
        title,
      })),
    },
  }
}

const tracker = (
  unit: string,
  goal: number,
  steps: number[]
): CustomPageContent => ({
  tracker: { unit, goal, steps, log: {} } satisfies TrackerContent,
})

const inDays = (days: number) => format(addDays(new Date(), days), "yyyy-MM-dd")

export const PAGE_TEMPLATES: PageTemplate[] = [
  // ---- Apps
  {
    id: "projects",
    name: "Project management",
    description:
      "Manage multiple projects, their tasks, deadlines and progress",
    icon: "FolderKanban",
    kind: "projects",
    group: "app",
    category: "Work",
    build: () => ({}),
  },
  {
    id: "journal",
    name: "Daily journal",
    description: "One entry a day with mood, prompts and streaks",
    icon: "NotebookPen",
    kind: "journal",
    group: "app",
    category: "Life",
    build: () => ({ journal: { entries: {} } }),
  },
  {
    id: "water",
    name: "Water intake",
    description: "Glasses a day with quick-add and a goal",
    icon: "GlassWater",
    kind: "tracker",
    group: "app",
    category: "Health",
    build: () => tracker("glasses", 8, [1]),
  },
  {
    id: "reading",
    name: "Reading time",
    description: "Minutes read each day",
    icon: "BookOpen",
    kind: "tracker",
    group: "app",
    category: "Learning",
    build: () => tracker("minutes", 30, [10, 15, 30]),
  },
  {
    id: "steps",
    name: "Step counter",
    description: "Daily steps against a target",
    icon: "Footprints",
    kind: "tracker",
    group: "app",
    category: "Health",
    build: () => tracker("steps", 8000, [500, 1000, 2500]),
  },
  {
    id: "meditation",
    name: "Meditation",
    description: "Mindful minutes per day",
    icon: "Flower2",
    kind: "tracker",
    group: "app",
    category: "Health",
    build: () => tracker("minutes", 10, [5, 10, 20]),
  },
  {
    id: "custom-tracker",
    name: "Custom tracker",
    description: "Count anything, with your own unit and goal",
    icon: "Gauge",
    kind: "tracker",
    group: "app",
    category: "Productivity",
    build: () => tracker("times", 1, [1]),
  },
  {
    id: "goals",
    name: "Goals",
    description: "Goals broken into milestones, with deadlines",
    icon: "Target",
    kind: "goals",
    group: "app",
    category: "Productivity",
    build: () => ({
      goals: {
        goals: [
          {
            id: newId(),
            title: "Example: Run a 5K",
            why: "Feel fitter and have more energy",
            due: inDays(60),
            createdAt: new Date().toISOString(),
            milestones: [
              { id: newId(), title: "Run 1K without stopping", done: false },
              { id: newId(), title: "Run 3K", done: false },
              { id: newId(), title: "Sign up for a race", done: false },
            ],
          },
        ],
      },
    }),
  },
  {
    id: "countdown",
    name: "Countdowns",
    description: "Days left until the things you're waiting for",
    icon: "Hourglass",
    kind: "countdown",
    group: "app",
    category: "Life",
    build: () => ({
      countdown: {
        events: [{ id: newId(), title: "Next holiday", date: inDays(30) }],
      },
    }),
  },
  {
    id: "birthdays",
    name: "Birthdays",
    description: "Yearly dates that repeat automatically",
    icon: "Cake",
    kind: "countdown",
    group: "app",
    category: "Life",
    build: () => ({ countdown: { events: [], yearlyByDefault: true } }),
  },
  {
    id: "flashcards",
    name: "Flashcards",
    description: "Study cards with spaced repetition",
    icon: "Layers",
    kind: "flashcards",
    group: "app",
    category: "Learning",
    build: () => ({
      flashcards: {
        cards: [
          {
            id: newId(),
            front: "What does Kaizen mean?",
            back: "Continuous improvement through small, steady changes.",
            box: 1,
            due: inDays(0),
          },
          {
            id: newId(),
            front: "How does spaced repetition work?",
            back: "Cards you know come back less often; cards you miss come back sooner.",
            box: 1,
            due: inDays(0),
          },
        ],
      },
    }),
  },

  // ---- Documents
  {
    id: "blank-page",
    name: "Blank page",
    description: "Write freely. Type / for blocks",
    icon: "FileText",
    kind: "page",
    group: "document",
    category: "Productivity",
    build: () => ({ html: "" }),
  },
  {
    id: "todo",
    name: "To-do list",
    description: "A simple list of tasks to tick off",
    icon: "ListTodo",
    kind: "page",
    group: "document",
    category: "Productivity",
    build: () => ({ html: `<h2>To do</h2>${todo(["", ""])}<h2>Done</h2>` }),
  },
  {
    id: "meeting-notes",
    name: "Meeting notes",
    description: "Agenda, notes and action items",
    icon: "Users",
    kind: "page",
    group: "document",
    category: "Work",
    build: () => ({
      html: `<p><strong>Date:</strong> </p><p><strong>Attendees:</strong> </p><h2>Agenda</h2><ol><li><p></p></li></ol><h2>Notes</h2><p></p><h2>Action items</h2>${todo([""])}`,
    }),
  },
  {
    id: "weekly-plan",
    name: "Weekly plan",
    description: "Goals for the week, day by day",
    icon: "CalendarRange",
    kind: "page",
    group: "document",
    category: "Productivity",
    build: () => ({
      html: `<h2>Goals this week</h2>${todo(["", ""])}${["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Weekend"].map((day) => `<h3>${day}</h3>${todo([""])}`).join("")}`,
    }),
  },
  {
    id: "project-plan",
    name: "Project plan",
    description: "Overview, milestones and risks",
    icon: "Rocket",
    kind: "page",
    group: "document",
    category: "Work",
    build: () => ({
      html: `<h2>Overview</h2><p></p><h2>Goals</h2><ul><li><p></p></li></ul><h2>Milestones</h2>${todo(["", ""])}<h2>Risks &amp; open questions</h2><ul><li><p></p></li></ul>`,
    }),
  },
  {
    id: "blank-table",
    name: "Table",
    description: "A blank database with typed columns",
    icon: "Table2",
    kind: "table",
    group: "document",
    category: "Productivity",
    build: () =>
      table(
        [
          column("Name", "text"),
          column("Notes", "text"),
          column("Done", "checkbox"),
        ],
        [{}, {}]
      ),
  },
  {
    id: "reading-list",
    name: "Reading list",
    description: "Books with status and rating",
    icon: "BookMarked",
    kind: "table",
    group: "document",
    category: "Learning",
    build: () =>
      table(
        [
          column("Title", "text"),
          column("Author", "text"),
          column("Status", "select", ["To read", "Reading", "Finished"]),
          column("Rating", "number"),
          column("Finished on", "date"),
        ],
        [{ Status: "To read" }]
      ),
  },
  {
    id: "kanban",
    name: "Kanban board",
    description: "To do, in progress, done",
    icon: "SquareKanban",
    kind: "board",
    group: "document",
    category: "Productivity",
    build: () =>
      board(
        ["To do", "In progress", "Done"],
        [[0, "Drag me to another column"]]
      ),
  },
  {
    id: "content-pipeline",
    name: "Content pipeline",
    description: "Ideas through to published",
    icon: "Sparkles",
    kind: "board",
    group: "document",
    category: "Work",
    build: () => board(["Ideas", "Drafting", "Editing", "Published"]),
  },
  // ---- More apps
  {
    id: "sleep",
    name: "Sleep log",
    description: "Hours slept each night against a goal",
    icon: "Moon",
    kind: "tracker",
    group: "app",
    category: "Health",
    build: () => tracker("hours", 8, [1, 6, 7, 8]),
  },
  {
    id: "workout-minutes",
    name: "Workout minutes",
    description: "Active minutes per day",
    icon: "Dumbbell",
    kind: "tracker",
    group: "app",
    category: "Health",
    build: () => tracker("minutes", 45, [15, 30, 45]),
  },
  {
    id: "calories",
    name: "Calorie counter",
    description: "Calories eaten per day with quick-add",
    icon: "Flame",
    kind: "tracker",
    group: "app",
    category: "Health",
    build: () => tracker("kcal", 2000, [100, 250, 500]),
  },
  {
    id: "deep-work",
    name: "Deep work",
    description: "Focused minutes per day",
    icon: "Brain",
    kind: "tracker",
    group: "app",
    category: "Work",
    build: () => tracker("minutes", 120, [25, 50, 90]),
  },
  {
    id: "year-goals",
    name: "Goals for the year",
    description: "Big goals with milestones to hit along the way",
    icon: "Flag",
    kind: "goals",
    group: "app",
    category: "Productivity",
    build: () => ({
      goals: {
        goals: [
          {
            id: newId(),
            title: "Example: Read 24 books",
            why: "Learn something new every fortnight",
            due: inDays(300),
            createdAt: new Date().toISOString(),
            milestones: [
              { id: newId(), title: "6 books by March", done: false },
              { id: newId(), title: "12 books by June", done: false },
              { id: newId(), title: "18 books by September", done: false },
            ],
          },
        ],
      },
    }),
  },
  {
    id: "career-goals",
    name: "Career goals",
    description: "Skills, promotions and projects you're working toward",
    icon: "Briefcase",
    kind: "goals",
    group: "app",
    category: "Work",
    build: () => ({ goals: { goals: [] } }),
  },
  {
    id: "exam-dates",
    name: "Exams & deadlines",
    description: "Days left until the dates that matter",
    icon: "CalendarClock",
    kind: "countdown",
    group: "app",
    category: "Learning",
    build: () => ({ countdown: { events: [] } }),
  },
  {
    id: "anniversaries",
    name: "Anniversaries",
    description: "Yearly milestones that repeat automatically",
    icon: "Heart",
    kind: "countdown",
    group: "app",
    category: "Life",
    build: () => ({ countdown: { events: [], yearlyByDefault: true } }),
  },
  {
    id: "vocabulary",
    name: "Vocabulary deck",
    description: "Words and meanings with spaced repetition",
    icon: "Languages",
    kind: "flashcards",
    group: "app",
    category: "Learning",
    build: () => ({
      flashcards: {
        cards: [
          {
            id: newId(),
            front: "Ephemeral",
            back: "Lasting for a very short time.",
            box: 1,
            due: inDays(0),
          },
          {
            id: newId(),
            front: "Ubiquitous",
            back: "Present, appearing or found everywhere.",
            box: 1,
            due: inDays(0),
          },
        ],
      },
    }),
  },
  {
    id: "interview-prep",
    name: "Interview prep",
    description: "Questions to rehearse until the answers stick",
    icon: "MessagesSquare",
    kind: "flashcards",
    group: "app",
    category: "Work",
    build: () => ({
      flashcards: {
        cards: [
          {
            id: newId(),
            front: "Tell me about yourself",
            back: "Present, past, future: who you are now, what you've done, what you want next.",
            box: 1,
            due: inDays(0),
          },
          {
            id: newId(),
            front: "Describe a time you handled conflict",
            back: "Situation, action, result. Keep it specific and own your part.",
            box: 1,
            due: inDays(0),
          },
        ],
      },
    }),
  },

  // ---- More tables
  {
    id: "bookmarks",
    name: "Bookmarks",
    description: "Links worth keeping, tagged and checked off",
    icon: "Bookmark",
    kind: "table",
    group: "document",
    category: "Productivity",
    build: () =>
      table(
        [
          column("Title", "text"),
          column("Link", "url"),
          column("Tag", "select", [
            "Read later",
            "Reference",
            "Tool",
            "Inspiration",
          ]),
          column("Read", "checkbox"),
        ],
        [{ Tag: "Read later" }]
      ),
  },
  {
    id: "wishlist",
    name: "Wishlist",
    description: "Things you want, with price and priority",
    icon: "Gift",
    kind: "table",
    group: "document",
    category: "Money",
    build: () =>
      table(
        [
          column("Item", "text"),
          column("Price", "number"),
          column("Priority", "select", [
            "Must have",
            "Nice to have",
            "Someday",
          ]),
          column("Link", "url"),
          column("Bought", "checkbox"),
        ],
        [{ Priority: "Nice to have" }]
      ),
  },
  {
    id: "subscriptions",
    name: "Subscriptions",
    description: "What you pay for, how often, and when it renews",
    icon: "Repeat",
    kind: "table",
    group: "document",
    category: "Money",
    build: () =>
      table(
        [
          column("Service", "text"),
          column("Cost", "number"),
          column("Billing", "select", ["Monthly", "Yearly", "Weekly"]),
          column("Renews on", "date"),
          column("Active", "checkbox"),
        ],
        [{ Billing: "Monthly", Active: true }]
      ),
  },
  {
    id: "contacts",
    name: "People",
    description: "Friends, mentors and contacts, with when you last spoke",
    icon: "Contact",
    kind: "table",
    group: "document",
    category: "Life",
    build: () =>
      table(
        [
          column("Name", "text"),
          column("Role / company", "text"),
          column("Email", "text"),
          column("Phone", "text"),
          column("Last spoke", "date"),
          column("Notes", "text"),
        ],
        [{}]
      ),
  },
  {
    id: "watchlist",
    name: "Watchlist",
    description: "Films and shows to watch, with ratings",
    icon: "Clapperboard",
    kind: "table",
    group: "document",
    category: "Life",
    build: () =>
      table(
        [
          column("Title", "text"),
          column("Type", "select", ["Film", "Series", "Documentary", "Anime"]),
          column("Status", "select", ["Want to watch", "Watching", "Watched"]),
          column("Rating", "number"),
        ],
        [{ Status: "Want to watch" }]
      ),
  },
  {
    id: "recipes",
    name: "Recipe book",
    description: "Dishes to cook, with time and a rating",
    icon: "ChefHat",
    kind: "table",
    group: "document",
    category: "Life",
    build: () =>
      table(
        [
          column("Dish", "text"),
          column("Cuisine", "select", [
            "Indian",
            "Italian",
            "Asian",
            "Mexican",
            "Other",
          ]),
          column("Minutes", "number"),
          column("Rating", "number"),
          column("Tried", "checkbox"),
        ],
        [{}]
      ),
  },
  {
    id: "meal-plan",
    name: "Meal planner",
    description: "What's for breakfast, lunch and dinner each day",
    icon: "UtensilsCrossed",
    kind: "table",
    group: "document",
    category: "Health",
    build: () =>
      table(
        [
          column("Day", "text"),
          column("Breakfast", "text"),
          column("Lunch", "text"),
          column("Dinner", "text"),
        ],
        [
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
          "Sunday",
        ].map((Day) => ({ Day }))
      ),
  },
  {
    id: "workout-log",
    name: "Workout log",
    description: "Exercises with sets, reps and weight",
    icon: "Dumbbell",
    kind: "table",
    group: "document",
    category: "Health",
    build: () =>
      table(
        [
          column("Date", "date"),
          column("Exercise", "text"),
          column("Sets", "number"),
          column("Reps", "number"),
          column("Weight (kg)", "number"),
        ],
        [{}]
      ),
  },
  {
    id: "study-tracker",
    name: "Study tracker",
    description: "Topics by subject, confidence and when to revise",
    icon: "GraduationCap",
    kind: "table",
    group: "document",
    category: "Learning",
    build: () =>
      table(
        [
          column("Subject", "text"),
          column("Topic", "text"),
          column("Status", "select", [
            "Not started",
            "Learning",
            "Revising",
            "Confident",
          ]),
          column("Revise on", "date"),
        ],
        [{ Status: "Not started" }]
      ),
  },
  {
    id: "job-applications",
    name: "Job applications",
    description: "Where you've applied, status and links",
    icon: "Briefcase",
    kind: "table",
    group: "document",
    category: "Work",
    build: () =>
      table(
        [
          column("Company", "text"),
          column("Role", "text"),
          column("Status", "select", [
            "Saved",
            "Applied",
            "Interviewing",
            "Offer",
            "Rejected",
          ]),
          column("Applied on", "date"),
          column("Link", "url"),
        ],
        [{ Status: "Saved" }]
      ),
  },
  {
    id: "decision-log",
    name: "Decision log",
    description: "Decisions, the reasoning, and how they turned out",
    icon: "Scale",
    kind: "table",
    group: "document",
    category: "Work",
    build: () =>
      table(
        [
          column("Decision", "text"),
          column("Date", "date"),
          column("Why", "text"),
          column("Outcome", "select", ["Pending", "Good", "Mixed", "Bad"]),
        ],
        [{ Outcome: "Pending" }]
      ),
  },

  // ---- More boards
  {
    id: "job-pipeline",
    name: "Job search pipeline",
    description: "Move roles from saved to offer",
    icon: "Rocket",
    kind: "board",
    group: "document",
    category: "Work",
    build: () => board(["Saved", "Applied", "Interviewing", "Offer", "Closed"]),
  },
  {
    id: "sprint-board",
    name: "Sprint board",
    description: "Backlog to done, week by week",
    icon: "Workflow",
    kind: "board",
    group: "document",
    category: "Work",
    build: () =>
      board(
        ["Backlog", "This week", "Doing", "Review", "Done"],
        [[0, "Drag me to another column"]]
      ),
  },
  {
    id: "learning-roadmap",
    name: "Learning roadmap",
    description: "Skills from backlog to mastered",
    icon: "Map",
    kind: "board",
    group: "document",
    category: "Learning",
    build: () => board(["Backlog", "Learning", "Practising", "Mastered"]),
  },
  {
    id: "home-chores",
    name: "Home & chores",
    description: "Household jobs, shared or solo",
    icon: "House",
    kind: "board",
    group: "document",
    category: "Life",
    build: () =>
      board(["To do", "This week", "Done"], [[0, "Clean the kitchen"]]),
  },

  // ---- More pages
  {
    id: "daily-plan",
    name: "Daily plan",
    description: "Top priorities, schedule and an end-of-day check",
    icon: "Sunrise",
    kind: "page",
    group: "document",
    category: "Productivity",
    build: () => ({
      html: `<h2>Top 3 priorities</h2>${todo(["", "", ""])}<h2>Schedule</h2><p></p><h2>Wins today</h2><ul><li><p></p></li></ul><h2>Tomorrow</h2>${todo([""])}`,
    }),
  },
  {
    id: "weekly-review",
    name: "Weekly review",
    description: "What went well, what didn't, and what's next",
    icon: "ClipboardCheck",
    kind: "page",
    group: "document",
    category: "Productivity",
    build: () => ({
      html: `<h2>Wins</h2><ul><li><p></p></li></ul><h2>What got in the way</h2><ul><li><p></p></li></ul><h2>Lessons</h2><p></p><h2>Next week</h2>${todo(["", "", ""])}`,
    }),
  },
  {
    id: "brain-dump",
    name: "Brain dump",
    description: "Empty your head here, sort it out later",
    icon: "Lightbulb",
    kind: "page",
    group: "document",
    category: "Productivity",
    build: () => ({
      html: `<h2>Brain dump</h2><p>Write everything down. Don't organise yet.</p><p></p>`,
    }),
  },
  {
    id: "retro",
    name: "Retrospective",
    description: "Start, stop, continue",
    icon: "RotateCcw",
    kind: "page",
    group: "document",
    category: "Work",
    build: () => ({
      html: `<h2>Start</h2><ul><li><p></p></li></ul><h2>Stop</h2><ul><li><p></p></li></ul><h2>Continue</h2><ul><li><p></p></li></ul><h2>Actions</h2>${todo([""])}`,
    }),
  },
  {
    id: "one-on-one",
    name: "1:1 notes",
    description: "Topics, feedback and follow-ups for a regular catch-up",
    icon: "Handshake",
    kind: "page",
    group: "document",
    category: "Work",
    build: () => ({
      html: `<p><strong>With:</strong> </p><p><strong>Date:</strong> </p><h2>Topics</h2><ul><li><p></p></li></ul><h2>Feedback</h2><p></p><h2>Follow-ups</h2>${todo([""])}`,
    }),
  },
  {
    id: "book-notes",
    name: "Book notes",
    description: "Key ideas, quotes and what you'll apply",
    icon: "BookOpenText",
    kind: "page",
    group: "document",
    category: "Learning",
    build: () => ({
      html: `<p><strong>Book:</strong> </p><p><strong>Author:</strong> </p><h2>Key ideas</h2><ul><li><p></p></li></ul><h2>Quotes</h2><blockquote><p></p></blockquote><h2>What I'll apply</h2>${todo([""])}`,
    }),
  },
  {
    id: "study-plan",
    name: "Study plan",
    description: "Syllabus, schedule and revision checklist",
    icon: "NotebookText",
    kind: "page",
    group: "document",
    category: "Learning",
    build: () => ({
      html: `<h2>Goal</h2><p></p><h2>Syllabus</h2>${todo(["", "", ""])}<h2>Weekly schedule</h2><p></p><h2>Revision</h2>${todo([""])}`,
    }),
  },
  {
    id: "trip-planner",
    name: "Trip planner",
    description: "Dates, bookings, itinerary and budget",
    icon: "Plane",
    kind: "page",
    group: "document",
    category: "Life",
    build: () => ({
      html: `<p><strong>Where:</strong> </p><p><strong>Dates:</strong> </p><h2>Bookings</h2>${todo(["Flights", "Stay", "Transport"])}<h2>Itinerary</h2><ol><li><p></p></li></ol><h2>Budget</h2><p></p>`,
    }),
  },
  {
    id: "packing-list",
    name: "Packing list",
    description: "Everything to pack, ready to tick off",
    icon: "Luggage",
    kind: "page",
    group: "document",
    category: "Life",
    build: () => ({
      html: `<h2>Documents</h2>${todo(["ID", "Tickets"])}<h2>Clothes</h2>${todo([""])}<h2>Toiletries</h2>${todo([""])}<h2>Tech</h2>${todo(["Phone charger"])}`,
    }),
  },
  {
    id: "budget-plan",
    name: "Monthly budget plan",
    description: "Income, fixed costs and savings targets in one page",
    icon: "PiggyBank",
    kind: "page",
    group: "document",
    category: "Money",
    build: () => ({
      html: `<h2>Income</h2><ul><li><p></p></li></ul><h2>Fixed costs</h2><ul><li><p></p></li></ul><h2>Savings target</h2><p></p><h2>Review</h2>${todo(["Check subscriptions", "Move savings"])}`,
    }),
  },
]

/** Name used when the user doesn't type one. */
export const defaultTitle = (template: PageTemplate) =>
  template.id === "blank-page"
    ? "Untitled page"
    : template.id === "blank-table"
      ? "Untitled table"
      : template.name
