// Authentication (Better Auth): email + password, server-side sessions in our database,
// HTTP-only secure cookies and rate limiting stored in the database.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "@/db/pool";
import * as schema from "@/db/schema";

export const auth = betterAuth({
  appName: "OceanX Procure",
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  trustedOrigins: (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  database: drizzleAdapter(getDb(), {
    provider: "pg",
    schema: { user: schema.users, session: schema.sessions, account: schema.accounts, verification: schema.verifications, rateLimit: schema.rateLimits },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    // Email verification and password-reset emails need an email service (planned: Resend + a sending
    // domain). Until it is configured, accounts are usable without verification; see docs/SECURITY.md.
    requireEmailVerification: false,
  },
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, freshAge: 60 * 15 },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60,
    customRules: { "/sign-in/email": { window: 60, max: 5 }, "/sign-up/email": { window: 60, max: 5 } },
  },
  advanced: { cookiePrefix: "procure", useSecureCookies: process.env.NODE_ENV === "production" },
  user: { deleteUser: { enabled: false } },
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
