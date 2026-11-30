import { useMemo, useState } from "react"
import { formatDistanceToNow } from "date-fns"
import {
  AlertTriangle,
  Check,
  Copy,
  Crown,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  Pause,
  Plus,
  RefreshCw,
  Snowflake,
  Trash2,
  UserMinus,
  Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { useAuth } from "@/contexts/AuthContext"
import { useCircles } from "@/hooks/useCircles"
import {
  CIRCLES_SQL_HINT,
  MAX_CIRCLE_MEMBERS,
  circleState,
  rankMembers,
  type Circle,
  type CircleMember,
  type CircleStats,
} from "@/lib/circles"

type Mode = "view" | "create" | "join"
type Confirm =
  | { kind: "delete"; circle: Circle }
  | { kind: "leave"; circle: Circle }
  | { kind: "remove"; circle: Circle; member: CircleMember }

const STATE_LABEL = { active: "Active", paused: "Paused", frozen: "Frozen" }

const avatarColor = (seed: string) => {
  // FNV-1a, so similar names and ids still land on different hues.
  let hash = 2166136261
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return `hsl(${Math.abs(hash) % 360} 55% 46%)`
}

function Avatar({ name, id }: { name: string; id: string }) {
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
      style={{ background: avatarColor(name + id) }}
      aria-hidden
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  )
}

function StateBanner({
  tone,
  icon: Icon,
  children,
}: {
  tone: "amber" | "blue"
  icon: React.ComponentType<{ className?: string }>
  children: React.ReactNode
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold",
        tone === "amber"
          ? "bg-amber-500/10 text-amber-800 dark:text-amber-300"
          : "bg-primary/10 text-primary"
      )}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

