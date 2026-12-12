"use client"

import type React from "react"
import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { authClient } from "@/lib/auth/client"

/** The signed-in user as the UI uses it: identity plus profile and role flags (from /api/me). */
export type AppUser = {
  id: string
  email: string
  name: string
  avatar_url: string | null
  locale: string
  interests: string[]
  roles: string[]
  is_admin: boolean
  is_guide: boolean
  is_local: boolean
  is_tourist: boolean
}

type AuthResult = { error: { message: string } | null }

type AuthContextType = {
  user: AppUser | null
  /** Kept for components that only check whether someone is signed in. */
  session: { user: { id: string; email: string } } | null
  isLoading: boolean
  signIn: (email: string, password: string) => Promise<AuthResult>
  signUp: (email: string, password: string, name?: string) => Promise<AuthResult>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = authClient.useSession()
  const [user, setUser] = useState<AppUser | null>(null)
  const [loadingProfile, setLoadingProfile] = useState(false)

  const refresh = useCallback(async () => {
    setLoadingProfile(true)
    try {
      const res = await fetch("/api/me", { cache: "no-store" })
      const body = await res.json()
      setUser(body.user ?? null)
    } catch (err) {
      console.error("Could not load profile:", err)
      setUser(null)
    } finally {
      setLoadingProfile(false)
    }
  }, [])

  const sessionUserId = session?.user?.id
  useEffect(() => {
    if (sessionUserId) void refresh()
    else setUser(null)
  }, [sessionUserId, refresh])

  const signIn = async (email: string, password: string): Promise<AuthResult> => {
    const { error } = await authClient.signIn.email({ email, password })
    return { error: error ? { message: error.message ?? "Sign in failed" } : null }
  }

  const signUp = async (email: string, password: string, name?: string): Promise<AuthResult> => {
    const { error } = await authClient.signUp.email({ email, password, name: name || email.split("@")[0] })
    return { error: error ? { message: error.message ?? "Sign up failed" } : null }
  }

  const signOut = async () => {
    await authClient.signOut()
    setUser(null)
  }

  const value: AuthContextType = {
    user,
    session: session?.user ? { user: { id: session.user.id, email: session.user.email } } : null,
    isLoading: isPending || loadingProfile,
    signIn,
    signUp,
    signOut,
    refresh,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}
