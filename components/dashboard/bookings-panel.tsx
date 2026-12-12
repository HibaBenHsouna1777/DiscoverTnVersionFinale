"use client"

import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { api, ApiError } from "@/lib/api-client"
import { useToast } from "@/hooks/use-toast"

type Booking = {
  id: string
  status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show"
  starts_at: string
  hours: number
  total_price: string
  net_amount: string
  currency: string
  notes: string | null
  guide_name: string | null
  tourist_name: string | null
  city_name: string | null
}

const STATUS: Record<Booking["status"], string> = {
  pending: "Pending", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No-show",
}

/** The bookings I made (as="tourist") or received (as="guide"), with the actions each side may take. */
export function BookingsPanel({ as }: { as: "tourist" | "guide" }) {
  const { toast } = useToast()
  const [bookings, setBookings] = useState<Booking[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(() => {
    api<{ bookings: Booking[] }>(`/api/bookings?as=${as}`).then((r) => setBookings(r.bookings)).catch(() => setBookings([]))
  }, [as])
  useEffect(load, [load])

  const setStatus = async (id: string, status: Booking["status"]) => {
    setBusy(id)
    try {
      await api(`/api/bookings/${id}`, { method: "PATCH", body: { status } })
      load()
    } catch (err) {
      toast({ title: "Not changed", description: err instanceof ApiError ? err.message : "Please try again.", variant: "destructive" })
    } finally {
      setBusy(null)
    }
  }

  const actions = (b: Booking): [Booking["status"], string][] => {
    if (as === "tourist") return b.status === "pending" || b.status === "confirmed" ? [["cancelled", "Cancel"]] : []
    if (b.status === "pending") return [["confirmed", "Confirm"], ["cancelled", "Decline"]]
    if (b.status === "confirmed") return [["completed", "Mark done"], ["no_show", "No-show"], ["cancelled", "Cancel"]]
    return []
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{as === "guide" ? "Tours booked with you" : "My bookings"}</CardTitle>
        <CardDescription>{as === "guide" ? "Confirm new requests and close tours once done." : "Tours you booked with our guides."}</CardDescription>
      </CardHeader>
      <CardContent>
        {bookings === null ? <p className="text-sm text-muted-foreground">Loading…</p>
          : bookings.length === 0 ? <p className="text-sm text-muted-foreground">No bookings yet.</p>
          : (
            <ul className="divide-y">
              {bookings.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium">
                      {as === "guide" ? b.tourist_name ?? "Visitor" : b.guide_name ?? "Guide"}
                      {b.city_name && <span className="font-normal text-muted-foreground"> · {b.city_name}</span>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {new Date(b.starts_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {b.hours} h ·{" "}
                      {as === "guide" ? `${b.net_amount} ${b.currency} for you` : `${b.total_price} ${b.currency}`}
                    </p>
                    {b.notes && <p className="mt-1 text-sm">{b.notes}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={b.status === "confirmed" ? "default" : "secondary"}>{STATUS[b.status]}</Badge>
                    {actions(b).map(([status, label]) => (
                      <Button key={status} size="sm" variant={status === "cancelled" || status === "no_show" ? "outline" : "default"}
                        disabled={busy === b.id} onClick={() => setStatus(b.id, status)}>{label}</Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </CardContent>
    </Card>
  )
}
