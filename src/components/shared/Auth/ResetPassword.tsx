import { useState } from "react"
import type { FormEvent } from "react"
import { supabase } from "@/lib/supabase"
import { usePageMeta } from "@/hooks/usePageMeta"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Loader2 } from "lucide-react"

const MIN_PASSWORD_LENGTH = 8

interface ResetPasswordProps {
  /** The account the reset link belongs to, shown so people know which one they are changing. */
  email: string | null
  /** Called once the new password is saved. */
  onDone: () => void
  /** Called when the person backs out; the recovery session is signed out. */
  onCancel: () => void | Promise<void>
}

/**
 * Shown instead of the app after someone follows a password reset link. The
 * link signs them in, so the app stays locked until they choose a new password.
 */
export function ResetPassword({ email, onDone, onCancel }: ResetPasswordProps) {
  usePageMeta("Reset password")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isLoading) return
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Your password must contain at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }
    if (password !== confirm) {
      setError("The two passwords don't match.")
      return
    }

    setIsLoading(true)
    setError(null)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) {
      setError(updateError.message)
      setIsLoading(false)
      return
    }
    onDone()
  }

  const handleCancel = async () => {
    setIsLoading(true)
    await onCancel()
  }

  const fieldClass =
    "h-11 rounded-xl border-border/80 bg-background/80 px-3 shadow-none focus-visible:ring-2 focus-visible:ring-primary/25"

  return (
    <main className="kaizen-desktop kaizen-auth-page flex min-h-screen items-center justify-center px-4 py-10 sm:px-6">
      <div className="w-full max-w-[440px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
            <img src="/light_icon.png" alt="Kaizen" className="h-10 w-10 object-contain" />
          </div>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground">Choose a new password</h1>
          <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            {email ? <>For <span className="font-semibold text-foreground">{email}</span>. </> : null}
            You'll go straight to your workspace afterwards.
          </p>
        </div>

        <Card className="kaizen-auth-window overflow-hidden border-border/70 shadow-xl">
          <CardHeader className="space-y-1 pb-4 text-center">
            <CardTitle className="text-xl font-bold tracking-tight">New password</CardTitle>
            <CardDescription>Use at least {MIN_PASSWORD_LENGTH} characters.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="new-password" className="text-sm font-semibold">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                  disabled={isLoading}
                  className={fieldClass}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="confirm-password" className="text-sm font-semibold">Confirm new password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  required
                  disabled={isLoading}
                  className={fieldClass}
                />
              </div>

              {error && (
                <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm font-medium text-destructive">
                  {error}
                </div>
              )}

              <Button
                type="submit"
                disabled={isLoading}
                className="mt-1 h-11 w-full rounded-xl bg-primary font-bold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
              >
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save new password
              </Button>
            </form>

            <div className="mt-4 border-t border-border/70 pt-4 text-center text-sm">
              <button
                type="button"
                onClick={() => void handleCancel()}
                disabled={isLoading}
                className="font-bold text-primary underline-offset-4 hover:underline disabled:opacity-50"
              >
                Cancel and sign out
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
