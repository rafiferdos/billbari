import { createServerFn } from "@tanstack/react-start"
import { getCookie, setCookie, deleteCookie, getRequest } from "@tanstack/react-start/server"
import crypto from "node:crypto"
import { z } from "zod"
import { getDatabase } from "../db/server-db"
import { canSaveAnotherMeter } from "../payments/entitlements"
import { clientIp, isSecureRequest, rateLimit } from "../security/server-security"
import {
  aliasSchema,
  emailSchema,
  nameSchema,
  newPasswordSchema,
  parseWith,
  passwordSchema,
  savedMeterNumberSchema,
  shortTextSchema,
} from "../security/validation"
import type { User, SavedMeter } from "./types"

export const SESSION_COOKIE_NAME = "billbari_session"
export const SESSION_DURATION_DAYS = 30
const AUTH_LIMIT = { max: 10, windowMs: 15 * 60_000 }

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex")
  const derivedKey = crypto.scryptSync(password, salt, 64)
  return `${salt}:${derivedKey.toString("hex")}`
}

function verifyPassword(password: string, hash: string): boolean {
  const [salt, key] = hash.split(":")
  if (!salt || !key) return false
  const derivedKey = crypto.scryptSync(password, salt, 64)
  const keyBuffer = Buffer.from(key, "hex")
  return keyBuffer.length === derivedKey.length && crypto.timingSafeEqual(derivedKey, keyBuffer)
}

/**
 * Admins are listed in the comma-separated ADMIN_EMAILS and must sign in with Google,
 * whose email is verified; a password account could be registered with anyone's address.
 */
export function isAdmin(user: { email: string; googleId?: string | null } | null | undefined): boolean {
  if (!user?.googleId) return false
  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
  return admins.includes(user.email.toLowerCase())
}

export interface UserRow {
  id: unknown
  email: unknown
  name: unknown
  avatar_url: unknown
  google_id: unknown
  subscription_tier: unknown
  subscription_expires_at: unknown
  subscription_started_at: unknown
  created_at: unknown
}

export const USER_COLUMNS =
  "u.id, u.email, u.name, u.avatar_url, u.google_id, u.subscription_tier, u.subscription_expires_at, u.subscription_started_at, u.created_at"

/** The one place a database row becomes the client's User, so every sign-in path returns the same shape. */
export function rowToUser(row: UserRow, now = new Date()): User {
  const tier = (row.subscription_tier || "free") as "free" | "detective_monthly" | "lifetime"
  const expiresAt = row.subscription_expires_at ? String(row.subscription_expires_at) : null
  const isPremium = tier === "lifetime" || (tier === "detective_monthly" && !!expiresAt && new Date(expiresAt) > now)
  const tierNameBangla = !isPremium ? "ফ্রি গ্রাহক" : tier === "lifetime" ? "প্রিমিয়াম আনলিমিটেড" : "মিটার প্লাস"
  const user: User = {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    googleId: row.google_id ? String(row.google_id) : null,
    subscriptionTier: tier,
    subscriptionExpiresAt: expiresAt,
    subscriptionStartedAt: row.subscription_started_at ? String(row.subscription_started_at) : null,
    isPremium,
    tierNameBangla,
    createdAt: String(row.created_at),
  }
  user.isAdmin = isAdmin(user)
  return user
}

async function createSessionToken(userId: string): Promise<string> {
  const db = await getDatabase()
  const token = crypto.randomBytes(32).toString("hex")
  const expiresAt = new Date(Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const createdAt = new Date().toISOString()

  await db.execute({
    sql: `
      INSERT INTO sessions (token, user_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `,
    args: [token, userId, expiresAt, createdAt],
  })

  setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureRequest(getRequest()),
    path: "/",
    maxAge: SESSION_DURATION_DAYS * 24 * 60 * 60,
  })

  return token
}

async function getUserById(id: string): Promise<User | null> {
  const db = await getDatabase()
  const res = await db.execute({ sql: `SELECT ${USER_COLUMNS} FROM users u WHERE u.id = ?`, args: [id] })
  const row = res.rows[0] as unknown as UserRow | undefined
  return row ? rowToUser(row) : null
}

async function limitAuthAttempt(email: string): Promise<string | null> {
  const ip = clientIp(getRequest().headers)
  const limit = await rateLimit(`auth:${ip}:${email}`, AUTH_LIMIT.max, AUTH_LIMIT.windowMs)
  return limit.ok ? null : limit.message
}

