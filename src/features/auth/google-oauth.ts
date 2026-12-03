import crypto from "node:crypto"
import type { Client } from "@libsql/client"

export const OAUTH_STATE_COOKIE = "billbari_oauth_state"

export function googleRedirectUri(request: Request): string {
  const url = new URL(request.url)
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "")
  return process.env.GOOGLE_REDIRECT_URI || `${proto}://${host}/api/auth/callback/google`
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=")
    if (key === name) return value.join("=")
  }
  return null
}

export function stateMatches(expected: string | null, received: string | null): boolean {
  if (!expected || !received || expected.length !== received.length) return false
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))
}

export interface GoogleProfile {
  sub: string
  email: string
  email_verified?: boolean
  name?: string
  picture?: string
}

/**
 * Finds the user for a verified Google profile, linking or creating as needed.
 * Returns null when the email already belongs to a different Google account.
 */
export async function findOrCreateGoogleUser(db: Client, profile: GoogleProfile, now: string): Promise<string | null> {
  const email = profile.email.toLowerCase().trim()
  const name = (profile.name || email.split("@")[0]).slice(0, 80)
  const avatar = profile.picture || null

  const byGoogle = await db.execute({ sql: "SELECT id FROM users WHERE google_id = ?", args: [profile.sub] })
  if (byGoogle.rows.length > 0) {
    const id = String(byGoogle.rows[0].id)
    await db.execute({
      sql: "UPDATE users SET name = ?, avatar_url = ?, updated_at = ? WHERE id = ?",
      args: [name, avatar, now, id],
    })
    return id
  }

  const byEmail = await db.execute({ sql: "SELECT id, google_id FROM users WHERE email = ?", args: [email] })
  if (byEmail.rows.length > 0) {
    if (byEmail.rows[0].google_id) return null
    const id = String(byEmail.rows[0].id)
    // Whoever registered this email with a password may not own it. Google proved the real owner,
    // so the password and every session it opened stop working.
    await db.batch(
      [
        {
          sql: "UPDATE users SET google_id = ?, name = ?, avatar_url = ?, password_hash = NULL, updated_at = ? WHERE id = ?",
          args: [profile.sub, name, avatar, now, id],
        },
        { sql: "DELETE FROM sessions WHERE user_id = ?", args: [id] },
      ],
      "write"
    )
    return id
  }

  const id = crypto.randomUUID()
  await db.execute({
    sql: "INSERT INTO users (id, email, name, google_id, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [id, email, name, profile.sub, avatar, now, now],
  })
  return id
}
