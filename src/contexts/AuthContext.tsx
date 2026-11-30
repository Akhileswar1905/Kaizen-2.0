import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { clearOfflineQueue } from '@/lib/offlineQueue'
import { ResetPassword } from '@/components/shared/Auth/ResetPassword'

export type SignOutScope = 'local' | 'global'

interface AuthContextType {
  session: Session | null
  user: User | null
  /** 'local' signs out this device only; 'global' signs out every device. */
  signOut: (scope?: SignOutScope) => Promise<{ error: string | null }>
  /** True while the user arrived through a password reset link and still has to choose a new password. */
  isRecovery: boolean
  /** Leaves the password-reset step (after the password was changed). */
  clearRecovery: () => void
  /** A problem with the link the user just followed (expired reset link, for example). */
  linkError: string | null
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  signOut: async () => ({ error: null }),
  isRecovery: false,
  clearRecovery: () => {},
  linkError: null,
})

// --- Password recovery -------------------------------------------------------
//
// The reset email links back to `window.location.origin#access_token=...&type=recovery`
// (implicit flow). supabase-js reads that hash while the client is created,
// stores a FULL session and only then emits PASSWORD_RECOVERY. A full session is
// indistinguishable from a normal login, so we must not rely on the event alone:
//   1. The URL is inspected here, at module load, before supabase-js clears the
//      hash and before anything renders, so there is no flash of the app.
//   2. A flag in localStorage remembers "this session still owes a new
//      password", so closing the tab or reloading cannot turn the recovery
//      session into a normal login.
const RECOVERY_FLAG = 'kaizen-recovery-pending'

function readRecoveryFlag(): boolean {
  try {
    return window.localStorage.getItem(RECOVERY_FLAG) === '1'
  } catch {
    return false
  }
}

function writeRecoveryFlag(pending: boolean) {
  try {
    if (pending) window.localStorage.setItem(RECOVERY_FLAG, '1')
    else window.localStorage.removeItem(RECOVERY_FLAG)
  } catch {
    // Storage can be blocked (private mode); the in-memory state still works.
  }
}

interface UrlAuthState {
  recovery: boolean
  error: string | null
}

function inspectAuthUrl(): UrlAuthState {
  if (typeof window === 'undefined') return { recovery: false, error: null }
  const hash = window.location.hash.replace(/^#/, '')
  // Router paths look like "#/page"; auth redirects look like "#key=value&...".
  if (!hash || hash.startsWith('/')) return { recovery: false, error: null }
  const params = new URLSearchParams(hash)
  if (params.get('access_token') && params.get('type') === 'recovery') {
    return { recovery: true, error: null }
  }
  const description = params.get('error_description')
  if (params.get('error') || description) {
    const expired = params.get('error_code') === 'otp_expired'
    return {
      recovery: false,
      error: expired
        ? 'That link has expired or was already used. Request a new one and try again.'
        : (description ?? 'That link did not work. Please try again.'),
    }
  }
  return { recovery: false, error: null }
}

const URL_AUTH_STATE = inspectAuthUrl()
if (URL_AUTH_STATE.recovery) writeRecoveryFlag(true)

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [isRecovery, setIsRecovery] = useState(() => URL_AUTH_STATE.recovery || readRecoveryFlag())

  useEffect(() => {
    // Get the active session when the app loads
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (!session) {
        // An expired/invalid reset link leaves no session: nothing to recover.
        writeRecoveryFlag(false)
        setIsRecovery(false)
      }
      setLoading(false)
    })

    // Listen for changes (like logging in or out)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        writeRecoveryFlag(true)
        setIsRecovery(true)
      } else if (event === 'SIGNED_OUT') {
        writeRecoveryFlag(false)
        setIsRecovery(false)
      }
      setSession(session)
      setUser(session?.user ?? null)
      setLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  const clearRecovery = useCallback(() => {
    writeRecoveryFlag(false)
    setIsRecovery(false)
  }, [])

  const signOut = useCallback(async (scope?: SignOutScope) => {
    // Anything but an explicit 'global' (e.g. an event passed by an onClick) is a local sign-out.
    const effectiveScope: SignOutScope = scope === 'global' ? 'global' : 'local'
    const { error } = await supabase.auth.signOut({ scope: effectiveScope })
    // If a global sign-out could not reach the server the user is still signed in,
    // so keep their unsynced changes; otherwise nothing may leak to the next account.
    if (!error || effectiveScope === 'local') {
      clearOfflineQueue()
      writeRecoveryFlag(false)
    }
    return { error: error ? error.message : null }
  }, [])

  const value = useMemo<AuthContextType>(
    () => ({
      session,
      user,
      signOut,
      isRecovery,
      clearRecovery,
      linkError: URL_AUTH_STATE.error,
    }),
    [session, user, signOut, isRecovery, clearRecovery]
  )

  // Don't render the app until we know if they are logged in or not
  if (loading) {
    return( <div className="flex min-h-screen items-center justify-center">Loading Kaizen...</div>)
  }

  return (
    <AuthContext.Provider value={value}>
      {/* A reset link signs the user in, but the app stays locked until a new password is set. */}
      {isRecovery && session ? (
        <ResetPassword
          email={session.user.email ?? null}
          onDone={() => {
            // Set the route first: the router mounts (reading the hash) when recovery clears.
            window.location.hash = '#/'
            clearRecovery()
          }}
          onCancel={async () => {
            await signOut('local')
            window.location.hash = '#/login'
            clearRecovery()
          }}
        />
      ) : (
        children
      )}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
