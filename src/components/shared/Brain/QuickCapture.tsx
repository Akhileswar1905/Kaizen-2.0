import { useRef, useState, type KeyboardEvent } from "react"
import { Check, ListTodo, Loader2, StickyNote, X } from "lucide-react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/contexts/AuthContext"
import { useTodayKey } from "@/hooks/useToday"
import { invalidateBrainIndex } from "@/hooks/useBrainIndex"
import { getSyncState } from "@/lib/offlineQueue"
import { cn } from "@/lib/utils"

type Mode = "task" | "note"

const INBOX_NAME = "Inbox"
const LOOKUP_TIMEOUT_MS = 6000
const modeKey = (userId: string) => `kaizen:capture-mode:${userId}`
const inboxKey = (userId: string) => `kaizen:inbox-folder:${userId}`

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStored(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Storage blocked: the choice just isn't remembered.
  }
}

/** A client-side id lets the insert be queued offline; only secure contexts have one. */
const clientId = (): string | undefined =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : undefined

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")

/** Several captures can race the first-time folder lookup; share one. */
const inboxLookups = new Map<string, Promise<string>>()

async function findOrCreateInbox(userId: string): Promise<string> {
  const known = readStored(inboxKey(userId))
  if (known) return known
  const pending = inboxLookups.get(userId)
  if (pending) return pending

  const lookup = (async () => {
    // Offline there is nothing to look up (and the client would keep retrying
    // for several seconds): go straight to creating the folder, which is queued
    // and replays before the note that needs it. A slow lookup is cut short too.
    const found =
      typeof navigator !== "undefined" && navigator.onLine === false
        ? null
        : await supabase
            .from("note_folders")
            .select("id")
            .eq("user_id", userId)
            .eq("name", INBOX_NAME)
            .limit(1)
            .abortSignal(AbortSignal.timeout(LOOKUP_TIMEOUT_MS))
    const existing = found && !found.error ? found.data?.[0]?.id : undefined
    if (typeof existing === "string" && existing) {
      writeStored(inboxKey(userId), existing)
      return existing
    }

    const id = clientId()
    if (id) {
      const { error } = await supabase
        .from("note_folders")
        .insert({ id, user_id: userId, name: INBOX_NAME })
      if (error) throw new Error(error.message)
      writeStored(inboxKey(userId), id)
      return id
    }
    const { data, error } = await supabase
      .from("note_folders")
      .insert({ user_id: userId, name: INBOX_NAME })
      .select("id")
      .single()
    if (error || !data) throw new Error(error?.message ?? "Could not create the Inbox folder.")
    writeStored(inboxKey(userId), String(data.id))
    return String(data.id)
  })()

  inboxLookups.set(userId, lookup)
  try {
    return await lookup
  } finally {
    inboxLookups.delete(userId)
  }
}

async function saveTask(userId: string, text: string, date: string) {
  const [first, ...rest] = text.split("\n")
  const { error } = await supabase.from("daily_todos").insert({
    id: clientId(),
    user_id: userId,
    title: first.trim().slice(0, 200),
    description: rest.join("\n").trim(),
    date,
    completed: false,
  })
  if (error) throw new Error(error.message)
}

async function saveNote(userId: string, text: string) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  const payload = (folderId: string) => ({
    id: clientId(),
    user_id: userId,
    title: lines[0].slice(0, 80),
    // The notes editor stores rich text as HTML.
    content: lines.map((line) => `<p>${escapeHtml(line)}</p>`).join(""),
    tag: "General",
    folder_id: folderId,
  })

  let { error } = await supabase.from("notes").insert(payload(await findOrCreateInbox(userId)))
  if (error?.code === "23503") {
    // The remembered Inbox was deleted since: forget it and make a new one.
    writeStored(inboxKey(userId), null)
    ;({ error } = await supabase.from("notes").insert(payload(await findOrCreateInbox(userId))))
  }
  if (error) throw new Error(error.message)
}

