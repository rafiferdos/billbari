import { createFileRoute } from "@tanstack/react-router"
import crypto from "node:crypto"
import { getDatabase } from "@/features/db/server-db"
import {
  findOrCreateGoogleUser,
  googleRedirectUri,
  OAUTH_STATE_COOKIE,
  readCookie,
  stateMatches,
  type GoogleProfile,
} from "@/features/auth/google-oauth"
import { isSecureRequest } from "@/features/security/server-security"

const SESSION_DAYS = 30

export const Route = createFileRoute("/api/auth/callback/google")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url)
        const secure = isSecureRequest(request) ? "; Secure" : ""
        const headers = new Headers()
        // The state cookie is single-use, whatever happens next.
        headers.append("Set-Cookie", `${OAUTH_STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure}`)
        const redirect = (location: string) => {
          headers.set("Location", location)
          return new Response(null, { status: 302, headers })
        }

        if (!stateMatches(readCookie(request, OAUTH_STATE_COOKIE), url.searchParams.get("state"))) {
          return redirect("/?auth_error=state")
        }

        const code = url.searchParams.get("code")
        const error = url.searchParams.get("error")
        if (error || !code) {
          console.error("Google OAuth error:", error || "No code provided")
          return redirect("/?auth_error=google_failed")
        }

        const clientId = process.env.GOOGLE_CLIENT_ID
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET
        if (!clientId || !clientSecret) {
          console.error("Google OAuth credentials missing in environment")
          return redirect("/?auth_error=config")
        }

        try {
          const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              code,
              client_id: clientId,
              client_secret: clientSecret,
              redirect_uri: googleRedirectUri(request),
              grant_type: "authorization_code",
            }).toString(),
          })
          if (!tokenRes.ok) {
            console.error("Google token exchange failed:", tokenRes.status)
            return redirect("/?auth_error=token_exchange_failed")
          }
          const tokenData = (await tokenRes.json()) as { access_token: string }

          const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: { Authorization: `Bearer ${tokenData.access_token}` },
          })
          if (!userRes.ok) throw new Error("Failed to fetch Google user profile")
          const profile = (await userRes.json()) as GoogleProfile

          // An unverified address proves nothing about who owns it.
          if (profile.email_verified !== true || !profile.email || !profile.sub) {
            return redirect("/?auth_error=email_unverified")
          }

          const db = await getDatabase()
          const now = new Date().toISOString()
          const userId = await findOrCreateGoogleUser(db, profile, now)
          if (!userId) return redirect("/?auth_error=account_conflict")

          const sessionToken = crypto.randomBytes(32).toString("hex")
          await db.execute({
            sql: "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            args: [sessionToken, userId, new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(), now],
          })

          headers.append(
            "Set-Cookie",
            `billbari_session=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}`
          )
          return redirect("/?auth_success=google")
        } catch (authErr) {
          console.error("Google Auth processing error:", authErr instanceof Error ? authErr.message : authErr)
          return redirect("/?auth_error=server_error")
        }
      },
    },
  },
})
