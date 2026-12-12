"use client"

import { useState, useEffect } from "react"
import Image from "next/image"
import { api, ApiError } from "@/lib/api-client"
import { useAuth } from "@/contexts/auth-context"
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { StarIcon } from "lucide-react"
import { useToast } from "@/hooks/use-toast"

interface Review {
  id: string
  user_id: string
  rating: number
  body: string | null
  created_at: string
  author_name: string | null
  author_avatar: string | null
  mine: boolean
}

export type ReviewTarget = { city_slug: string } | { place_id: string } | { guide_id: string }

/** Reviews of a city, place or guide, with a form to add or replace one's own review. */
export default function ReviewsSection({ target, name }: { target: ReviewTarget; name: string }) {
  const [key, value] = Object.entries(target)[0]
  const { user } = useAuth()
  const { toast } = useToast()
  const [reviews, setReviews] = useState<Review[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [newReview, setNewReview] = useState("")
  const [newRating, setNewRating] = useState(5)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setError(null)
    api<{ reviews: Review[] }>(`/api/reviews?${key}=${encodeURIComponent(value)}`)
      .then(({ reviews }) => { if (!cancelled) setReviews(reviews) })
      .catch(() => { if (!cancelled) setError("Failed to load reviews. Please try again later.") })
      .finally(() => { if (!cancelled) setIsLoading(false) })
    return () => { cancelled = true }
  }, [key, value, user?.id])

  const handleSubmitReview = async () => {
    if (!user) {
      toast({ title: "Login Required", description: "You must be logged in to submit a review.", variant: "destructive" })
      return
    }
    if (!newReview.trim()) {
      toast({ title: "Review Required", description: "Please enter a review comment.", variant: "destructive" })
      return
    }

    setIsSubmitting(true)
    try {
      const { review } = await api<{ review: Review }>("/api/reviews", {
        body: { ...target, rating: newRating, body: newReview.trim() },
      })
      // One review per user and target: a second one replaces the first.
      const mine: Review = { ...review, user_id: user.id, author_name: user.name || null, author_avatar: user.avatar_url ?? null, mine: true }
      setReviews((list) => [mine, ...list.filter((r) => !r.mine)])
      setNewReview("")
      setNewRating(5)
      toast({ title: "Review Submitted", description: "Thank you for your review!" })
    } catch (err) {
      toast({ title: "Error", description: err instanceof ApiError ? err.message : "Failed to submit your review.", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await api(`/api/reviews/${id}`, { method: "DELETE" })
      setReviews((list) => list.filter((r) => r.id !== id))
    } catch {
      toast({ title: "Error", description: "Could not delete the review.", variant: "destructive" })
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-8">
        <h2 className="text-2xl font-bold">Reviews for {name}</h2>
        <div className="flex min-h-[200px] items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-t-2 border-primary"></div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded relative" role="alert">
        <strong className="font-bold">Error: </strong>
        <span className="block sm:inline">{error}</span>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <h2 className="text-2xl font-bold">Reviews for {name}</h2>

      {/* Review Form */}
      <Card>
        <CardHeader>
          <h3 className="text-lg font-medium">Write a Review</h3>
        </CardHeader>
        <CardContent>
          <div className="mb-4">
            <div className="flex items-center mb-2">
              <p className="mr-2">Rating:</p>
              <div className="flex">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button key={star} type="button" onClick={() => setNewRating(star)} className="focus:outline-none">
                    <StarIcon
                      className={`h-6 w-6 ${star <= newRating ? "text-yellow-400 fill-yellow-400" : "text-gray-300"}`}
                    />
                  </button>
                ))}
              </div>
            </div>
            <Textarea
              placeholder="Share your experience..."
              value={newReview}
              onChange={(e) => setNewReview(e.target.value)}
              className="min-h-32"
              disabled={!user}
            />
          </div>
        </CardContent>
        <CardFooter>
          <Button onClick={handleSubmitReview} disabled={isSubmitting || !user}>
            {isSubmitting ? "Submitting..." : "Submit Review"}
          </Button>
          {!user && (
            <p className="ml-4 text-sm text-gray-500">
              Please{" "}
              <a href="/login" className="text-primary hover:underline">
                login
              </a>{" "}
              to submit a review
            </p>
          )}
        </CardFooter>
      </Card>

      {/* Reviews List */}
      <div className="space-y-4">
        {reviews.length > 0 ? (
          reviews.map((review) => (
            <Card key={review.id}>
              <CardContent className="pt-6">
                <div className="flex items-start">
                  <div className="relative h-10 w-10 rounded-full overflow-hidden mr-4">
                    <Image
                      src={review.author_avatar || `/placeholder.svg?height=40&width=40&query=user`}
                      alt={review.author_name || "User"}
                      fill
                      className="object-cover"
                    />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <h4 className="font-medium">{review.author_name || "Anonymous"}</h4>
                      <div className="flex">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <StarIcon
                            key={star}
                            className={`h-4 w-4 ${
                              star <= review.rating ? "text-yellow-400 fill-yellow-400" : "text-gray-300"
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-sm text-gray-500 mb-2">{new Date(review.created_at).toLocaleDateString()}</p>
                    <p className="text-gray-700">{review.body}</p>
                    {review.mine && (
                      <button type="button" onClick={() => handleDelete(review.id)} className="mt-2 text-xs text-red-600 hover:underline">
                        Delete my review
                      </button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))
        ) : (
          <div className="text-center py-12 bg-gray-50 rounded-lg">
            <p className="text-gray-500 mb-4">No reviews yet for {name}</p>
            <p className="text-sm text-gray-500">Be the first to share your experience!</p>
          </div>
        )}
      </div>
    </div>
  )
}
