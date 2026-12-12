import { createClient } from "@supabase/supabase-js"
import type { Database } from "@/types/supabase"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

// Keep static pages available and return a clear error when they attempt a database request.
export const supabase = createClient<Database>(
  supabaseUrl || "https://supabase.invalid",
  supabaseAnonKey || "unconfigured",
  isSupabaseConfigured() ? undefined : {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: async () => Response.json({ message: "Supabase is not configured" }, { status: 503 }),
    },
  },
)

// Create a Supabase client with the service role key for server-side operations
export const supabaseAdmin = supabaseUrl && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient<Database>(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : supabase // Fallback to regular client if service role key is not available

// Helper function to check if Supabase is properly configured
export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabaseAnonKey)
}

// Helper function to get image URL from Supabase Storage
export function getImageUrl(bucket: string, path: string): string {
  if (!path) return ""
  if (path.startsWith("http")) return path
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return path

  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`
}

// Export a createServerSupabaseClient function for compatibility
export function createServerSupabaseClient() {
  return supabaseAdmin
}
