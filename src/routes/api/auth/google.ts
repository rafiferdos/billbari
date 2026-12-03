import { createFileRoute } from "@tanstack/react-router"
import crypto from "node:crypto"
import { googleRedirectUri, OAUTH_STATE_COOKIE } from "@/features/auth/google-oauth"
import { isSecureRequest } from "@/features/security/server-security"

export const Route = createFileRoute("/api/auth/google")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const clientId = process.env.GOOGLE_CLIENT_ID
        if (!clientId) {
          console.error("GOOGLE_CLIENT_ID is not configured")
          return new Response(null, { status: 302, headers: { Location: "/?auth_error=config" } })
        }

        // Binds the callback to this browser, so nobody can sign a victim into the attacker's account.
        const state = crypto.randomBytes(24).toString("hex")
        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: googleRedirectUri(request),
          response_type: "code",
          scope: "openid email profile",
          access_type: "online",
          prompt: "select_account",
          state,
        })

        const secure = isSecureRequest(request) ? "; Secure" : ""
        return new Response(null, {
          status: 302,
          headers: {
            Location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
            "Set-Cookie": `${OAUTH_STATE_COOKIE}=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
          },
        })
      },
    },
  },
})
