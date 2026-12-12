"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CATEGORY_LABELS, STATUS_LABELS, type Place, type PlaceStatus } from "@/components/place-form"
import { api, ApiError } from "@/lib/api-client"
import { useToast } from "@/hooks/use-toast"

// Admin access is checked by app/admin/layout.tsx on the server and again by every API route.

type AdminGuide = {
  id: string; status: "pending" | "active" | "suspended"; display_name: string | null; email: string
  bio: string | null; languages: string[]; city_slugs: string[]; hourly_rate_tourist: string; created_at: string
}
type AdminUser = { id: string; email: string; display_name: string | null; is_local: boolean; roles: string[] }

const selectClass = "rounded-md border border-input bg-background px-3 py-2 text-sm"

function useNotify() {
  const { toast } = useToast()
  return (err: unknown) =>
    toast({ title: "Not done", description: err instanceof ApiError ? err.message : "Please try again.", variant: "destructive" })
}

function PlacesTable({ places, onStatus }: { places: Place[]; onStatus: (p: Place, s: PlaceStatus | "delete") => void }) {
  if (places.length === 0) return <p className="text-sm text-muted-foreground">Nothing here.</p>
  return (
    <ul className="divide-y">
      {places.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.image_url ? <img src={p.image_url} alt="" className="h-12 w-16 rounded object-cover" /> : <div className="h-12 w-16 rounded bg-muted" />}
            <div>
              <p className="font-medium">{p.name}</p>
              <p className="text-sm text-muted-foreground">{CATEGORY_LABELS[p.category] ?? p.category} · {p.city_name} · {new Date(p.created_at).toLocaleDateString()}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={p.status === "published" ? "default" : "secondary"}>{STATUS_LABELS[p.status]}</Badge>
            {p.status !== "published" && <Button size="sm" onClick={() => onStatus(p, "published")}>Publish</Button>}
            {p.status === "in_review" && <Button size="sm" variant="outline" onClick={() => onStatus(p, "draft")}>Send back</Button>}
            {p.status === "published" && <Button size="sm" variant="outline" onClick={() => onStatus(p, "archived")}>Unpublish</Button>}
            <Button asChild size="sm" variant="outline"><Link href={`/admin/places/${p.id}`}>Edit</Link></Button>
            <Button size="sm" variant="ghost" className="text-red-600" onClick={() => onStatus(p, "delete")}>Delete</Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

function PlacesTab({ status }: { status?: PlaceStatus }) {
  const notify = useNotify()
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [cities, setCities] = useState<{ slug: string; name: string }[]>([])
  const [city, setCity] = useState("")
  const [category, setCategory] = useState("")
  const [filterStatus, setFilterStatus] = useState<string>(status ?? "published")

  useEffect(() => { if (!status) api<{ slug: string; name: string }[]>("/api/cities").then(setCities).catch(() => {}) }, [status])

  const load = useCallback(() => {
    const q = new URLSearchParams({ status: status ?? filterStatus, limit: "200" })
    if (city) q.set("city_slug", city)
    if (category) q.set("category", category)
    api<{ places: Place[] }>(`/api/places?${q}`).then((r) => setPlaces(r.places)).catch(notify)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, filterStatus, city, category])
  useEffect(load, [load])

  const onStatus = async (p: Place, s: PlaceStatus | "delete") => {
    try {
      if (s === "delete") {
        if (!confirm(`Delete “${p.name}”? It will be archived and hidden everywhere.`)) return
        await api(`/api/places/${p.id}`, { method: "DELETE" })
      } else {
        await api(`/api/places/${p.id}`, { method: "PATCH", body: { status: s } })
      }
      load()
    } catch (err) { notify(err) }
  }

  return (
    <div className="space-y-4">
      {!status && (
        <div className="flex flex-wrap gap-3">
          <select className={selectClass} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className={selectClass} value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">All cities</option>
            {cities.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
          <select className={selectClass} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <Button asChild className="ml-auto"><Link href="/contribute">Add a place</Link></Button>
        </div>
      )}
      {places === null ? <p className="text-sm text-muted-foreground">Loading…</p> : <PlacesTable places={places} onStatus={onStatus} />}
    </div>
  )
}

function GuidesTab() {
  const notify = useNotify()
  const [status, setStatus] = useState("pending")
  const [guides, setGuides] = useState<AdminGuide[] | null>(null)
  const load = useCallback(() => {
    api<{ guides: AdminGuide[] }>(`/api/admin/guides?status=${status}`).then((r) => setGuides(r.guides)).catch(notify)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])
  useEffect(load, [load])

  const change = async (g: AdminGuide, s: AdminGuide["status"]) => {
    try { await api(`/api/admin/guides/${g.id}`, { method: "PATCH", body: { status: s } }); load() } catch (err) { notify(err) }
  }

  return (
    <div className="space-y-4">
      <select className={selectClass} value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="pending">Applications</option><option value="active">Active</option><option value="suspended">Suspended</option>
      </select>
      {guides === null ? <p className="text-sm text-muted-foreground">Loading…</p>
        : guides.length === 0 ? <p className="text-sm text-muted-foreground">Nothing here.</p>
        : (
          <ul className="divide-y">
            {guides.map((g) => (
              <li key={g.id} className="space-y-2 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{g.display_name ?? "—"} <span className="font-normal text-muted-foreground">· {g.email}</span></p>
                    <p className="text-sm text-muted-foreground">{g.city_slugs.join(", ")} · {g.languages.join(", ")} · {g.hourly_rate_tourist} DT/h</p>
                  </div>
                  <div className="flex gap-2">
                    {g.status !== "active" && <Button size="sm" onClick={() => change(g, "active")}>Approve</Button>}
                    {g.status !== "suspended" && <Button size="sm" variant="outline" onClick={() => change(g, "suspended")}>{g.status === "pending" ? "Reject" : "Suspend"}</Button>}
                  </div>
                </div>
                {g.bio && <p className="text-sm">{g.bio}</p>}
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

function UsersTab() {
  const notify = useNotify()
  const [q, setQ] = useState("")
  const [requests, setRequests] = useState(true)
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const load = useCallback(() => {
    const p = new URLSearchParams()
    if (q.trim()) p.set("q", q.trim())
    if (requests) p.set("local_requests", "1")
    api<{ users: AdminUser[] }>(`/api/admin/users?${p}`).then((r) => setUsers(r.users)).catch(notify)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, requests])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  const toggle = async (u: AdminUser, role: string) => {
    const has = u.roles.includes(role)
    try {
      await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: has ? { remove_roles: [role] } : { add_roles: [role] } })
      load()
    } catch (err) { notify(err) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input placeholder="Search by name or e-mail" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={requests} onChange={(e) => setRequests(e.target.checked)} />
          Only people waiting to be confirmed as locals
        </label>
      </div>
      {users === null ? <p className="text-sm text-muted-foreground">Loading…</p>
        : users.length === 0 ? <p className="text-sm text-muted-foreground">Nobody found.</p>
        : (
          <ul className="divide-y">
            {users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{u.display_name ?? "—"} <span className="font-normal text-muted-foreground">· {u.email}</span></p>
                  <p className="text-sm text-muted-foreground">{u.roles.join(", ") || "no role"}{u.is_local ? " · says they live in Tunisia" : ""}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant={u.roles.includes("local") ? "outline" : "default"} onClick={() => toggle(u, "local")}>
                    {u.roles.includes("local") ? "Remove local" : "Confirm local"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => toggle(u, "admin")}>
                    {u.roles.includes("admin") ? "Remove admin" : "Make admin"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

export default function AdminPage() {
  return (
    <div className="container mx-auto px-4 py-8">
      <h1 className="mb-6 text-3xl font-bold">Administration</h1>
      <Tabs defaultValue="queue">
        <TabsList className="mb-6">
          <TabsTrigger value="queue">Review queue</TabsTrigger>
          <TabsTrigger value="places">Places</TabsTrigger>
          <TabsTrigger value="guides">Guides</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
        </TabsList>
        <TabsContent value="queue">
          <Card>
            <CardHeader><CardTitle>Places waiting for review</CardTitle><CardDescription>Proposed by locals and guides.</CardDescription></CardHeader>
            <CardContent><PlacesTab status="in_review" /></CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="places">
          <Card><CardHeader><CardTitle>All places</CardTitle></CardHeader><CardContent><PlacesTab /></CardContent></Card>
        </TabsContent>
        <TabsContent value="guides">
          <Card><CardHeader><CardTitle>Guides</CardTitle></CardHeader><CardContent><GuidesTab /></CardContent></Card>
        </TabsContent>
        <TabsContent value="users">
          <Card><CardHeader><CardTitle>Users</CardTitle></CardHeader><CardContent><UsersTab /></CardContent></Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