export const getCurrentUserFn = createServerFn({ method: "GET" }).handler(async (): Promise<User | null> => {
  const token = getCookie(SESSION_COOKIE_NAME)
  if (!token) return null

  const db = await getDatabase()
  const res = await db.execute({
    sql: `
      SELECT ${USER_COLUMNS}
      FROM sessions s
      JOIN users u ON s.user_id = u.id
      WHERE s.token = ? AND s.expires_at > ?
    `,
    args: [token, new Date().toISOString()],
  })

  const row = res.rows[0] as unknown as UserRow | undefined
  return row ? rowToUser(row) : null
})

/** Gate for server functions that read or write Pro data. */
export async function getProUserOrError(): Promise<{ user: User } | { error: string }> {
  const user = await getCurrentUserFn()
  if (!user) return { error: "এই ফিচার ব্যবহার করতে লগইন করুন।" }
  if (!user.isPremium) return { error: "এই ফিচারটি প্রো প্ল্যানে পাওয়া যায়।" }
  return { user }
}

export const registerFn = createServerFn({ method: "POST" })
  .validator(parseWith(z.object({ name: nameSchema, email: emailSchema, password: newPasswordSchema })))
  .handler(async ({ data }): Promise<{ success: boolean; user?: User; error?: string }> => {
    const { name, email, password } = data
    const limited = await limitAuthAttempt(email)
    if (limited) return { success: false, error: limited }

    const db = await getDatabase()

    const existingRes = await db.execute({
      sql: `SELECT id FROM users WHERE email = ?`,
      args: [email],
    })
    if (existingRes.rows.length > 0) {
      return { success: false, error: "এই ইমেইল দিয়ে ইতোমধ্যে একটি অ্যাকাউন্ট রয়েছে।" }
    }

    const userId = crypto.randomUUID()
    const now = new Date().toISOString()

    try {
      await db.execute({
        sql: `
          INSERT INTO users (id, email, password_hash, name, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `,
        args: [userId, email, hashPassword(password), name, now, now],
      })

      await createSessionToken(userId)
      const user = await getUserById(userId)
      return user ? { success: true, user } : { success: false, error: "রেজিস্ট্রেশন সম্পন্ন করতে সমস্যা হয়েছে।" }
    } catch {
      return { success: false, error: "রেজিস্ট্রেশন সম্পন্ন করতে সমস্যা হয়েছে।" }
    }
  })

export const loginFn = createServerFn({ method: "POST" })
  .validator(parseWith(z.object({ email: emailSchema, password: passwordSchema })))
  .handler(async ({ data }): Promise<{ success: boolean; user?: User; error?: string }> => {
    const { email, password } = data
    const limited = await limitAuthAttempt(email)
    if (limited) return { success: false, error: limited }

    const db = await getDatabase()
    const res = await db.execute({
      sql: `SELECT id, password_hash FROM users WHERE email = ?`,
      args: [email],
    })

    const userRow = res.rows[0] as unknown as { id: string; password_hash: string | null } | undefined
    if (!userRow?.password_hash || !verifyPassword(password, userRow.password_hash)) {
      return { success: false, error: "ভুল ইমেইল বা পাসওয়ার্ড। পুনরায় চেষ্টা করুন।" }
    }

    await createSessionToken(String(userRow.id))
    const user = await getUserById(String(userRow.id))
    return user ? { success: true, user } : { success: false, error: "ভুল ইমেইল বা পাসওয়ার্ড। পুনরায় চেষ্টা করুন।" }
  })

export const logoutFn = createServerFn({ method: "POST" }).handler(async (): Promise<{ success: boolean }> => {
  const token = getCookie(SESSION_COOKIE_NAME)
  if (token) {
    const db = await getDatabase()
    await db.execute({
      sql: `DELETE FROM sessions WHERE token = ?`,
      args: [token],
    })
  }

  deleteCookie(SESSION_COOKIE_NAME, {
    path: "/",
  })

  return { success: true }
})

