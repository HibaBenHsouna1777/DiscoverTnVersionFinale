// End-to-end check of Better Auth + lib/db against a real database.
//   DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres npx tsx scripts/db/auth-smoke.ts
process.env.BETTER_AUTH_SECRET ??= "smoke-test-secret-smoke-test-secret-0123456789"
process.env.BETTER_AUTH_URL ??= "http://localhost:3000"

import bcrypt from "bcryptjs"
import { randomUUID } from "crypto"

let failures = 0
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok    " : "FAIL  "} ${name}${ok || detail === undefined ? "" : `  -> ${JSON.stringify(detail)}`}`)
  if (!ok) failures++
}

async function main() {
  const { auth } = await import("../../lib/auth/better-auth")
  const { getPool, asUser, asService, asAnon } = await import("../../lib/db")

  const email = `smoke-${Date.now()}@example.test`
  const password = "correct horse battery"

  const signUp = await auth.api.signUpEmail({ body: { email, password, name: "Smoke Test" } })
  const userId = signUp.user.id
  check("sign-up creates a user with a uuid id", /^[0-9a-f-]{36}$/.test(userId), userId)

  const created = await asService(async (db) => {
    const { rows } = await db.query(
      `select (select display_name from app.profiles where id = $1) as profile,
              (select count(*)::int from billing.accounts where owner_user_id = $1) as accounts,
              (select password from auth.accounts where user_id = $1 and provider_id = 'credential') as hash`,
      [userId],
    )
    return rows[0]
  })
  check("database trigger created the profile", created.profile === "Smoke Test", created)
  check("database trigger created the billing account", created.accounts === 1, created)
  check("password is hashed, not stored", typeof created.hash === "string" && !created.hash.includes(password))

  let rejected = false
  try {
    await auth.api.signInEmail({ body: { email, password: "wrong password!" } })
  } catch {
    rejected = true
  }
  check("wrong password is rejected", rejected)

  const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true })
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ")
  check("correct password signs in and sets a cookie", res.ok && cookie.includes("session_token"), res.status)

  const session = await auth.api.getSession({ headers: new Headers({ cookie }) })
  check("session cookie resolves to the user", session?.user.id === userId, session?.user)

  // A user migrated from Supabase keeps their bcrypt hash.
  const legacyId = randomUUID()
  const legacyEmail = `legacy-${Date.now()}@example.test`
  await asService(async (db) => {
    await db.query("insert into auth.users (id, email, name, email_verified) values ($1, $2, 'Legacy', true)", [legacyId, legacyEmail])
    await db.query(
      `insert into auth.accounts (user_id, account_id, provider_id, password) values ($1, $2, 'credential', $3)`,
      [legacyId, legacyId, await bcrypt.hash("old supabase password", 10)],
    )
  })
  const legacy = await auth.api.signInEmail({ body: { email: legacyEmail, password: "old supabase password" } }).catch((e) => e)
  check("migrated Supabase user signs in with their old password", legacy?.user?.id === legacyId, legacy?.message)

  // RLS through lib/db
  const seen = await asUser(userId, async (db) => (await db.query("select id from app.profiles")).rows)
  check("asUser: a user sees only their own profile", seen.length === 1 && seen[0].id === userId, seen)
  const anonProfiles = await asAnon((db) => db.query("select id from app.profiles")).then(
    () => "readable",
    (e) => e.code,
  )
  check("asAnon: profiles are not readable anonymously", anonProfiles === "42501", anonProfiles)
  const regions = await asAnon(async (db) => (await db.query("select count(*)::int as n from app.regions")).rows[0].n)
  check("asAnon: public regions are readable", regions === 7, regions)

  await asService((db) => db.query("delete from auth.users where id = any($1)", [[userId, legacyId]]))
  await getPool().end()
}

main()
  .catch((err) => {
    console.error(err)
    failures++
  })
  .finally(() => {
    console.log(failures ? `\n${failures} check(s) failed.` : "\nAll auth checks passed.")
    process.exit(failures ? 1 : 0)
  })
