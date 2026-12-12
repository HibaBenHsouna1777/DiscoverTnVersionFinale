import { NextResponse } from "next/server"
import { timingSafeEqual } from "crypto"
import { asService } from "@/lib/db"

// Scheduled jobs, called by GitHub Actions (.github/workflows/cron.yml) because
// Neon's free tier has no pg_cron. Protected by a shared secret.
const JOBS: Record<string, string> = {
  "billing-cycle": "select * from billing.run_billing_cycle()",
  partitions: `select private.ensure_monthly_partitions('analytics.events'),
                      private.ensure_monthly_partitions('billing.usage_events')`,
}

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? ""
  if (!secret || given.length !== secret.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret))
}

export async function POST(request: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { job } = await params
  const sql = JOBS[job]
  if (!sql) return NextResponse.json({ error: "Unknown job" }, { status: 404 })

  const started = Date.now()
  const { rows } = await asService((db) => db.query(sql))
  return NextResponse.json({ job, result: rows, ms: Date.now() - started })
}
