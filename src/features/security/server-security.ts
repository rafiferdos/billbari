import { getDatabase } from "../db/server-db"

/** The caller's IP as Vercel reports it; "unknown" when there is no proxy header (local dev, tests). */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown"
}

/** Session cookies get `Secure` on Vercel and on any https request, so plain-http local dev still works. */
export function isSecureRequest(request: Request): boolean {
  return (
    Boolean(process.env.VERCEL) ||
    request.headers.get("x-forwarded-proto") === "https" ||
    new URL(request.url).protocol === "https:"
  )
}

export function tooManyRequestsMessage(minutes: number): string {
  const bnDigits = String(minutes).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)])
  return `অনেকবার চেষ্টা করা হয়েছে। ${bnDigits} মিনিট পর আবার চেষ্টা করুন। / Too many requests. Try again in ${minutes} minutes.`
}

/**
 * Fixed-window counter in the database: one upsert per call.
 * shortcut: expired rows are never deleted; add a periodic DELETE if the table ever grows large.
 */
export async function rateLimit(
  key: string,
  max: number,
  windowMs: number,
  now = Date.now()
): Promise<{ ok: true } | { ok: false; retryAfterMinutes: number; message: string }> {
  const db = await getDatabase()
  const expired = now - windowMs
  const res = await db.execute({
    sql: `
      INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET
        count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
        window_start = CASE WHEN window_start <= ? THEN excluded.window_start ELSE window_start END
      RETURNING count, window_start
    `,
    args: [key, now, expired, expired],
  })
  const count = Number(res.rows[0].count)
  if (count <= max) return { ok: true }
  const retryAfterMinutes = Math.max(1, Math.ceil((Number(res.rows[0].window_start) + windowMs - now) / 60_000))
  return { ok: false, retryAfterMinutes, message: tooManyRequestsMessage(retryAfterMinutes) }
}