export function CirclesDialog({
  open,
  onOpenChange,
  stats,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  stats: CircleStats | null
}) {
  const { user } = useAuth()
  const meId = user?.id ?? ""
  const defaultName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    "Me"

  const hook = useCircles(stats)
  const { circles, members, loading, error, missing } = hook

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>("view")
  const [name, setName] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  const selected =
    circles.find((circle) => circle.id === selectedId) ?? circles[0]
  const circleMembers = useMemo(
    () => members.filter((member) => member.circle_id === selected?.id),
    [members, selected?.id]
  )
  const me = circleMembers.find((member) => member.user_id === meId)
  const isOwner = selected?.owner_id === meId
  const state = selected ? circleState(selected, me) : "active"

  const run = async (
    action: () => Promise<{ error: string | null; data?: unknown }>
  ) => {
    setBusy(true)
    setMessage(null)
    const result = await action()
    setBusy(false)
    if (result.error) setMessage(result.error)
    return result
  }

  const startMode = (next: Mode) => {
    setMode(next)
    setMessage(null)
    setName("")
    setCode("")
    setDisplayName(defaultName)
  }

  const submitCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    const result = await run(() => hook.create(name, displayName))
    if (!result.error) {
      setMode("view")
      if (typeof result.data === "string") setSelectedId(result.data)
    }
  }

  const submitJoin = async (event: React.FormEvent) => {
    event.preventDefault()
    const result = await run(() => hook.join(code, displayName))
    if (!result.error) {
      setMode("view")
      if (typeof result.data === "string") setSelectedId(result.data)
    }
  }

  const copyCode = async () => {
    if (!selected) return
    try {
      await navigator.clipboard.writeText(selected.invite_code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setMessage("Couldn't copy. Select the code and copy it by hand.")
    }
  }

  const doConfirm = async () => {
    if (!confirm) return
    const action =
      confirm.kind === "delete"
        ? () => hook.deleteCircle(confirm.circle.id)
        : confirm.kind === "leave"
          ? () => hook.leave(confirm.circle.id)
          : () => hook.removeMember(confirm.circle.id, confirm.member.user_id)
    const result = await run(action)
    if (!result.error) {
      setConfirm(null)
      if (confirm.kind !== "remove") setSelectedId(null)
    }
  }

  const ranked = rankMembers(circleMembers)

  return (
    <>
      <Dialog open={open && !confirm} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Circles</DialogTitle>
            <DialogDescription>
              Small groups where friends keep each other going. You share a
              weekly summary only, never the details of your habits.
            </DialogDescription>
          </DialogHeader>

          {missing ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm"
            >
              <p className="font-bold">Circles aren't set up yet</p>
              <p className="mt-1 text-muted-foreground">{CIRCLES_SQL_HINT}</p>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading your circles…
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-[13.5rem_minmax(0,1fr)]">
              {/* ---- circle list */}
              <aside className="space-y-2">
                <div className="flex gap-2 md:flex-col">
                  <Button
                    size="sm"
                    className="h-8 flex-1 gap-1.5 rounded-lg"
                    onClick={() => startMode("create")}
                  >
                    <Plus className="h-3.5 w-3.5" /> Create
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 flex-1 gap-1.5 rounded-lg"
                    onClick={() => startMode("join")}
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Join with code
                  </Button>
                </div>
                <div className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
                  {circles.map((circle) => {
                    const mine = members.find(
                      (member) =>
                        member.circle_id === circle.id &&
                        member.user_id === meId
                    )
                    const circleStatus = circleState(circle, mine)
                    const count = members.filter(
                      (member) => member.circle_id === circle.id
                    ).length
                    const active = mode === "view" && selected?.id === circle.id
                    return (
                      <button
                        key={circle.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(circle.id)
                          setMode("view")
                          setMessage(null)
                        }}
                        aria-pressed={active}
                        className={cn(
                          "min-w-40 rounded-xl border p-2.5 text-left transition-colors md:min-w-0",
                          active
                            ? "border-primary/40 bg-primary/10"
                            : "border-border/70 hover:bg-muted/50",
                          circleStatus !== "active" && "opacity-70"
                        )}
                      >
                        <span className="block truncate text-sm font-bold">
                          {circle.name}
                        </span>
                        <span className="flex items-center gap-1.5 text-[11px] font-normal text-muted-foreground">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              circleStatus === "active"
                                ? "bg-emerald-500"
                                : circleStatus === "paused"
                                  ? "bg-primary"
                                  : "bg-amber-500"
                            )}
                          />
                          {count} {count === 1 ? "person" : "people"} ·{" "}
                          {STATE_LABEL[circleStatus]}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </aside>

              {/* ---- detail */}
              <section className="min-w-0 space-y-4">
                {mode === "create" || mode === "join" ? (
                  <form
                    onSubmit={mode === "create" ? submitCreate : submitJoin}
                    className="space-y-4 rounded-2xl border border-border/70 p-4"
                  >
                    <div>
                      <h3 className="text-base font-bold">
                        {mode === "create" ? "Start a circle" : "Join a circle"}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {mode === "create"
                          ? `You'll get an invite code to share. Up to ${MAX_CIRCLE_MEMBERS} people can join.`
                          : "Ask the owner for their 6-letter invite code."}
                      </p>
                    </div>
                    {mode === "create" ? (
                      <div className="grid gap-1.5">
                        <Label htmlFor="circle-name">Circle name</Label>
                        <Input
                          id="circle-name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          maxLength={40}
                          placeholder="e.g. Morning crew"
                          autoFocus
                        />
                      </div>
                    ) : (
                      <div className="grid gap-1.5">
                        <Label htmlFor="circle-code">Invite code</Label>
                        <Input
                          id="circle-code"
                          value={code}
                          onChange={(e) =>
                            setCode(e.target.value.toUpperCase())
                          }
                          maxLength={6}
                          placeholder="ABC123"
                          className="font-mono tracking-widest uppercase"
                          autoFocus
                        />
                      </div>
                    )}
                    <div className="grid gap-1.5">
                      <Label htmlFor="circle-display-name">
                        Your name in this circle
                      </Label>
                      <Input
                        id="circle-display-name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        maxLength={30}
                      />
                    </div>
                    {message && (
                      <p role="alert" className="text-sm text-destructive">
                        {message}
                      </p>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setMode("view")}
                        disabled={busy}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        disabled={
                          busy ||
                          !displayName.trim() ||
                          (mode === "create" ? !name.trim() : code.length < 6)
                        }
                      >
                        {busy
                          ? "Working…"
                          : mode === "create"
                            ? "Create circle"
                            : "Join circle"}
                      </Button>
                    </div>
                  </form>
                ) : !selected ? (
                  <div className="rounded-2xl border border-dashed border-border p-10 text-center">
                    <Users className="mx-auto h-7 w-7 text-muted-foreground" />
                    <p className="mt-2 font-bold">No circles yet</p>
                    <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                      Start a circle and send the invite code to friends, or
                      join one with a code you've been given. You'll see each
                      other's weekly progress and streaks.
                    </p>
                    {error && (
                      <p role="alert" className="mt-3 text-sm text-destructive">
                        {error}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="flex items-center gap-2 truncate text-lg font-bold">
                          {selected.name}
                          {isOwner && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-700 uppercase dark:text-amber-300">
                              <Crown className="h-3 w-3" /> Owner
                            </span>
                          )}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {circleMembers.length} of {MAX_CIRCLE_MEMBERS} people
                          · this week, Monday to Sunday
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyCode()}
                        className="inline-flex items-center gap-2 rounded-xl border border-border/70 px-3 py-1.5 text-sm hover:bg-muted/50"
                        title="Copy invite code"
                      >
                        <span className="font-mono font-bold tracking-widest">
                          {selected.invite_code}
                        </span>
                        {copied ? (
                          <Check className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Copy className="h-4 w-4 text-muted-foreground" />
                        )}
                      </button>
                    </div>

                    {state === "frozen" && (
                      <StateBanner tone="amber" icon={Snowflake}>
                        {isOwner
                          ? "You've frozen this circle. Nobody's progress is shown until you switch it back on."
                          : "The owner has frozen this circle. Progress is hidden until they switch it back on."}
                      </StateBanner>
                    )}
                    {state === "paused" && (
                      <StateBanner tone="blue" icon={Pause}>
                        You've paused this circle. You aren't sharing and you
                        can't see anyone else until you switch it back on.
                      </StateBanner>
                    )}

                    {state === "active" && (
                      <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/70">
                        {ranked.map((member, index) => {
                          const isMe = member.user_id === meId
                          const hidden = member.paused || !member.share_progress
                          const pct = member.stats.pct ?? 0
                          return (
                            <li
                              key={member.user_id}
                              className={cn(
                                "flex items-center gap-3 px-3 py-2.5",
                                isMe && "bg-primary/5"
                              )}
                            >
                              <span
                                className={cn(
                                  "w-5 shrink-0 text-center text-sm font-extrabold tabular-nums",
                                  !hidden && index === 0
                                    ? "text-amber-500"
                                    : "text-muted-foreground"
                                )}
                              >
                                {hidden ? "–" : index + 1}
                              </span>
                              <Avatar
                                name={member.display_name}
                                id={member.user_id}
                              />
                              <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-1.5 truncate text-sm font-bold">
                                  {member.display_name}
                                  {isMe && (
                                    <span className="rounded bg-primary/15 px-1 text-[10px] text-primary">
                                      You
                                    </span>
                                  )}
                                  {member.role === "owner" && (
                                    <Crown className="h-3 w-3 text-amber-500" />
                                  )}
                                </p>
                                <p className="truncate text-[11px] font-normal text-muted-foreground">
                                  {member.paused
                                    ? "Paused"
                                    : !member.share_progress
                                      ? "Keeping progress private"
                                      : member.stats_updated_at
                                        ? `Level ${member.stats.level ?? 1} · updated ${formatDistanceToNow(new Date(member.stats_updated_at), { addSuffix: true })}`
                                        : "No progress shared yet"}
                                </p>
                              </div>
                              {hidden ? (
                                <Lock className="h-4 w-4 text-muted-foreground" />
                              ) : (
                                <div className="flex shrink-0 items-center gap-3">
                                  <span
                                    className="flex items-center gap-1 text-sm font-bold tabular-nums"
                                    title="Longest active streak"
                                  >
                                    <Flame className="h-4 w-4 text-orange-500" />
                                    {member.stats.streak ?? 0}
                                  </span>
                                  <div className="w-24 sm:w-32">
                                    <div className="flex justify-between text-[11px] font-semibold tabular-nums">
                                      <span>{pct}%</span>
                                      <span className="font-normal text-muted-foreground">
                                        {member.stats.checks ?? 0}/
                                        {member.stats.target ?? 0}
                                      </span>
                                    </div>
                                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                                      <div
                                        className="h-full rounded-full bg-primary transition-all"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                              {isOwner && !isMe && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                                  aria-label={`Remove ${member.display_name}`}
                                  title="Remove from circle"
                                  onClick={() =>
                                    setConfirm({
                                      kind: "remove",
                                      circle: selected,
                                      member,
                                    })
                                  }
                                >
                                  <UserMinus className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    )}

                    {/* ---- my controls */}
                    <div className="divide-y divide-border/50 rounded-2xl border border-border/70">
                      <label className="flex items-center gap-3 px-3 py-3">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-bold">
                            Active for me
                          </span>
                          <span className="block text-xs font-normal text-muted-foreground">
                            Switch off to pause: you stop sharing and stop
                            seeing this circle. You stay a member.
                          </span>
                        </span>
                        <Switch
                          checked={!(me?.paused ?? false)}
                          disabled={busy || !me}
                          onCheckedChange={(on) =>
                            void run(() => hook.setPaused(selected.id, !on))
                          }
                          aria-label="Circle is active for me"
                        />
                      </label>
                      <label className="flex items-center gap-3 px-3 py-3">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-bold">
                            Share my progress
                          </span>
                          <span className="block text-xs font-normal text-muted-foreground">
                            Others see your week's percentage, streak and level.
                            Off keeps you in the circle but private.
                          </span>
                        </span>
                        <Switch
                          checked={me?.share_progress ?? true}
                          disabled={busy || !me || me.paused}
                          onCheckedChange={(on) =>
                            void run(() => hook.setSharing(selected.id, on))
                          }
                          aria-label="Share my progress"
                        />
                      </label>
                      {isOwner && (
                        <>
                          <label className="flex items-center gap-3 px-3 py-3">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-bold">
                                Freeze for everyone
                              </span>
                              <span className="block text-xs font-normal text-muted-foreground">
                                Hides progress for all members and stops new
                                people joining until you switch it back.
                              </span>
                            </span>
                            <Switch
                              checked={selected.frozen}
                              disabled={busy}
                              onCheckedChange={(on) =>
                                void run(() => hook.setFrozen(selected.id, on))
                              }
                              aria-label="Freeze circle for everyone"
                            />
                          </label>
                          <div className="flex flex-wrap items-center gap-2 px-3 py-3">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1.5 rounded-lg"
                              disabled={busy}
                              onClick={() =>
                                void run(() => hook.regenerateCode(selected.id))
                              }
                            >
                              <RefreshCw className="h-3.5 w-3.5" /> New invite
                              code
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1.5 rounded-lg text-destructive hover:text-destructive"
                              disabled={busy}
                              onClick={() =>
                                setConfirm({ kind: "delete", circle: selected })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Delete circle
                            </Button>
                          </div>
                        </>
                      )}
                      {!isOwner && (
                        <div className="px-3 py-3">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 rounded-lg text-destructive hover:text-destructive"
                            disabled={busy}
                            onClick={() =>
                              setConfirm({ kind: "leave", circle: selected })
                            }
                          >
                            <UserMinus className="h-3.5 w-3.5" /> Leave circle
                          </Button>
                        </div>
                      )}
                    </div>

                    {(message || error) && (
                      <p
                        role="alert"
                        className="flex items-center gap-1.5 text-xs font-semibold text-destructive"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />{" "}
                        {message ?? error}
                      </p>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!confirm}
        onOpenChange={(next) => !busy && !next && setConfirm(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === "delete"
                ? "Delete this circle?"
                : confirm?.kind === "leave"
                  ? "Leave this circle?"
                  : `Remove ${confirm?.kind === "remove" ? confirm.member.display_name : ""}?`}
            </DialogTitle>
            <DialogDescription>
              {confirm?.kind === "delete"
                ? `“${confirm.circle.name}” disappears for everyone in it. Your own habits aren't affected.`
                : confirm?.kind === "leave"
                  ? `You'll stop seeing “${confirm.circle.name}”. You can rejoin later with an invite code.`
                  : "They'll leave the circle. They can rejoin with the invite code unless you change it."}
            </DialogDescription>
          </DialogHeader>
          {message && (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void doConfirm()}
            >
              {busy
                ? "Working…"
                : confirm?.kind === "delete"
                  ? "Delete circle"
                  : confirm?.kind === "leave"
                    ? "Leave circle"
                    : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
