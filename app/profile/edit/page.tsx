"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useAuth } from "@/contexts/auth-context"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { GuideProfileForm, type MyGuide } from "@/components/guide-profile-form"
import { api, ApiError } from "@/lib/api-client"
import { useToast } from "@/hooks/use-toast"

// Signed-in only: middleware redirects visitors to /login.
export default function EditProfilePage() {
  const { user, refresh } = useAuth()
  const { toast } = useToast()

  const [name, setName] = useState("")
  const [isLocal, setIsLocal] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guide, setGuide] = useState<MyGuide | null>(null)
  const [guideLoaded, setGuideLoaded] = useState(false)

  useEffect(() => {
    if (!user) return
    setName(user.name ?? "")
    setIsLocal(user.is_local)
    api<{ guide: MyGuide | null }>("/api/guides/me")
      .then(({ guide }) => setGuide(guide))
      .catch(() => setGuide(null))
      .finally(() => setGuideLoaded(true))
  }, [user])

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsUpdating(true)
    setError(null)
    try {
      await api("/api/me", { method: "PATCH", body: { display_name: name.trim(), is_local: isLocal } })
      await refresh()
      toast({ title: "Saved", description: "Profile updated." })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update profile.")
    } finally {
      setIsUpdating(false)
    }
  }

  if (!user) return null

  return (
    <div className="container mx-auto px-4 py-12">
      <h1 className="mb-8 text-3xl font-bold">Edit Profile</h1>

      <Tabs defaultValue="profile">
        <TabsList className="mb-8">
          <TabsTrigger value="profile">Basic Information</TabsTrigger>
          {guide && <TabsTrigger value="guide">Guide Profile</TabsTrigger>}
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <CardHeader>
              <CardTitle>Profile Information</CardTitle>
              <CardDescription>Update your account details</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center gap-4">
                <Avatar className="h-20 w-20">
                  <AvatarImage src={user.avatar_url ?? `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}`} alt={name} />
                  <AvatarFallback>{name.charAt(0)}</AvatarFallback>
                </Avatar>
                <div>
                  <h3 className="text-lg font-semibold">{name || "Unknown User"}</h3>
                  <p className="text-sm text-gray-500">Email: {user.email}</p>
                </div>
              </div>

              <form onSubmit={handleUpdateProfile} className="space-y-4">
                <div>
                  <Label htmlFor="name">Full Name</Label>
                  <Input id="name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1" required maxLength={80} />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={isLocal} onChange={(e) => setIsLocal(e.target.checked)} />
                  I live in Tunisia (local prices for guided tours)
                </label>

                {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-600">{error}</div>}

                <div className="flex items-center justify-between">
                  {guideLoaded && !guide ? (
                    <Link href="/become-guide" className="text-sm text-primary hover:underline">Become a guide</Link>
                  ) : <span />}
                  <Button type="submit" disabled={isUpdating}>{isUpdating ? "Updating..." : "Update Profile"}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {guide && (
          <TabsContent value="guide">
            <Card>
              <CardHeader>
                <CardTitle>Guide Profile</CardTitle>
                <CardDescription>What visitors see before booking you</CardDescription>
              </CardHeader>
              <CardContent>
                <GuideProfileForm guide={guide} onSaved={setGuide} />
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
