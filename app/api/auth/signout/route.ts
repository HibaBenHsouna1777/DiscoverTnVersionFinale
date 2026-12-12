import { NextResponse } from "next/server"
import { auth } from "@/lib/auth/better-auth"

// Plain HTML form target (used by the admin header): signs out, then redirects to /login.
export async function POST(request: Request) {
  const res = await auth.api.signOut({ headers: request.headers, asResponse: true })
  const redirect = NextResponse.redirect(new URL("/login", request.url), 303)
  for (const cookie of res.headers.getSetCookie()) redirect.headers.append("set-cookie", cookie)
  return redirect
}
