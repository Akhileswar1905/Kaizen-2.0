import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import type { User } from "@supabase/supabase-js"
import {
  Download,
  Loader2,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import { supabase } from "@/lib/supabase"
import { clearOfflineQueue } from "@/lib/offlineQueue"
import { downloadJson, exportMyData } from "@/lib/dataExport"
import { useAuth } from "@/contexts/AuthContext"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

const MIN_PASSWORD_LENGTH = 8
const RESEND_COOLDOWN_SECONDS = 30
const DELETE_PHRASE = "DELETE"

const ACCOUNT_SQL_HINT =
  "Account deletion isn't set up yet. Run supabase/account_management.sql in your Supabase SQL Editor, then try again."

/** True when the delete_my_account() function has not been created in the database yet. */
function isMissingAccountSchema(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /could not find the function|function .*delete_my_account.* does not exist/i.test(
      error.message ?? ""
    )
  )
}

/** Forget what this app stored in the browser (settings caches, drafts, timers). */
function clearAppStorage() {
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const keys: string[] = []
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (key && (key.startsWith("kaizen") || key === "study_studio_local_draft")) {
          keys.push(key)
        }
      }
      keys.forEach((key) => storage.removeItem(key))
    } catch {
      // Storage may be blocked; there is nothing to clear then.
    }
  }
}

function providersOf(user: User): string[] {
  const found = new Set<string>()
  const list: unknown = user.app_metadata.providers
  if (Array.isArray(list)) {
    for (const item of list) if (typeof item === "string") found.add(item)
  }
  if (typeof user.app_metadata.provider === "string") found.add(user.app_metadata.provider)
  for (const identity of user.identities ?? []) found.add(identity.provider)
  return [...found]
}

function providerLabel(provider: string): string {
  if (provider === "email") return "Email and password"
  if (provider === "github") return "GitHub"
  return provider.charAt(0).toUpperCase() + provider.slice(1)
}

function useCooldown() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (seconds <= 0) return
    const timer = window.setTimeout(() => setSeconds((current) => current - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])
  return [seconds, setSeconds] as const
}

type ExportState =
  | { status: "idle" }
  | { status: "running"; done: number; total: number; table: string }
  | { status: "done"; rows: number; tables: number; failed: string[] }
  | { status: "error"; message: string }

function useDataExport(userId: string) {
  const [state, setState] = useState<ExportState>({ status: "idle" })

  const run = async () => {
    setState({ status: "running", done: 0, total: 0, table: "" })
    try {
      const result = await exportMyData(userId, (done, total, table) =>
        setState({ status: "running", done, total, table })
      )
      const stamp = new Date().toISOString().slice(0, 10)
      downloadJson(`kaizen-export-${stamp}.json`, result)
      const rows = Object.values(result.tables).reduce((sum, list) => sum + list.length, 0)
      setState({
        status: "done",
        rows,
        tables: Object.keys(result.tables).length,
        failed: result.errors.map((item) => item.table),
      })
    } catch (cause: unknown) {
      setState({
        status: "error",
        message: cause instanceof Error ? cause.message : "Couldn't export your data.",
      })
    }
  }

  return [state, run] as const
}

function ExportStatus({ state }: { state: ExportState }) {
  if (state.status === "idle") return null
  if (state.status === "running") {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        Exporting… {state.done} of {state.total || "…"}
        {state.table ? ` (${state.table})` : ""}
      </p>
    )
  }
  if (state.status === "error") {
    return (
      <p role="alert" className="text-xs font-semibold text-destructive">
        {state.message}
      </p>
    )
  }
  return (
    <div role="status" className="space-y-1 text-xs text-muted-foreground">
      <p>
        Saved {state.rows} {state.rows === 1 ? "row" : "rows"} from {state.tables}{" "}
        {state.tables === 1 ? "table" : "tables"}.
      </p>
      {state.failed.length > 0 && (
        <p>
          Some parts couldn't be read and are listed under "errors" in the file:{" "}
          {state.failed.join(", ")}.
        </p>
      )}
    </div>
  )
}

function Message({ kind, children }: { kind: "error" | "ok"; children: React.ReactNode }) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={cn(
        "rounded-xl border px-3 py-2 text-xs font-semibold",
        kind === "error"
          ? "border-destructive/30 bg-destructive/5 text-destructive"
          : "border-primary/20 bg-primary/5 text-foreground"
      )}
    >
      {children}
    </p>
  )
}

