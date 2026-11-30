import { useCallback, useEffect, useRef, useState } from "react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/contexts/AuthContext"
import {
  CIRCLES_SQL_HINT,
  isMissingCirclesSchema,
  type Circle,
  type CircleMember,
  type CircleStats,
} from "@/lib/circles"

type Result = { error: string | null; data?: unknown }

const friendly = (message: string) =>
  isMissingCirclesSchema(message) ? CIRCLES_SQL_HINT : message

/**
 * Keeps this person's weekly summary fresh in the circles they share with.
 * Mount once for the whole app; it is a no-op until circles are set up.
 */
export function useCircleStatsSync(stats: CircleStats | null) {
  const { user } = useAuth()
  const userId = user?.id
  const lastSent = useRef("")
  const key = stats ? JSON.stringify(stats) : ""

  useEffect(() => {
    if (!userId || !stats) return
    if (key === lastSent.current) return
    const timer = window.setTimeout(async () => {
      // Only rows that are switched on and shared are updated; the rest stay put.
      const { error } = await supabase
        .from("circle_members")
        .update({ stats, stats_updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("paused", false)
        .eq("share_progress", true)
      if (!error) lastSent.current = key
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [userId, key, stats])
}

/** Everything the circles dialog needs: your circles, their members and the actions. */
export function useCircles(myStats: CircleStats | null) {
  const { user } = useAuth()
  const userId = user?.id
  const [circles, setCircles] = useState<Circle[]>([])
  const [members, setMembers] = useState<CircleMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)

  const load = useCallback(async () => {
    if (!userId) return
    const [circleResult, memberResult] = await Promise.all([
      supabase.from("circles").select("*").order("created_at"),
      supabase.from("circle_members").select("*").order("joined_at"),
    ])
    const failure = circleResult.error ?? memberResult.error
    if (failure) {
      setMissing(isMissingCirclesSchema(failure.message))
      setError(friendly(failure.message))
    } else {
      setMissing(false)
      setError(null)
      setCircles((circleResult.data ?? []) as Circle[])
      setMembers((memberResult.data ?? []) as CircleMember[])
    }
    setLoading(false)
  }, [userId])

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load()
    }, 45_000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [load])

  const run = async (
    action: () => PromiseLike<{
      data?: unknown
      error: { message: string } | null
    }>
  ): Promise<Result> => {
    const { data, error: failure } = await action()
    if (failure) return { error: friendly(failure.message) }
    await load()
    return { error: null, data }
  }

  const statsPatch = () =>
    myStats
      ? { stats: myStats, stats_updated_at: new Date().toISOString() }
      : {}

  return {
    circles,
    members,
    loading,
    error,
    missing,
    reload: load,

    create: (name: string, displayName: string) =>
      run(() =>
        supabase.rpc("create_circle", {
          p_name: name,
          p_display_name: displayName,
        })
      ),
    join: (code: string, displayName: string) =>
      run(() =>
        supabase.rpc("join_circle", {
          p_code: code,
          p_display_name: displayName,
        })
      ),
    leave: (circleId: string) =>
      run(() =>
        supabase
          .from("circle_members")
          .delete()
          .eq("circle_id", circleId)
          .eq("user_id", userId ?? "")
      ),
    removeMember: (circleId: string, memberId: string) =>
      run(() =>
        supabase
          .from("circle_members")
          .delete()
          .eq("circle_id", circleId)
          .eq("user_id", memberId)
      ),
    deleteCircle: (circleId: string) =>
      run(() => supabase.from("circles").delete().eq("id", circleId)),
    setFrozen: (circleId: string, frozen: boolean) =>
      run(() => supabase.from("circles").update({ frozen }).eq("id", circleId)),
    setPaused: (circleId: string, paused: boolean) =>
      run(() =>
        supabase
          .from("circle_members")
          .update({ paused, ...(paused ? {} : statsPatch()) })
          .eq("circle_id", circleId)
          .eq("user_id", userId ?? "")
      ),
    setSharing: (circleId: string, share: boolean) =>
      run(() =>
        supabase
          .from("circle_members")
          .update({ share_progress: share, ...(share ? statsPatch() : {}) })
          .eq("circle_id", circleId)
          .eq("user_id", userId ?? "")
      ),
    regenerateCode: (circleId: string) =>
      run(() => supabase.rpc("regenerate_circle_code", { p_circle: circleId })),
  }
}
