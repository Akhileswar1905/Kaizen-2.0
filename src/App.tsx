import { Suspense, lazy } from "react"
import { HashRouter as Router, Routes, Route, Navigate, useLocation } from "react-router-dom"
import { AuthProvider } from "@/contexts/AuthContext"
import { GamificationProvider } from "@/contexts/GamificationContext"
import { WorkspaceProvider } from "@/contexts/WorkspaceContext"
import { NotificationProvider } from "@/contexts/NotificationContext"
import { ProtectedRoute } from "@/components/shared/Routes/ProtectedRoute"
import { Auth } from "@/components/shared/Auth/Auth"
import { ErrorBoundary } from "@/components/shared/ErrorBoundary"
import { SyncStatus } from "@/components/shared/Widgets/SyncStatus"

// Route-level code splitting: the login page doesn't download the whole app.
const KaizenTracker = lazy(() => import("./components/shared/Views/Kaizen"))
const SharedPageView = lazy(() =>
  import("./components/shared/Views/SharedPageView").then((m) => ({ default: m.SharedPageView }))
)
const SharedNoteView = lazy(() =>
  import("./components/shared/Views/SharedNoteView").then((m) => ({ default: m.SharedNoteView }))
)

function RouteFallback() {
  return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Loading Kaizen...</div>
}

/** Catches a crashing screen and clears itself when the user navigates elsewhere. */
function RoutedBoundary({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary fullScreen resetKeys={[pathname]}>
      {children}
    </ErrorBoundary>
  )
}

export function App() {
  return (
    <ErrorBoundary fullScreen>
    <AuthProvider>
      <WorkspaceProvider>
        <NotificationProvider>
          <GamificationProvider>
            <Router>
              <RoutedBoundary>
              <Suspense fallback={<RouteFallback />}>
              <Routes>
                {/* Public Route - The Login Page */}
                <Route path="/login" element={<Auth />} />

                {/* Public - a page someone shared by link */}
                <Route path="/share/:token" element={<SharedPageView />} />
                <Route path="/share-note/:token" element={<SharedNoteView />} />

                {/* Protected Routes - Only accessible if logged in */}
                <Route element={<ProtectedRoute />}>
                  {/* Your main app is now locked securely inside this block */}
                  <Route path="/" element={<KaizenTracker />} />

                  {/* Future routes (like /finance) will go right here! */}
                </Route>

                {/* Catch-all: If a user types a random URL, send them back to the dashboard (or login) */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              </Suspense>
              </RoutedBoundary>
            </Router>
            <SyncStatus />
          </GamificationProvider>
        </NotificationProvider>
      </WorkspaceProvider>
    </AuthProvider>
    </ErrorBoundary>
  )
}

export default App
