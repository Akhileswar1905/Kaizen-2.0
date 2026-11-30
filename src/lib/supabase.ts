import { createClient } from "@supabase/supabase-js"
import { initOfflineSync, kaizenFetch } from "@/lib/offlineQueue"

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// `kaizenFetch` queues writes made while offline and reports failed saves
// (see offlineQueue.ts), so individual call sites need no offline handling.
export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: { fetch: kaizenFetch },
})

initOfflineSync(supabase, { url: supabaseUrl, anonKey: supabaseKey })
