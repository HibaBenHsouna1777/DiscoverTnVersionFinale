import { betterAuth } from "better-auth"
import { nextCookies } from "better-auth/next-js"
import { hashPassword, verifyPassword } from "better-auth/crypto"
import { PostgresDialect } from "kysely"
import bcrypt from "bcryptjs"
import { getPool } from "@/lib/db"

/**
 * Better Auth, storing users and sessions in the `auth` schema of our own
 * Postgres (see supabase/migrations/..._platform.sql). Column names are
 * snake_case to match the rest of the database.
 */
export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,

  database: { dialect: new PostgresDialect({ pool: async () => getPool() }), type: "postgres", schemaName: "auth" },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    password: {
      hash: hashPassword,
      // Users migrated from Supabase keep their bcrypt hashes and can sign in
      // with their old password. New passwords use Better Auth's scrypt.
      verify: async ({ hash, password }) =>
        hash.startsWith("$2") ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
    },
  },

  socialProviders:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
      : undefined,

  user: {
    modelName: "users",
    fields: { emailVerified: "email_verified", createdAt: "created_at", updatedAt: "updated_at" },
  },
  session: {
    modelName: "sessions",
    fields: {
      userId: "user_id", expiresAt: "expires_at", ipAddress: "ip_address", userAgent: "user_agent",
      createdAt: "created_at", updatedAt: "updated_at",
    },
    // Signed cookie cache: most requests are verified without a database round trip.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
  },
  account: {
    modelName: "accounts",
    fields: {
      userId: "user_id", accountId: "account_id", providerId: "provider_id",
      accessToken: "access_token", refreshToken: "refresh_token", idToken: "id_token",
      accessTokenExpiresAt: "access_token_expires_at", refreshTokenExpiresAt: "refresh_token_expires_at",
      createdAt: "created_at", updatedAt: "updated_at",
    },
  },
  verification: {
    modelName: "verifications",
    fields: { expiresAt: "expires_at", createdAt: "created_at", updatedAt: "updated_at" },
  },

  advanced: { database: { generateId: "uuid" } },

  plugins: [nextCookies()],
})

export type Session = typeof auth.$Infer.Session