export function AccountPanel() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState<"local" | "global" | null>(null)
  const [confirmGlobal, setConfirmGlobal] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useCooldown()
  const [verifyMessage, setVerifyMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null)
  const [resending, setResending] = useState(false)

  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [changingPassword, setChangingPassword] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null)

  const [exportState, runExport] = useDataExport(user?.id ?? "")

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteText, setDeleteText] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  if (!user) return null

  const providers = providersOf(user)
  const hasPassword = providers.includes("email")
  const verified = Boolean(user.email_confirmed_at)
  const exporting = exportState.status === "running"

  const handleSignOut = async (scope: "local" | "global") => {
    setSigningOut(scope)
    setSignOutError(null)
    const { error } = await signOut(scope)
    if (error) {
      setSignOutError(
        scope === "global"
          ? `Couldn't sign out of all devices: ${error}`
          : `Couldn't sign out: ${error}`
      )
      setSigningOut(null)
      return
    }
    navigate("/login", { replace: true })
  }

  const handleResend = async () => {
    if (!user.email || resending || resendCooldown > 0) return
    setResending(true)
    setVerifyMessage(null)
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: user.email,
      options: { emailRedirectTo: window.location.origin },
    })
    setResending(false)
    if (error) {
      setVerifyMessage({ kind: "error", text: error.message })
      return
    }
    setVerifyMessage({ kind: "ok", text: "Confirmation email sent. Check your inbox (and spam folder)." })
    setResendCooldown(RESEND_COOLDOWN_SECONDS)
  }

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (changingPassword) return
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setPasswordMessage({
        kind: "error",
        text: `Your password must contain at least ${MIN_PASSWORD_LENGTH} characters.`,
      })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ kind: "error", text: "The two passwords don't match." })
      return
    }
    setChangingPassword(true)
    setPasswordMessage(null)
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    setChangingPassword(false)
    if (error) {
      const needsFreshLogin = /reauthenticat/i.test(error.message)
      setPasswordMessage({
        kind: "error",
        text: needsFreshLogin
          ? "For your safety, sign out and sign back in, then try changing your password again."
          : error.message,
      })
      return
    }
    setNewPassword("")
    setConfirmPassword("")
    setPasswordMessage({ kind: "ok", text: "Password updated." })
  }

  const openDelete = () => {
    setDeleteText("")
    setDeleteError(null)
    setDeleteOpen(true)
  }

  const handleDelete = async () => {
    if (deleting || deleteText.trim() !== DELETE_PHRASE) return
    setDeleting(true)
    setDeleteError(null)
    const { error } = await supabase.rpc("delete_my_account")
    if (error) {
      setDeleteError(isMissingAccountSchema(error) ? ACCOUNT_SQL_HINT : error.message)
      setDeleting(false)
      return
    }
    // The account and all of its data are gone: forget everything held locally too.
    clearOfflineQueue()
    clearAppStorage()
    await signOut("local")
    clearAppStorage()
    navigate("/login", { replace: true })
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-bold">Your account</h3>
          <p className="mt-1 text-xs text-muted-foreground">How you sign in to Kaizen.</p>
        </div>
        <dl className="divide-y divide-border/50 rounded-xl border border-border/70 text-sm">
          <div className="flex flex-col gap-0.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <dt className="text-xs font-semibold text-muted-foreground">Email</dt>
            <dd className="min-w-0 truncate font-semibold">{user.email ?? "Not set"}</dd>
          </div>
          <div className="flex flex-col gap-0.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <dt className="text-xs font-semibold text-muted-foreground">Email status</dt>
            <dd
              className={cn(
                "inline-flex items-center gap-1.5 font-semibold",
                verified ? "text-primary" : "text-destructive"
              )}
            >
              {verified ? (
                <>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Verified
                </>
              ) : (
                <>
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" /> Not verified
                </>
              )}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <dt className="text-xs font-semibold text-muted-foreground">Signed in with</dt>
            <dd className="font-semibold">
              {providers.length > 0 ? providers.map(providerLabel).join(", ") : "Unknown"}
            </dd>
          </div>
        </dl>
        {!verified && hasPassword && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              Confirm your email so you can always recover your account.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-full rounded-lg sm:w-auto"
              onClick={() => void handleResend()}
              disabled={resending || resendCooldown > 0}
            >
              {resendCooldown > 0
                ? `Resend confirmation email (${resendCooldown}s)`
                : "Resend confirmation email"}
            </Button>
            {verifyMessage && <Message kind={verifyMessage.kind}>{verifyMessage.text}</Message>}
          </div>
        )}
      </section>

      <section className="space-y-3 border-t border-border/60 pt-5">
        <div>
          <h3 className="text-sm font-bold">Sign out</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Lost a phone or used a shared computer? Sign out everywhere.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            className="h-10 w-full gap-2 rounded-xl sm:w-auto"
            disabled={signingOut !== null}
            onClick={() => void handleSignOut("local")}
          >
            {signingOut === "local" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="h-4 w-4" aria-hidden="true" />
            )}
            Sign out
          </Button>
          {!confirmGlobal && (
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full rounded-xl sm:w-auto"
              disabled={signingOut !== null}
              onClick={() => setConfirmGlobal(true)}
            >
              Sign out of all devices
            </Button>
          )}
        </div>
        {confirmGlobal && (
          <div
            role="group"
            aria-label="Confirm signing out of all devices"
            className="space-y-2 rounded-xl border border-border/70 bg-muted/40 p-3"
          >
            <p className="text-xs">
              This signs you out on every phone and computer, including this one. You'll need to
              sign in again everywhere.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="destructive"
                className="h-9 w-full rounded-lg sm:w-auto"
                disabled={signingOut !== null}
                onClick={() => void handleSignOut("global")}
              >
                {signingOut === "global" && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Yes, sign out everywhere
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-9 w-full rounded-lg sm:w-auto"
                disabled={signingOut !== null}
                onClick={() => setConfirmGlobal(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
        {signOutError && <Message kind="error">{signOutError}</Message>}
      </section>

      {hasPassword && (
        <section className="space-y-3 border-t border-border/60 pt-5">
          <div>
            <h3 className="text-sm font-bold">Change password</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Use at least {MIN_PASSWORD_LENGTH} characters.
            </p>
          </div>
          <form onSubmit={handleChangePassword} className="grid gap-3">
            <div className="grid gap-2">
              <Label htmlFor="account-new-password">New password</Label>
              <Input
                id="account-new-password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={changingPassword}
                className="h-10"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="account-confirm-password">Confirm new password</Label>
              <Input
                id="account-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={changingPassword}
                className="h-10"
              />
            </div>
            {passwordMessage && <Message kind={passwordMessage.kind}>{passwordMessage.text}</Message>}
            <Button
              type="submit"
              className="h-10 w-full rounded-xl sm:w-auto sm:self-start"
              disabled={changingPassword}
            >
              {changingPassword && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Update password
            </Button>
          </form>
        </section>
      )}

      <section className="space-y-3 border-t border-border/60 pt-5">
        <div>
          <h3 className="text-sm font-bold">Your data</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Download everything Kaizen has saved for you as a JSON file.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-10 w-full gap-2 rounded-xl sm:w-auto"
          disabled={exporting}
          onClick={() => void runExport()}
        >
          {exporting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          Export my data (JSON)
        </Button>
        <ExportStatus state={exportState} />
      </section>

      <section className="space-y-3 rounded-xl border border-destructive/30 p-3 sm:p-4">
        <div>
          <h3 className="text-sm font-bold text-destructive">Danger zone</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Deleting your account permanently removes you and everything you've saved. This
            can't be undone.
          </p>
        </div>
        <Button
          type="button"
          variant="destructive"
          className="h-10 w-full gap-2 rounded-xl sm:w-auto"
          onClick={openDelete}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Delete account…
        </Button>
      </section>

      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteOpen(open)
        }}
      >
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              This permanently deletes your login and all of your data: habits, notes, journals,
              expenses, projects, pages, progress and settings. Circles you own are deleted for
              every member. Nobody, including us, can bring it back.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 rounded-xl border border-border/70 bg-muted/40 p-3">
            <p className="text-xs">Want a copy first? Export it before you delete.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-full gap-2 rounded-lg sm:w-auto"
              disabled={exporting || deleting}
              onClick={() => void runExport()}
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              Export my data first
            </Button>
            <ExportStatus state={exportState} />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="delete-account-confirm">
              Type {DELETE_PHRASE} to confirm
            </Label>
            <Input
              id="delete-account-confirm"
              value={deleteText}
              onChange={(event) => setDeleteText(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={deleting}
              placeholder={DELETE_PHRASE}
              className="h-10"
            />
          </div>

          {deleteError && <Message kind="error">{deleteError}</Message>}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={deleting || deleteText.trim() !== DELETE_PHRASE}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {deleting ? "Deleting…" : "Permanently delete my account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