export const saveMeterFn = createServerFn({ method: "POST" })
  .validator(
    parseWith(
      z.object({
        meterNumber: savedMeterNumberSchema,
        customerNumber: shortTextSchema.optional(),
        customerName: shortTextSchema.optional(),
        address: shortTextSchema.optional(),
        tariff: shortTextSchema.optional(),
        sanctionedLoad: shortTextSchema.optional(),
        alias: aliasSchema.optional(),
      })
    )
  )
  .handler(async ({ data }): Promise<{ success: boolean; meter?: SavedMeter; error?: string }> => {
    const user = await getCurrentUserFn()
    if (!user) {
      return { success: false, error: "মিটার সংরক্ষণ করতে প্রথমে লগইন করুন।" }
    }

    const { meterNumber, customerNumber, customerName, address, tariff, sanctionedLoad, alias } = data
    const db = await getDatabase()
    const id = crypto.randomUUID()
    const now = new Date().toISOString()

    try {
      // shortcut: check-then-insert, so parallel requests can exceed the free limit by one or two;
      // move the condition into the INSERT if that is ever abused.
      const counts = await db.execute({
        sql: `SELECT COUNT(*) AS saved, COUNT(CASE WHEN meter_number = ? THEN 1 END) AS already FROM saved_meters WHERE user_id = ?`,
        args: [meterNumber, user.id],
      })
      const allowed = canSaveAnotherMeter({
        isPremium: user.isPremium === true,
        savedCount: Number(counts.rows[0].saved),
        alreadySaved: Number(counts.rows[0].already) > 0,
      })
      if (!allowed) {
        return { success: false, error: "ফ্রি প্ল্যানে ১টি মিটার সংরক্ষণ করা যায়। আরও মিটারের জন্য প্রো নিন।" }
      }

      await db.execute({
        sql: `
          INSERT INTO saved_meters (id, user_id, meter_number, customer_number, customer_name, address, tariff, sanctioned_load, alias, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id, meter_number) DO UPDATE SET
            customer_number = excluded.customer_number,
            customer_name = excluded.customer_name,
            address = excluded.address,
            tariff = excluded.tariff,
            sanctioned_load = excluded.sanctioned_load,
            alias = excluded.alias,
            updated_at = excluded.updated_at
        `,
        args: [id, user.id, meterNumber, customerNumber || null, customerName || null, address || null, tariff || null, sanctionedLoad || null, alias || null, now, now],
      })

      return {
        success: true,
        meter: {
          id,
          userId: user.id,
          meterNumber: meterNumber,
          customerNumber,
          customerName,
          address,
          tariff,
          sanctionedLoad,
          alias,
          isFavorite: false,
          createdAt: now,
          updatedAt: now,
        },
      }
    } catch {
      return { success: false, error: "মিটার সংরক্ষণ করতে সমস্যা হয়েছে।" }
    }
  })

export const getSavedMetersFn = createServerFn({ method: "GET" }).handler(async (): Promise<SavedMeter[]> => {
  const user = await getCurrentUserFn()
  if (!user) return []

  const db = await getDatabase()
  const res = await db.execute({
    sql: `
      SELECT id, user_id, meter_number, customer_number, customer_name, address, tariff, sanctioned_load, alias, is_favorite, created_at, updated_at
      FROM saved_meters
      WHERE user_id = ?
      ORDER BY updated_at DESC
    `,
    args: [user.id],
  })

  const rows = res.rows as unknown as Array<{
    id: string
    user_id: string
    meter_number: string
    customer_number: string | null
    customer_name: string | null
    address: string | null
    tariff: string | null
    sanctioned_load: string | null
    alias: string | null
    is_favorite: number
    created_at: string
    updated_at: string
  }>

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    meterNumber: String(r.meter_number),
    customerNumber: r.customer_number ? String(r.customer_number) : undefined,
    customerName: r.customer_name ? String(r.customer_name) : undefined,
    address: r.address ? String(r.address) : undefined,
    tariff: r.tariff ? String(r.tariff) : undefined,
    sanctionedLoad: r.sanctioned_load ? String(r.sanctioned_load) : undefined,
    alias: r.alias ? String(r.alias) : undefined,
    isFavorite: Boolean(r.is_favorite),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }))
})

export const setSavedMeterFavoriteFn = createServerFn({ method: "POST" })
  .validator(parseWith(z.object({ meterNumber: savedMeterNumberSchema, isFavorite: z.boolean() })))
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const user = await getCurrentUserFn()
    if (!user) return { success: false }

    const db = await getDatabase()
    await db.execute({
      sql: `UPDATE saved_meters SET is_favorite = ?, updated_at = ? WHERE user_id = ? AND meter_number = ?`,
      args: [data.isFavorite ? 1 : 0, new Date().toISOString(), user.id, data.meterNumber],
    })
    return { success: true }
  })

export const deleteSavedMeterFn = createServerFn({ method: "POST" })
  .validator(parseWith(z.object({ meterNumber: savedMeterNumberSchema })))
  .handler(async ({ data }): Promise<{ success: boolean }> => {
    const user = await getCurrentUserFn()
    if (!user) return { success: false }

    const db = await getDatabase()
    await db.execute({
      sql: `DELETE FROM saved_meters WHERE user_id = ? AND meter_number = ?`,
      args: [user.id, data.meterNumber],
    })
    return { success: true }
  })
