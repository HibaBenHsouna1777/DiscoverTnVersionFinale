import { NextResponse, type NextRequest } from "next/server"
import { getSessionCookie } from "better-auth/cookies"

// Fast check at the edge: no session cookie, no entry. This only reads the
// cookie; the real verification (signature, expiry, admin role) happens on the
// server in each page or route (see lib/auth/server.ts and app/admin/layout.tsx).
const SIGNED_IN = ["/dashboard", "/profile", "/become-guide", "/contribute", "/admin"]

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname
  const protectedPath = SIGNED_IN.some((p) => path === p || path.startsWith(p + "/"))

  if (protectedPath && !getSessionCookie(request)) {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    url.search = ""
    url.searchParams.set("next", path)
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: ["/dashboard/:path*", "/profile/:path*", "/become-guide", "/contribute/:path*", "/admin/:path*"],
}