interface QuickCaptureProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** One text box, saved as a task for today or a note in the Inbox folder. */
export function QuickCapture({ open, onOpenChange }: QuickCaptureProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // Focus the text box rather than the first button.
          event.preventDefault()
          document.querySelector<HTMLTextAreaElement>("[data-capture-box]")?.focus()
        }}
        className="top-[max(0.75rem,6vh)] max-w-[calc(100%-1rem)] translate-y-0 gap-0 rounded-2xl border border-border/70 bg-popover p-4 shadow-2xl ring-0 sm:top-[18vh] sm:max-w-md"
      >
        <CaptureForm onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; message: string }
  | { kind: "error"; message: string }

function CaptureForm({ onClose }: { onClose: () => void }) {
  const { user } = useAuth()
  const userId = user?.id
  const today = useTodayKey()
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState("")
  const [mode, setMode] = useState<Mode>(() =>
    userId && readStored(modeKey(userId)) === "note" ? "note" : "task"
  )
  const [status, setStatus] = useState<Status>({ kind: "idle" })
  const saving = status.kind === "saving"

  const chooseMode = (next: Mode) => {
    setMode(next)
    if (userId) writeStored(modeKey(userId), next)
    boxRef.current?.focus()
  }

  const save = async () => {
    const value = text.trim()
    if (!value || saving) return
    if (!userId) {
      setStatus({ kind: "error", message: "Sign in to save." })
      return
    }
    setStatus({ kind: "saving" })
    try {
      if (mode === "task") await saveTask(userId, value, today)
      else await saveNote(userId, value)
      const offline = !getSyncState().online
      setText("")
      setStatus({
        kind: "saved",
        message: `${mode === "task" ? "Added to today" : `Saved to ${INBOX_NAME}`}${
          offline ? ". It will sync when you're back online." : ""
        }`,
      })
      invalidateBrainIndex()
    } catch (error) {
      setStatus({
        kind: "error",
        message: error instanceof Error ? error.message : "Could not save. Try again.",
      })
    }
    boxRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void save()
    }
  }

  const modes: { id: Mode; label: string; icon: typeof ListTodo }[] = [
    { id: "task", label: "Task", icon: ListTodo },
    { id: "note", label: "Note", icon: StickyNote },
  ]

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <DialogTitle className="flex-1 text-base font-extrabold">Quick capture</DialogTitle>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close quick capture"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <textarea
        ref={boxRef}
        data-capture-box=""
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          if (status.kind !== "saving" && status.kind !== "idle") setStatus({ kind: "idle" })
        }}
        onKeyDown={onKeyDown}
        rows={4}
        autoFocus
        aria-label={mode === "task" ? "Task to add for today" : "Note to save"}
        placeholder={
          mode === "task" ? "What needs doing today?" : "Write it down before it escapes…"
        }
        className="min-h-28 w-full resize-none rounded-xl border border-input bg-background/60 p-3 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 md:text-sm"
      />

      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Save as"
          className="inline-flex rounded-xl border border-border/70 bg-muted/50 p-0.5"
        >
          {modes.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => chooseMode(id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-bold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                mode === id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <Button
          type="button"
          className="rounded-xl"
          disabled={!text.trim() || saving}
          onClick={() => void save()}
        >
          {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
          Save
        </Button>
      </div>

      <p className="min-h-5 text-xs" role="status" aria-live="polite">
        {status.kind === "saved" && (
          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
            <Check className="h-3.5 w-3.5" aria-hidden /> {status.message}
          </span>
        )}
        {status.kind === "error" && (
          <span role="alert" className="font-bold text-destructive">
            {status.message}
          </span>
        )}
        {(status.kind === "idle" || status.kind === "saving") && (
          <span className="text-muted-foreground">
            Enter to save · Shift+Enter for a new line ·{" "}
            {mode === "task" ? "goes on today's list" : `goes to your ${INBOX_NAME} folder`}
          </span>
        )}
      </p>
    </div>
  )
}
